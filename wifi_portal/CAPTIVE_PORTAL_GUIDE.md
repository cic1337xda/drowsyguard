# Captive Portal State Machine & Smartphone Provisioning Guide

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](CAPTIVE_PORTAL_GUIDE.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](CAPTIVE_PORTAL_GUIDE_MY.md)**

---

## 1. Watchdog State Machine

```text
  [Boot / Link Lost]
         │
         ▼
    (CHECKING) ──── wlan0 connects within 25s ───► (CONNECTED · STA Mode)
         │                                               │
   Timeout ≥ 25s                                   Link drops ≥ 25s
         │                                               │
         ▼                                               ▼
  Pre-scan SSIDs ──► Start AP "DrowsyGuard-Setup" @ 192.168.4.1 (AP_MODE)
                                   │
                     User submits SSID + Password
                                   │
                                   ▼
                             (CONNECTING)
                          ┌────────┴────────┐
                      IP Acquired       Auth / Timeout Fail
                          │                 │
                          ▼                 ▼
                  (CONNECTED · STA)   Delete failed profile
                  (Profile Saved!)    Re-open AP with error banner
```

---

## 2. How OS Captive Portal Auto-Popup Works

When NetworkManager activates `drowsyguard-ap` (`ipv4.method shared`, `ipv4.addresses 192.168.4.1/24`), it automatically launches `dnsmasq-base` bound **only** to `wlan0` and loads `/etc/NetworkManager/dnsmasq-shared.d/drowsyguard-captive.conf`:

```ini
address=/#/192.168.4.1
dhcp-option=114,http://192.168.4.1/
```

* **`address=/#/192.168.4.1`**: Resolves all DNS lookups to the Pi while in hotspot mode (never affects normal STA mode).
* **`dhcp-option=114`**: Implements **RFC 8910 Captive Portal API**, immediately notifying iOS 14+ and Android 11+ devices to present the sign-in portal sheet.
* **HTTP Probe Handlers**: `/generate_204` (Android), `/hotspot-detect.html` (iOS/macOS), `/connecttest.txt` (Windows), `/canonical.html` (Firefox), and all wildcard paths redirect `302` to `http://192.168.4.1/`.

---

## 3. Smartphone Provisioning Steps

1. Power on the Raspberry Pi 5 in a new location (e.g., vehicle cabin or presentation hall).
2. Wait **25 seconds** if no known Wi-Fi is available.
3. On your phone, open Wi-Fi Settings and connect to **`DrowsyGuard-Setup`** (open network).
4. The **DrowsyGuard Wi-Fi Setup** portal opens automatically (if not, browse to `http://192.168.4.1`).
5. Tap your desired Wi-Fi network (e.g., your phone hotspot or router), enter the password, and tap **Connect & Save**.
6. Wait ~15 seconds, reconnect your phone to that Wi-Fi network, and open **`http://pi.local:5000`**.
7. If you typed the wrong password, **`DrowsyGuard-Setup`** automatically reopens after ~20 seconds displaying an error banner so you can retry immediately.
