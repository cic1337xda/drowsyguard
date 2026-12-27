# Pemasangan, Servis `systemd` & Penyejukan Terma (`deploy/`)

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](README_MY.md)**

---

## Mengapa `systemd` Natif Berbanding Docker pada Pi 5

Pada Raspberry Pi 5, `Picamera2` bergantung terus pada pemacu host `libcamera` / `libpisp` serta cip perkakasan `/dev/media*`, `/dev/dma_heap`, dan `/dev/gpiochip4` (`lgpio`). Menjalankan servis melalui `systemd` natif lebih stabil, ringan, cepat hidup semasa boot, dan bebas konflik kebenaran kontena.

---

## Senarai Fail Pemasangan

| Fail | Lokasi Sasaran di Raspberry Pi 5 | Tujuan |
| :--- | :--- | :--- |
| [`install.sh`](install.sh) | Jalankan `sudo bash deploy/install.sh` | Pemasang automatik (DNS captive, muat turun model, aktifkan servis) |
| [`drowsyguard-app.service`](drowsyguard-app.service) | `/etc/systemd/system/` | Auto-mula Studio AR DrowsyGuard (`:5000`) sebagai pengguna `pi` |
| [`drowsyguard-wifi.service`](drowsyguard-wifi.service) | `/etc/systemd/system/` | Auto-mula Watchdog Wi-Fi & Portal Captive (`:80` / `192.168.4.1`) |
| [`drowsyguard-captive.conf`](drowsyguard-captive.conf) | `/etc/NetworkManager/dnsmasq-shared.d/` | DNS Captive + RFC 8910 Option 114 (aktif semasa mod AP sahaja) |
| [`pi5-fan-curve.txt`](pi5-fan-curve.txt) | Tambah ke `/boot/firmware/config.txt` | Lengkung penyejukan kipas PWM senyap & sejuk (`35°C → 68°C`) |

---

## Arahan Kawalan Servis & Semakan Kesihatan

```bash
# Semak status kedua-dua servis khusus projek (TZ=Asia/Kuala_Lumpur)
sudo systemctl status drowsyguard-app drowsyguard-wifi

# Sahkan healthcheck HTTP (memulangkan JSON dengan cap masa GMT+8)
curl -s http://localhost:5000/api/health
curl -s http://localhost/api/health

# Mulakan semula atau hentikan
sudo systemctl restart drowsyguard-app
sudo systemctl stop drowsyguard-app

# Lihat log secara langsung
journalctl -u drowsyguard-app -f
journalctl -u drowsyguard-wifi -f
```

---

## Lengkung Penyejukan Aktif Raspberry Pi 5

| Suhu Ambang | Histeresis | Kelajuan PWM (`0–255`) | Tahap Aliran Udara |
| :--- | :--- | :--- | :--- |
| **35°C** | 5°C | `95` (~37%) | Angin lembut & senyap sebaik Pi dihidupkan |
| **48°C** | 5°C | `155` (~60%) | Beban berterusan MediaPipe + strim 720p |
| **58°C** | 5°C | `210` (~82%) | Kabin panas / sesi pembentangan panjang |
| **68°C** | 5°C | `255` (100%) | Perlindungan penuh jauh di bawah had throttle 80°C |
