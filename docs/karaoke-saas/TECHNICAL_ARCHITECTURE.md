# Technical Architecture

## 1. Tech Stack Terpilih
- **Backend (Central Cloud & Local Server):** Laravel 13 (PHP 8.3+, runtime PHP 8.5), PostgreSQL 16, Redis 7, Laravel Reverb (WebSocket), Laravel Sanctum.
- **Frontend (Webapps Browser):** React + Vite + TypeScript strict (npm workspaces: `superadmin`, `cashier`, `tablet`).
- **Room Client:** **Electron** (TypeScript main/preload + renderer Vite React) dengan adblocker dan kiosk lockdown, didistribusikan sebagai satu berkas `karaoke-room-<versi>.AppImage` (keputusan PRD §4).
- **Containerization:** Docker Compose (Nginx, PHP-FPM, Reverb, PostgreSQL, Redis, Queue Worker, Scheduler).

## 2. Arsitektur Hybrid SaaS (Cloud ↔ Local)
```
[Central Cloud Server (VPS)]
  ├── Superadmin Portal (React webapp, /admin/)
  ├── Cloud API & License Issuer (Laravel + Ed25519 Private Key)
  └── PostgreSQL 16 + Redis 7 + Reverb

        ▲
        │ HTTPS (Heartbeat, License Refresh, Minimal Telemetry Sync)
        ▼

[Local Karaoke Server (On-Premise LAN)]
  ├── Local API & License Verifier (Laravel + Ed25519 Public Key)
  ├── Laravel Reverb (WebSocket Server)
  ├── PostgreSQL 16 + Redis 7
  └── Webapps & Client:
        ├── Site Admin / Cashier Webapp (PC Kasir, /cashier/)
        ├── Customer Tablet Webapp (Tablet Android Browser, /tablet/)
        └── Room Client Electron (.AppImage di Mini PC → HDMI Smart TV)
```

## 3. Komunikasi Real-Time (WebSocket Channels)
- `private-room.{room_id}`: Sinkronisasi state sesi (active, paused, warning, ended), sisa timer, status lock tablet, dan antrean lagu.
- `private-site.monitoring`: Status koneksi Mini PC & Tablet (online/offline) untuk dashboard Kasir.
- **Auto-Recovery Room Client:** Saat Mini PC/aplikasi Electron restart, Room Client (main process) memuat `device.json` dari `app.getPath('userData')`, lalu memanggil `GET /api/local/room/state` dengan `device_token` tersebut untuk memulihkan timer, antrean, dan posisi lagu terakhir. Room Client tidak memakai browser kiosk maupun `localStorage`.
