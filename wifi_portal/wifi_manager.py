#!/usr/bin/env python3
"""
DrowsyGuard AI — ESP32-Style WiFiManager & Captive Portal for Raspberry Pi 5
============================================================================
Behavior:
  1. On boot (or if Wi-Fi disconnects), waits up to CONNECT_TIMEOUT seconds (default 25s)
     for NetworkManager to connect wlan0 to any known Wi-Fi profile.
  2. If no Wi-Fi connects within the timeout:
       - Scans nearby Wi-Fi networks in STA mode and caches them.
       - Activates a NetworkManager AP hotspot ("DrowsyGuard-Setup") on 192.168.4.1/24
         with captive DNS hijacking + RFC 8910 Option 114 (auto-popup on Android & iOS).
       - Serves a mobile-first liquid-glass Wi-Fi Setup Portal on port 80.
  3. When the user submits a new SSID & password:
       - Tears down AP, creates/updates the NetworkManager profile, and connects wlan0.
       - On success: returns to STA monitoring (port 80 redirects "/" -> ":5000",
         and "/wifi" stays available for managing Wi-Fi anytime).
       - On failure (wrong password, unreachable): cleans up the failed profile,
         records a clear error message, and automatically re-opens "DrowsyGuard-Setup".
"""

import json
import os
import re
import socket
import subprocess
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from flask import Flask, g, jsonify, redirect, request, send_from_directory

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")

WIFI_IFACE = os.environ.get("DROWSY_WIFI_IFACE", "wlan0")
AP_CON_NAME = os.environ.get("DROWSY_AP_CON", "drowsyguard-ap")
AP_SSID = os.environ.get("DROWSY_AP_SSID", "DrowsyGuard-Setup")
AP_IP = os.environ.get("DROWSY_AP_IP", "192.168.4.1")
AP_CIDR = f"{AP_IP}/24"
PORTAL_PORT = int(os.environ.get("DROWSY_PORTAL_PORT", "80"))
DASHBOARD_PORT = int(os.environ.get("DROWSY_APP_PORT", "5000"))

CONNECT_TIMEOUT = int(os.environ.get("DROWSY_WIFI_TIMEOUT", "25"))
AP_IDLE_RECHECK_SEC = int(os.environ.get("DROWSY_AP_RECHECK", "300"))
SCAN_CACHE_PATH = "/tmp/drowsyguard_wifi_scan.json"
MY_TZ = timezone(timedelta(hours=8))

app = Flask(__name__, static_folder=STATIC_DIR, static_url_path="/portal-static")


@app.before_request
def attach_request_id():
    g.request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:12]


@app.after_request
def attach_security_headers(response):
    response.headers.setdefault("X-Request-ID", getattr(g, "request_id", ""))
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response

state_lock = threading.Lock()
wifi_state: dict[str, Any] = {
    "mode": "CHECKING",  # CHECKING | CONNECTED | AP_MODE | CONNECTING
    "connected_ssid": None,
    "connected_ip": None,
    "connecting_ssid": None,
    "last_error": None,
    "last_success": None,
    "ap_started_at": None,
    "disconnected_since": None,
    "cached_networks": [],
    "scan_timestamp": None,
}

