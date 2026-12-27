(function () {
  var selectedSsid = "";
  var currentHostname = "pi.local";
  var dashboardPort = 5000;
  var forgetArmed = null;

  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function showToast(msg, kind) {
    var box = document.getElementById("toast-box");
    if (!box) return;
    var el = document.createElement("div");
    el.className = "toast-msg " + (kind === "ok" ? "ok" : kind === "err" ? "err" : "");
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.2s ease";
      setTimeout(function () { el.remove(); }, 220);
    }, 3000);
  }

  function signalSvg(pct) {
    var bars = pct >= 75 ? 4 : pct >= 52 ? 3 : pct >= 28 ? 2 : 1;
    var lit = "var(--sig-lit)";
    var dim = "var(--sig-dim)";
    return (
      '<svg class="sig-bars" viewBox="0 0 18 14" aria-label="' + esc(pct) + '% signal">' +
      '<rect x="1"    y="10" width="2.8" height="3.5" rx="1" fill="' + (bars >= 1 ? lit : dim) + '"/>' +
      '<rect x="5.2"  y="7"  width="2.8" height="6.5" rx="1" fill="' + (bars >= 2 ? lit : dim) + '"/>' +
      '<rect x="9.4"  y="4"  width="2.8" height="9.5" rx="1" fill="' + (bars >= 3 ? lit : dim) + '"/>' +
      '<rect x="13.6" y="1"  width="2.8" height="12.5" rx="1" fill="' + (bars >= 4 ? lit : dim) + '"/>' +
      "</svg>"
    );
  }

  function applyTheme(theme) {
    var isDark = theme !== "light";
    document.documentElement.classList.toggle("dark", isDark);
    document.body.classList.toggle("dark", isDark);
    try { localStorage.setItem("drowsy_theme", isDark ? "dark" : "light"); } catch (e) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", isDark ? "#0b0e14" : "#eef2f7");
    var svg = document.getElementById("theme-svg");
    if (svg) {
      svg.innerHTML = isDark
        ? '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>'
        : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>';
    }
  }

  function lockSvg(secured) {
    if (!secured) return "";
    return (
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="Secured">' +
      '<rect x="4" y="11" width="16" height="10" rx="2"></rect>' +
      '<path d="M8 11V7a4 4 0 0 1 8 0v4"></path>' +
      "</svg>"
    );
  }

  function checkSvg(show) {
    if (!show) return "";
    return (
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">' +
      '<polyline points="20 6 9 17 4 12"></polyline>' +
      "</svg>"
    );
  }

  function loadStatus() {
    return fetch("/api/wifi/status")
      .then(function (r) { return r.json(); })
      .then(function (d) {
        currentHostname = d.hostname || "pi.local";
        dashboardPort = d.dashboard_port || 5000;

        var chip = document.getElementById("status-chip");
        var chipTxt = document.getElementById("status-chip-text");
        var onlineSec = document.getElementById("online-section");
        var retryBtn = document.getElementById("btn-retry-saved");

        if (d.mode === "AP_MODE") {
          chip.className = "status-chip ap";
          chipTxt.textContent = "AP · " + (d.ap_ip || "192.168.4.1");
          onlineSec.classList.add("hidden");
          retryBtn.classList.remove("hidden");
        } else if (d.mode === "CONNECTED") {
          chip.className = "status-chip online";
          chipTxt.textContent = d.connected_ip || "Online";
          onlineSec.classList.remove("hidden");
          retryBtn.classList.add("hidden");
          document.getElementById("online-ssid").textContent = d.connected_ssid || "Wi-Fi";
          document.getElementById("online-ip").textContent = d.connected_ip || currentHostname;
          var host = d.connected_ip || window.location.hostname || currentHostname;
          document.getElementById("open-dashboard-link").href = "http://" + host + ":" + dashboardPort + "/";
        } else {
          chip.className = "status-chip";
          chipTxt.textContent = d.mode === "CONNECTING" ? "Connecting..." : "Checking";
        }

        document.getElementById("foot-host").textContent = currentHostname;
        document.getElementById("foot-temp").textContent =
          typeof d.pi_temp_c === "number" ? d.pi_temp_c.toFixed(1) + "°C" : "--°C";
        document.getElementById("foot-engine").textContent =
          d.drowsy_app_running ? "Engine :" + dashboardPort + " OK" : "Engine Standby";

        var banner = document.getElementById("alert-banner");
        var bannerTxt = document.getElementById("alert-banner-text");
        if (d.last_error) {
          bannerTxt.textContent = d.last_error;
          banner.classList.remove("hidden");
        } else {
          banner.classList.add("hidden");
        }
      })
      .catch(function () {});
  }

  function loadScan(forceRescan) {
    var btn = document.getElementById("btn-scan");
    var listEl = document.getElementById("wifi-list");
    var noteEl = document.getElementById("scan-note");
    if (btn) btn.classList.add("spinning");

    return fetch("/api/wifi/scan?rescan=" + (forceRescan ? "1" : "0"))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (btn) btn.classList.remove("spinning");
        var nets = Array.isArray(d.networks) ? d.networks : [];
        if (noteEl) {
          noteEl.textContent =
            d.source === "cached"
              ? "Showing networks captured before hotspot started. Tap one or type manually."
              : nets.length + " networks found. Tap a row to autofill SSID.";
        }

        if (nets.length === 0) {
          listEl.innerHTML = '<div class="empty-row">No networks found. Enter SSID manually below.</div>';
          return;
        }

        listEl.innerHTML = nets
          .map(function (n) {
            var isSel = selectedSsid === n.ssid;
            var isChecked = isSel || n.in_use;
            return (
              '<button type="button" class="net-row' + (isSel ? " selected" : "") + '" data-ssid="' + esc(n.ssid) + '" data-secured="' + (n.secured ? "1" : "0") + '" data-sec="' + esc(n.security) + '">' +
                '<div class="net-left">' +
                  '<span class="net-check">' + checkSvg(isChecked) + "</span>" +
                  '<div class="net-info">' +
                    '<span class="net-ssid">' + esc(n.ssid) + "</span>" +
                    '<span class="net-sub">' + esc(n.band) + " · " + esc(n.security) + (n.in_use ? ' · <span class="live-tag">Connected</span>' : "") + "</span>" +
                  "</div>" +
                "</div>" +
                '<div class="net-right">' +
                  lockSvg(n.secured) +
                  signalSvg(n.signal) +
                "</div>" +
              "</button>"
            );
          })
          .join("");

        listEl.querySelectorAll(".net-row").forEach(function (row) {
          row.addEventListener("click", function () {
            selectedSsid = row.getAttribute("data-ssid") || "";
            var secured = row.getAttribute("data-secured") === "1";
            var secLabel = row.getAttribute("data-sec") || "WPA2";

            listEl.querySelectorAll(".net-row").forEach(function (r) {
              var active = r === row;
              r.classList.toggle("selected", active);
              var chk = r.querySelector(".net-check");
              if (chk) chk.innerHTML = checkSvg(active);
            });

            var ssidInput = document.getElementById("ssid-input");
            var passInput = document.getElementById("pass-input");
            var secInd = document.getElementById("sec-indicator");

            ssidInput.value = selectedSsid;
            if (secInd) secInd.textContent = secured ? secLabel : "Open network";
            passInput.placeholder = secured ? "Enter password" : "No password required";

            var sec = document.getElementById("connect-section");
            if (sec) sec.scrollIntoView({ behavior: "smooth", block: "center" });
            if (secured) {
              setTimeout(function () { passInput.focus(); }, 200);
            } else {
              passInput.value = "";
            }
          });
        });
      })
      .catch(function () {
        if (btn) btn.classList.remove("spinning");
        listEl.innerHTML = '<div class="empty-row">Scan unavailable. Type SSID manually below.</div>';
      });
  }

  function loadSaved() {
    var listEl = document.getElementById("saved-list");
    return fetch("/api/wifi/saved")
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var profiles = Array.isArray(d.profiles) ? d.profiles : [];
        if (profiles.length === 0) {
          listEl.innerHTML = '<div class="empty-row">No saved networks yet.</div>';
          return;
        }
        listEl.innerHTML = profiles
          .map(function (p) {
            return (
              '<div class="saved-row">' +
                '<div class="saved-name-wrap">' +
                  '<span class="saved-name">' + esc(p.ssid) + "</span>" +
                  (p.active ? '<span class="tag-active">Active</span>' : "") +
                "</div>" +
                '<button type="button" class="btn-forget" data-forget="' + esc(p.name) + '">Forget</button>' +
              "</div>"
            );
          })
          .join("");

        listEl.querySelectorAll(".btn-forget").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var name = btn.getAttribute("data-forget");
            if (forgetArmed !== name) {
              forgetArmed = name;
              listEl.querySelectorAll(".btn-forget").forEach(function (b) {
                b.classList.remove("confirm");
                b.textContent = "Forget";
              });
              btn.classList.add("confirm");
              btn.textContent = "Confirm";
              return;
            }
            forgetArmed = null;
            fetch("/api/wifi/forget", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name: name }),
            })
              .then(function (r) { return r.json(); })
              .then(function (res) {
                if (res.ok) {
                  showToast("Removed '" + name + "'.", "ok");
                  loadSaved();
                  var themeBtn = document.getElementById("theme-btn");
  if (themeBtn) {
    themeBtn.addEventListener("click", function () {
      applyTheme(document.body.classList.contains("dark") ? "light" : "dark");
    });
  }
  applyTheme(localStorage.getItem("drowsy_theme") || "dark");

  loadStatus();
                } else {
                  showToast(res.error || "Could not remove profile.", "err");
                }
              })
              .catch(function () { showToast("Request failed.", "err"); });
          });
        });
      })
      .catch(function () {});
  }

  function showConnecting(ssid) {
    var modal = document.getElementById("connecting-modal");
    document.getElementById("conn-target-ssid").textContent = ssid;
    document.getElementById("conn-tip-ssid").textContent = ssid;
    document.getElementById("conn-tip-url").textContent = "http://" + currentHostname + ":" + dashboardPort;
    modal.classList.add("open");

    var s1 = document.getElementById("st-1");
    var s2 = document.getElementById("st-2");
    var s3 = document.getElementById("st-3");
    s1.className = "s-row active";
    s2.className = "s-row";
    s3.className = "s-row";

    setTimeout(function () {
      s1.className = "s-row done";
      s2.className = "s-row active";
    }, 2000);
    setTimeout(function () {
      s2.className = "s-row done";
      s3.className = "s-row active";
    }, 5200);
  }

  document.getElementById("btn-scan").addEventListener("click", function () {
    loadScan(true);
  });

  document.getElementById("btn-toggle-pass").addEventListener("click", function () {
    var inp = document.getElementById("pass-input");
    var btn = document.getElementById("btn-toggle-pass");
    var showing = inp.type === "text";
    inp.type = showing ? "password" : "text";
    btn.textContent = showing ? "Show" : "Hide";
  });

  document.getElementById("wifi-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var ssid = document.getElementById("ssid-input").value.trim();
    var password = document.getElementById("pass-input").value;
    var btn = document.getElementById("btn-connect");

    if (!ssid) {
      showToast("Enter a Wi-Fi network name.", "err");
      return;
    }
    if (password && password.length < 8) {
      showToast("Password must be at least 8 characters.", "err");
      return;
    }

    btn.disabled = true;
    fetch("/api/wifi/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ssid: ssid, password: password }),
    })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (res) {
        if (!res.ok || !res.d.ok) {
          btn.disabled = false;
          showToast((res.d && res.d.error) || "Unable to connect.", "err");
          return;
        }
        showConnecting(ssid);
      })
      .catch(function () {
        btn.disabled = false;
        showToast("Lost connection to Raspberry Pi.", "err");
      });
  });

  document.getElementById("btn-retry-saved").addEventListener("click", function () {
    fetch("/api/wifi/reconnect", { method: "POST" })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res.ok) showConnecting("saved Wi-Fi");
        else showToast(res.error || "Could not retry.", "err");
      })
      .catch(function () { showToast("Request failed.", "err"); });
  });

  var themeBtn = document.getElementById("theme-btn");
  if (themeBtn) {
    themeBtn.addEventListener("click", function () {
      applyTheme(document.body.classList.contains("dark") ? "light" : "dark");
    });
  }
  applyTheme(localStorage.getItem("drowsy_theme") || "dark");

  loadStatus();
  loadScan(false);
  loadSaved();
  setInterval(loadStatus, 5000);
})();
