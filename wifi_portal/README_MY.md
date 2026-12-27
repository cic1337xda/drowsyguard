# DrowsyGuard AI — Pengurus Wi-Fi & Portal Captive (`wifi_portal/`)

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](README_MY.md)**

---

## Gambaran Keseluruhan

Subsistem `wifi_portal/` melaksanakan **portal captive gaya ESP32 WiFiManager** secara natif pada Raspberry Pi 5 menggunakan **NetworkManager (`nmcli`)**, **`dnsmasq-base`**, dan pelayan web **Flask** ringan pada Port `80`.

* **Hotspot Automatik (AP Fallback):** Jika `wlan0` gagal menyambung ke mana-mana Wi-Fi tersimpan dalam tempoh **`25 saat`** selepas boot (atau selepas terputus), Pi mengimbas rangkaian berdekatan, menyimpan cache, dan membuka hotspot terbuka 2.4 GHz (**`DrowsyGuard-Setup`**) pada **`192.168.4.1/24`**.
* **Antara Muka Mudah Alih 100% Luar Talian:** Tanpa kebergantungan CDN luar supaya paparan captive Android & iPhone dimuat serta-merta dengan tema Gelap/Cerah selari dengan papan pemuka utama.
* **Simpanan Kekal (*Persistent*):** Setiap Wi-Fi yang berjaya disambung disimpan kekal di `/etc/NetworkManager/system-connections/` dengan `autoconnect=yes` dan keutamaan `20`.
* **Dwi-Mod Port 80:** Semasa dalam talian (Mod STA), `http://<IP_PI>/` menghala terus ke Studio AR (`:5000`), manakala `http://<IP_PI>/wifi` sentiasa boleh diakses untuk menukar atau memadam Wi-Fi tersimpan.

---

## Rujukan API (Port `80`)

| Titik Akhir | Kaedah | Fungsi |
| :--- | :--- | :--- |
| `/` | `GET` | Memapar Portal Captive dalam `AP_MODE`; menghala ke `:5000` dalam mod `CONNECTED` |
| `/wifi` | `GET` | Sentiasa memaparkan antara muka pengurus Wi-Fi mudah alih |
| `/api/health` | `GET` | Semakan kesihatan servis beserta mod semasa & cap masa `Asia/Kuala_Lumpur` (GMT+8) |
| `/api/wifi/status` | `GET` | Memulangkan mod, SSID/IP aktif, nama hos, MAC, suhu Pi & status enjin AR |
| `/api/wifi/scan` | `GET` | Mengimbas SSID berdekatan (`?rescan=1` untuk imbasan langsung; guna cache dalam mod AP) |
| `/api/wifi/saved` | `GET` | Menyenaraikan profil Wi-Fi tersimpan dalam NetworkManager |
| `/api/wifi/connect` | `POST` | Menyimpan `{ ssid, password }`, menutup AP, menyambung `wlan0`, atau buka semula AP jika gagal |
| `/api/wifi/forget` | `POST` | Memadam profil Wi-Fi tersimpan `{ name }` |
| `/api/wifi/reconnect` | `POST` | Keluar daripada mod AP dan cuba semula sambungan Wi-Fi tersimpan |

> Semua respons menyertakan pengepala `X-Request-ID`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, dan `Referrer-Policy: strict-origin-when-cross-origin`.

---

## Panduan Terperinci
* 📱 **Panduan Aliran Portal Captive & Mesin Keadaan:** [`CAPTIVE_PORTAL_GUIDE_MY.md`](CAPTIVE_PORTAL_GUIDE_MY.md)