# ---------------------------------------------------------------------------
# Shell / NetworkManager Helpers
# ---------------------------------------------------------------------------
def run_cmd(args: list[str], timeout: int = 20) -> tuple[int, str, str]:
    try:
        proc = subprocess.run(
            args,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        return proc.returncode, proc.stdout.strip(), proc.stderr.strip()
    except subprocess.TimeoutExpired:
        return 124, "", "Command timed out"
    except Exception as exc:
        return 1, "", str(exc)


def split_nmcli_terse(line: str) -> list[str]:
    """Split an nmcli -t line on unescaped colons."""
    parts: list[str] = []
    buf: list[str] = []
    escaped = False
    for ch in line:
        if escaped:
            buf.append(ch)
            escaped = False
        elif ch == "\\":
            escaped = True
        elif ch == ":":
            parts.append("".join(buf))
            buf = []
        else:
            buf.append(ch)
    parts.append("".join(buf))
    return parts


def read_pi_temp() -> float | None:
    try:
        with open("/sys/class/thermal/thermal_zone0/temp", "r", encoding="utf-8") as f:
            return round(int(f.read().strip()) / 1000.0, 1)
    except Exception:
        return None


def read_wlan_mac() -> str:
    try:
        with open(f"/sys/class/net/{WIFI_IFACE}/address", "r", encoding="utf-8") as f:
            return f.read().strip().upper()
    except Exception:
        return "UNKNOWN"


def is_drowsy_app_running() -> bool:
    try:
        with socket.create_connection(("127.0.0.1", DASHBOARD_PORT), timeout=0.4):
            return True
    except Exception:
        return False


def get_iface_ip(iface: str = WIFI_IFACE) -> str | None:
    rc, out, _ = run_cmd(["ip", "-4", "-o", "addr", "show", "dev", iface], timeout=5)
    if rc != 0 or not out:
        return None
    m = re.search(r"inet\s+(\d+\.\d+\.\d+\.\d+)/", out)
    return m.group(1) if m else None


def get_active_wifi_connection() -> tuple[str | None, str | None]:
    """Return (connection_name, active_ssid) on WIFI_IFACE, or (None, None)."""
    rc, out, _ = run_cmd(
        ["nmcli", "-t", "-f", "DEVICE,STATE,CONNECTION", "device", "status"],
        timeout=6,
    )
    if rc != 0:
        return None, None
    for line in out.splitlines():
        cols = split_nmcli_terse(line)
        if len(cols) >= 3 and cols[0] == WIFI_IFACE:
            state_val = cols[1].lower()
            conn_name = cols[2] if cols[2] and cols[2] != "--" else None
            if state_val == "connected" and conn_name:
                rc2, ssid_out, _ = run_cmd(
                    ["nmcli", "-g", "802-11-wireless.ssid", "connection", "show", conn_name],
                    timeout=5,
                )
                ssid = ssid_out.strip() if rc2 == 0 and ssid_out.strip() else conn_name
                return conn_name, ssid
            return None, None
    return None, None


def is_ap_active() -> bool:
    conn_name, _ = get_active_wifi_connection()
    return conn_name == AP_CON_NAME


def is_sta_connected() -> tuple[bool, str | None, str | None]:
    conn_name, ssid = get_active_wifi_connection()
    if not conn_name or conn_name == AP_CON_NAME:
        return False, None, None
    ip_addr = get_iface_ip(WIFI_IFACE)
    if not ip_addr or ip_addr == AP_IP:
        return False, None, None
    return True, ssid, ip_addr


def ensure_ap_profile() -> None:
    """Create or update the persistent NetworkManager AP profile (autoconnect=no)."""
    rc, _, _ = run_cmd(["nmcli", "connection", "show", AP_CON_NAME], timeout=6)
    if rc != 0:
        run_cmd(
            [
                "nmcli",
                "connection",
                "add",
                "type",
                "wifi",
                "ifname",
                WIFI_IFACE,
                "con-name",
                AP_CON_NAME,
                "autoconnect",
                "no",
                "ssid",
                AP_SSID,
            ],
            timeout=10,
        )
    run_cmd(
        [
            "nmcli",
            "connection",
            "modify",
            AP_CON_NAME,
            "connection.autoconnect",
            "no",
            "802-11-wireless.mode",
            "ap",
            "802-11-wireless.band",
            "bg",
            "802-11-wireless.ssid",
            AP_SSID,
            "ipv4.method",
            "shared",
            "ipv4.addresses",
            AP_CIDR,
            "ipv6.method",
            "ignore",
        ],
        timeout=10,
    )
    # Remove any accidental wifi-sec setting so the setup portal stays open 1-tap
    run_cmd(["nmcli", "connection", "modify", AP_CON_NAME, "remove", "802-11-wireless-security"], timeout=5)


def scan_wifi_networks(rescan: bool = True) -> list[dict[str, Any]]:
    """Scan nearby Wi-Fi networks via nmcli and cache deduplicated results."""
    ap_up = is_ap_active()
    mode_flag = "no" if ap_up else ("yes" if rescan else "auto")

    rc, out, _ = run_cmd(
        [
            "nmcli",
            "-t",
            "-f",
            "IN-USE,SSID,SIGNAL,SECURITY,FREQ",
            "device",
            "wifi",
            "list",
            "ifname",
            WIFI_IFACE,
            "--rescan",
            mode_flag,
        ],
        timeout=12,
    )

    # If --rescan no/auto only returned the currently connected AP, force one full sync rescan
    if not ap_up and mode_flag != "yes" and (rc != 0 or len(out.splitlines()) <= 1):
        rc, out, _ = run_cmd(
            [
                "nmcli",
                "-t",
                "-f",
                "IN-USE,SSID,SIGNAL,SECURITY,FREQ",
                "device",
                "wifi",
                "list",
                "ifname",
                WIFI_IFACE,
                "--rescan",
                "yes",
            ],
            timeout=12,
        )
    best_by_ssid: dict[str, dict[str, Any]] = {}
    if rc == 0 and out:
        for line in out.splitlines():
            cols = split_nmcli_terse(line)
            if len(cols) < 5:
                continue
            in_use = cols[0].strip() == "*"
            ssid = cols[1].strip()
            if not ssid or ssid == AP_SSID:
                continue
            try:
                signal = int(cols[2].strip())
            except ValueError:
                signal = 0
            security = cols[3].strip() or "OPEN"
            if security == "--":
                security = "OPEN"
            freq_str = cols[4].strip()
            band = "5 GHz" if any(freq_str.startswith(p) for p in ("5", "6")) else "2.4 GHz"

            prev = best_by_ssid.get(ssid)
            if prev is None or signal > prev["signal"] or in_use:
                best_by_ssid[ssid] = {
                    "ssid": ssid,
                    "signal": signal,
                    "security": security,
                    "secured": security.upper() != "OPEN",
                    "band": band,
                    "in_use": in_use,
                }

    networks = sorted(best_by_ssid.values(), key=lambda x: (-int(x["in_use"]), -x["signal"], x["ssid"].lower()))

    if networks:
        ts = int(time.time())
        with state_lock:
            wifi_state["cached_networks"] = networks
            wifi_state["scan_timestamp"] = ts
        try:
            with open(SCAN_CACHE_PATH, "w", encoding="utf-8") as f:
                json.dump({"ts": ts, "networks": networks}, f)
        except Exception:
            pass
        return networks

    # Fall back to cached scan (normal while in AP mode on single-radio Pi 5)
    with state_lock:
        if wifi_state["cached_networks"]:
            return list(wifi_state["cached_networks"])
    try:
        with open(SCAN_CACHE_PATH, "r", encoding="utf-8") as f:
            cached = json.load(f)
            return cached.get("networks", [])
    except Exception:
        return []


def list_saved_wifi_profiles() -> list[dict[str, Any]]:
    rc, out, _ = run_cmd(
        ["nmcli", "-t", "-f", "NAME,TYPE,DEVICE,AUTOCONNECT-PRIORITY", "connection", "show"],
        timeout=8,
    )
    if rc != 0:
        return []
    saved: list[dict[str, Any]] = []
    for line in out.splitlines():
        cols = split_nmcli_terse(line)
        if len(cols) < 4:
            continue
        name, ctype, dev, prio = cols[0], cols[1], cols[2], cols[3]
        if ctype != "802-11-wireless" or name == AP_CON_NAME:
            continue
        rc2, ssid_out, _ = run_cmd(
            ["nmcli", "-g", "802-11-wireless.ssid", "connection", "show", name],
            timeout=5,
        )
        ssid = ssid_out.strip() if rc2 == 0 and ssid_out.strip() else name
        saved.append(
            {
                "name": name,
                "ssid": ssid,
                "active": dev == WIFI_IFACE,
                "priority": int(prio) if prio.lstrip("-").isdigit() else 0,
            }
        )
    saved.sort(key=lambda x: (-int(x["active"]), -x["priority"], x["ssid"].lower()))
    return saved


def has_ap_clients() -> bool:
    """Check if any phone/device currently holds a reachable ARP entry in 192.168.4.x."""
    rc, out, _ = run_cmd(["ip", "neigh", "show", "dev", WIFI_IFACE], timeout=4)
    if rc != 0:
        return False
    for line in out.splitlines():
        if line.startswith("192.168.4.") and any(st in line for st in ("REACHABLE", "DELAY", "STALE", "PROBE")):
            return True
    return False


# ---------------------------------------------------------------------------
# AP & STA Mode Transitions
# ---------------------------------------------------------------------------
def enter_ap_mode(error_msg: str | None = None, do_prescan: bool = True) -> None:
    print(f"[WiFiManager] Entering AP Setup Mode ({AP_SSID} @ {AP_IP})...", flush=True)
    if do_prescan and not is_ap_active():
        scan_wifi_networks(rescan=True)

    ensure_ap_profile()
    rc, out, err = run_cmd(["nmcli", "--wait", "12", "connection", "up", AP_CON_NAME], timeout=18)
    if rc != 0:
        print(f"[WiFiManager] Warning starting AP: {err or out}", flush=True)

    with state_lock:
        wifi_state["mode"] = "AP_MODE"
        wifi_state["connected_ssid"] = None
        wifi_state["connected_ip"] = None
        wifi_state["connecting_ssid"] = None
        wifi_state["ap_started_at"] = time.time()
        if error_msg is not None:
            wifi_state["last_error"] = error_msg


def try_connect_wifi(ssid: str, password: str) -> None:
    """Background transition: stop AP, save new Wi-Fi profile, connect, or fall back to AP."""
    print(f"[WiFiManager] Attempting connection to SSID='{ssid}'...", flush=True)
    time.sleep(1.8)  # Allow phone browser to receive HTTP JSON confirmation cleanly

    # Remember existing saved profiles so we don't delete an older working profile on failure
    existing_names = {p["name"] for p in list_saved_wifi_profiles()}
    was_existing = ssid in existing_names

    # Stop AP if active
    if is_ap_active():
        run_cmd(["nmcli", "connection", "down", AP_CON_NAME], timeout=10)
        time.sleep(1.5)

    # Trigger quick rescan so NetworkManager sees the target AP
    run_cmd(["nmcli", "device", "wifi", "rescan", "ifname", WIFI_IFACE], timeout=10)
    time.sleep(1.8)

    # Create or update profile cleanly (works for both visible & hidden SSIDs)
    if was_existing:
        run_cmd(["nmcli", "connection", "delete", ssid], timeout=8)

    add_cmd = [
        "nmcli",
        "connection",
        "add",
        "type",
        "wifi",
        "ifname",
        WIFI_IFACE,
        "con-name",
        ssid,
        "ssid",
        ssid,
        "connection.autoconnect",
        "yes",
        "connection.autoconnect-priority",
        "20",
    ]
    if password:
        add_cmd += [
            "wifi-sec.key-mgmt",
            "wpa-psk",
            "wifi-sec.psk",
            password,
        ]
    rc_add, _, err_add = run_cmd(add_cmd, timeout=10)
    if rc_add != 0:
        enter_ap_mode(error_msg=f"Could not create profile for '{ssid}': {err_add}", do_prescan=True)
        return

    # Attempt connection with generous 22-second timeout
    rc_up, out_up, err_up = run_cmd(["nmcli", "--wait", "22", "connection", "up", ssid], timeout=28)

    # Verify we actually received an IPv4 address (allow up to 6s for DHCP)
    connected = False
    ip_addr = None
    if rc_up == 0:
        for _ in range(12):
            ok, active_ssid, got_ip = is_sta_connected()
            if ok and got_ip:
                connected = True
                ip_addr = got_ip
                break
            time.sleep(0.5)

    if connected:
        print(f"[WiFiManager] Connected to '{ssid}' with IP {ip_addr}!", flush=True)
        with state_lock:
            wifi_state["mode"] = "CONNECTED"
            wifi_state["connected_ssid"] = ssid
            wifi_state["connected_ip"] = ip_addr
            wifi_state["connecting_ssid"] = None
            wifi_state["last_error"] = None
            wifi_state["last_success"] = f"Connected to {ssid} ({ip_addr})"
            wifi_state["disconnected_since"] = None
        return

    # Connection failed — remove failed profile and fall back to AP setup portal
    reason = err_up or out_up or "Network unreachable or incorrect password."
    print(f"[WiFiManager] Connection to '{ssid}' failed: {reason}", flush=True)
    run_cmd(["nmcli", "connection", "delete", ssid], timeout=8)
    enter_ap_mode(
        error_msg=f"Failed to join '{ssid}'. Check password or signal and try again.",
        do_prescan=True,
    )


def try_reconnect_saved() -> None:
    """Exit AP mode and attempt to reconnect to any known Wi-Fi profile."""
    print("[WiFiManager] Attempting to reconnect saved Wi-Fi profiles...", flush=True)
    time.sleep(1.2)
    if is_ap_active():
        run_cmd(["nmcli", "connection", "down", AP_CON_NAME], timeout=10)
        time.sleep(1.5)

    run_cmd(["nmcli", "device", "wifi", "rescan", "ifname", WIFI_IFACE], timeout=10)
    time.sleep(1.5)
    run_cmd(["nmcli", "--wait", "15", "device", "connect", WIFI_IFACE], timeout=20)

    for _ in range(10):
        ok, ssid, ip_addr = is_sta_connected()
        if ok and ip_addr:
            with state_lock:
                wifi_state["mode"] = "CONNECTED"
                wifi_state["connected_ssid"] = ssid
                wifi_state["connected_ip"] = ip_addr
                wifi_state["connecting_ssid"] = None
                wifi_state["last_error"] = None
                wifi_state["disconnected_since"] = None
            print(f"[WiFiManager] Reconnected to saved Wi-Fi '{ssid}' ({ip_addr}).", flush=True)
            return
        time.sleep(0.6)

    enter_ap_mode(error_msg="No saved Wi-Fi network was reachable. Select a network below.", do_prescan=True)


# ---------------------------------------------------------------------------
# Background Watchdog Thread
# ---------------------------------------------------------------------------
def watchdog_loop() -> None:
    ensure_ap_profile()
    boot_start = time.time()
    nudge_sent = False

    while True:
        try:
            with state_lock:
                cur_mode = wifi_state["mode"]

            if cur_mode == "CONNECTING":
                time.sleep(1.5)
                continue

            if is_ap_active():
                with state_lock:
                    wifi_state["mode"] = "AP_MODE"
                    ap_since = wifi_state["ap_started_at"] or time.time()
                    wifi_state["ap_started_at"] = ap_since

                # Periodically check if a saved Wi-Fi returned ONLY when no phone is connected
                if (time.time() - ap_since) >= AP_IDLE_RECHECK_SEC and not has_ap_clients():
                    saved = list_saved_wifi_profiles()
                    if saved:
                        with state_lock:
                            wifi_state["mode"] = "CONNECTING"
                        try_reconnect_saved()
                time.sleep(4.0)
                continue

            ok, ssid, ip_addr = is_sta_connected()
            if ok and ip_addr:
                nudge_sent = False
                with state_lock:
                    if wifi_state["mode"] != "CONNECTED":
                        print(f"[WiFiManager] Wi-Fi online: '{ssid}' ({ip_addr})", flush=True)
                    wifi_state["mode"] = "CONNECTED"
                    wifi_state["connected_ssid"] = ssid
                    wifi_state["connected_ip"] = ip_addr
                    wifi_state["disconnected_since"] = None
                    wifi_state["last_error"] = None
                time.sleep(5.0)
                continue

            # Not connected to any STA Wi-Fi
            now = time.time()
            with state_lock:
                if wifi_state["disconnected_since"] is None:
                    wifi_state["disconnected_since"] = boot_start if cur_mode == "CHECKING" else now
                disc_elapsed = now - wifi_state["disconnected_since"]
                wifi_state["mode"] = "CHECKING"
                wifi_state["connected_ssid"] = None
                wifi_state["connected_ip"] = None

            # Gently nudge NetworkManager once to connect to saved Wi-Fi
            if not nudge_sent and disc_elapsed >= 4.0:
                nudge_sent = True
                if list_saved_wifi_profiles():
                    run_cmd(["nmcli", "device", "connect", WIFI_IFACE], timeout=12)

            if disc_elapsed >= CONNECT_TIMEOUT:
                nudge_sent = False
                enter_ap_mode(error_msg=None, do_prescan=True)
                continue

            time.sleep(2.0)
        except Exception as exc:
            print(f"[WiFiManager] Watchdog error: {exc}", flush=True)
            time.sleep(4.0)


# ---------------------------------------------------------------------------
# Flask Routes — Captive Portal (AP Mode) + Management UI (STA Mode)
# ---------------------------------------------------------------------------
def serve_portal_page():
    return send_from_directory(STATIC_DIR, "portal.html")


@app.route("/")
def root_route():
    with state_lock:
        mode = wifi_state["mode"]
    if mode in ("AP_MODE", "CONNECTING"):
        return serve_portal_page()
    # When normally connected on LAN/Wi-Fi, redirect port 80 straight to DrowsyGuard AR Dashboard (:5000)!
    host_only = request.host.split(":")[0]
    return redirect(f"http://{host_only}:{DASHBOARD_PORT}/", code=302)


@app.route("/wifi")
def wifi_portal_route():
    return serve_portal_page()


@app.route("/favicon.ico")
def favicon_ico():
    ico_path = os.path.join(STATIC_DIR, "favicon.ico")
    if os.path.exists(ico_path):
        return send_from_directory(STATIC_DIR, "favicon.ico", mimetype="image/x-icon")
    return ("", 204)


@app.route("/favicon.svg")
def favicon_svg():
    return send_from_directory(STATIC_DIR, "favicon.svg", mimetype="image/svg+xml")


# Standard OS Captive Portal Detection Endpoints (Android, iOS, macOS, Windows, Firefox)
@app.route("/generate_204")
@app.route("/gen_204")
@app.route("/hotspot-detect.html")
@app.route("/library/test/success.html")
@app.route("/connecttest.txt")
@app.route("/ncsi.txt")
@app.route("/redirect")
@app.route("/canonical.html")
@app.route("/success.txt")
@app.route("/fwlink")
@app.route("/mobile/status.php")
def captive_probe():
    with state_lock:
        mode = wifi_state["mode"]
    if mode in ("AP_MODE", "CONNECTING"):
        return redirect(f"http://{AP_IP}/", code=302)
    return ("", 204)


@app.route("/api/health")
def api_health():
    with state_lock:
        mode = wifi_state["mode"]
    return jsonify(
        {
            "status": "healthy",
            "service": "drowsyguard-wifi",
            "mode": mode,
            "ap_ssid": AP_SSID,
            "ap_ip": AP_IP,
            "timestamp": datetime.now(MY_TZ).isoformat(timespec="seconds"),
            "timezone": "Asia/Kuala_Lumpur",
        }
    )


@app.route("/api/wifi/status")
def api_status():
    ok, ssid, ip_addr = is_sta_connected()
    with state_lock:
        mode = wifi_state["mode"]
        if ok and mode != "CONNECTING":
            mode = "CONNECTED"
        payload = {
            "mode": mode,
            "connected_ssid": ssid if ok else wifi_state["connected_ssid"],
            "connected_ip": ip_addr if ok else wifi_state["connected_ip"],
            "connecting_ssid": wifi_state["connecting_ssid"],
            "ap_ssid": AP_SSID,
            "ap_ip": AP_IP,
            "hostname": f"{socket.gethostname()}.local",
            "mac": read_wlan_mac(),
            "pi_temp_c": read_pi_temp(),
            "dashboard_port": DASHBOARD_PORT,
            "drowsy_app_running": is_drowsy_app_running(),
            "timeout_sec": CONNECT_TIMEOUT,
            "last_error": wifi_state["last_error"],
            "last_success": wifi_state["last_success"],
        }
    return jsonify(payload)


@app.route("/api/wifi/scan")
def api_scan():
    force = request.args.get("rescan", "0") == "1"
    ap_up = is_ap_active()
    networks = scan_wifi_networks(rescan=force and not ap_up)
    with state_lock:
        scan_ts = wifi_state["scan_timestamp"]
    return jsonify(
        {
            "ok": True,
            "source": "cached" if ap_up else "live",
            "scan_timestamp": scan_ts,
            "networks": networks,
        }
    )


@app.route("/api/wifi/saved")
def api_saved():
    return jsonify({"ok": True, "profiles": list_saved_wifi_profiles()})


@app.route("/api/wifi/connect", methods=["POST"])
def api_connect():
    data = request.get_json(silent=True) or {}
    ssid = str(data.get("ssid", "")).strip()
    password = str(data.get("password", ""))

    if not ssid or len(ssid) > 32:
        return jsonify({"ok": False, "error": "Please enter a valid Wi-Fi SSID (1–32 characters)."}), 400
    if password and (len(password) < 8 or len(password) > 63):
        return jsonify({"ok": False, "error": "Wi-Fi password must be 8–63 characters (or empty for open Wi-Fi)."}), 400

    with state_lock:
        if wifi_state["mode"] == "CONNECTING":
            return jsonify({"ok": False, "error": "Already attempting a Wi-Fi connection. Please wait..."}), 409
        wifi_state["mode"] = "CONNECTING"
        wifi_state["connecting_ssid"] = ssid
        wifi_state["last_error"] = None

    threading.Thread(target=try_connect_wifi, args=(ssid, password), daemon=True).start()
    return jsonify(
        {
            "ok": True,
            "status": "connecting",
            "ssid": ssid,
            "hostname": f"{socket.gethostname()}.local",
            "dashboard_port": DASHBOARD_PORT,
        }
    )


@app.route("/api/wifi/forget", methods=["POST"])
def api_forget():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    if not name or name == AP_CON_NAME:
        return jsonify({"ok": False, "error": "Invalid profile name."}), 400

    rc, _, err = run_cmd(["nmcli", "connection", "delete", name], timeout=10)
    if rc != 0:
        return jsonify({"ok": False, "error": err or f"Failed to forget '{name}'."}), 400
    return jsonify({"ok": True, "deleted": name})


@app.route("/api/wifi/reconnect", methods=["POST"])
def api_reconnect():
    with state_lock:
        if wifi_state["mode"] == "CONNECTING":
            return jsonify({"ok": False, "error": "Connection attempt already in progress."}), 409
        wifi_state["mode"] = "CONNECTING"
        wifi_state["connecting_ssid"] = "Saved Wi-Fi"
        wifi_state["last_error"] = None
    threading.Thread(target=try_reconnect_saved, daemon=True).start()
    return jsonify({"ok": True})


@app.route("/api/wifi/start-ap", methods=["POST"])
def api_start_ap():
    def _delayed_ap():
        time.sleep(1.5)
        enter_ap_mode(error_msg=None, do_prescan=True)

    threading.Thread(target=_delayed_ap, daemon=True).start()
    return jsonify({"ok": True, "ap_ssid": AP_SSID, "ap_ip": AP_IP})


# Catch-all route so ANY arbitrary URL visited on a phone while in AP mode opens the Captive Portal
@app.route("/<path:unknown_path>")
def catch_all(unknown_path: str):
    with state_lock:
        mode = wifi_state["mode"]
    if mode in ("AP_MODE", "CONNECTING"):
        return redirect(f"http://{AP_IP}/", code=302)
    return redirect(f"http://{request.host.split(':')[0]}:{DASHBOARD_PORT}/", code=302)


if __name__ == "__main__":
    print(f"[WiFiManager] Starting DrowsyGuard WiFiManager (AP={AP_SSID} @ {AP_IP}, timeout={CONNECT_TIMEOUT}s)...", flush=True)
    threading.Thread(target=watchdog_loop, daemon=True).start()
    app.run(host="0.0.0.0", port=PORTAL_PORT, threaded=True)
