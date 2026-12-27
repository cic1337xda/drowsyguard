# Panduan Mesin Keadaan Portal Captive & Persediaan Telefon Pintar

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](CAPTIVE_PORTAL_GUIDE.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](CAPTIVE_PORTAL_GUIDE_MY.md)**

---

## 1. Aliran Mesin Keadaan (*Watchdog State Machine*)

```text
  [Boot / Wi-Fi Terputus]
            │
            ▼
       (CHECKING) ──── wlan0 bersambung < 25s ───► (CONNECTED · Mod STA)
            │                                               │
      Tamat Masa ≥ 25s                               Terputus ≥ 25s
            │                                               │
            ▼                                               ▼
  Imbas SSID awal ──► Buka AP "DrowsyGuard-Setup" @ 192.168.4.1 (AP_MODE)
                                     │
                     Pengguna hantar SSID + Kata Laluan
                                     │
                                     ▼
                               (CONNECTING)
                           ┌─────────┴─────────┐
                      Dapat IP             Gagal / Salah Password
                           │                   │
                           ▼                   ▼
                   (CONNECTED · STA)     Padam profil gagal
                   (Profil Disimpan!)    Buka semula AP dengan mesej ralat
```

---

## 2. Mekanisme Auto-Popup Captive pada Android & iPhone

Apabila NetworkManager mengaktifkan `drowsyguard-ap` (`ipv4.method shared`, `192.168.4.1/24`), ia memulakan `dnsmasq-base` khusus pada `wlan0` dan memuatkan `/etc/NetworkManager/dnsmasq-shared.d/drowsyguard-captive.conf`:

```ini
address=/#/192.168.4.1
dhcp-option=114,http://192.168.4.1/
```

* **`address=/#/192.168.4.1`**: Mengalihkan semua pertanyaan DNS ke Pi semasa mod hotspot sahaja.
* **`dhcp-option=114`**: Mematuhi **RFC 8910 Captive Portal**, mencetuskan tetingkap log masuk portal secara automatik pada iOS 14+ dan Android 11+.
* **Pengendali Probe OS**: `/generate_204` (Android), `/hotspot-detect.html` (iOS/macOS), `/connecttest.txt` (Windows), `/canonical.html` (Firefox) dialihkan terus ke `http://192.168.4.1/`.

---

## 3. Langkah Sambungan Menggunakan Telefon Pintar

1. Hidupkan Raspberry Pi 5 di lokasi baru (contohnya di dalam kereta atau dewan pembentangan FYP).
2. Tunggu **25 saat** jika tiada rangkaian Wi-Fi tersimpan di kawasan tersebut.
3. Buka Tetapan Wi-Fi di telefon dan sambung ke **`DrowsyGuard-Setup`** (rangkaian terbuka).
4. Portal **DrowsyGuard Wi-Fi Setup** akan terbuka automatik (atau buka `http://192.168.4.1` dalam pelayar).
5. Sentuh nama Wi-Fi sasaran, masukkan kata laluan, dan tekan **Connect & Save**.
6. Tunggu ~15 saat, sambung semula telefon ke Wi-Fi tersebut, dan buka **`http://pi.local:5000`**.
7. Jika kata laluan salah, hotspot **`DrowsyGuard-Setup`** akan dibuka semula secara automatik bersama mesej ralat untuk percubaan semula.
