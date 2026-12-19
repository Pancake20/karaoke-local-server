# Catatan Packaging (untuk DevOps)

Status: **belum final**, hanya satuan kerja aplikasi. `npm run build` sudah
menghasilkan artefak siap dipaket; `electron-builder` sudah dikonfigurasi di
`package.json` dan **terbukti** menghasilkan AppImage di mesin pengembang
(Arch/CachyOS), tetapi target `deb` **gagal di mesin ini** karena `fpm`
(bundel electron-builder) tidak bisa membuat paket deb di distro Arch.
Uji ulang di runner Ubuntu/Debian.

## Yang sudah ada

```bash
cd electron
npm ci
npm run build        # dist/main (ESM) + dist/preload (CJS) + dist/renderer
npm run dist:linux   # electron-builder --linux: AppImage + deb → release/
```

Konfigurasi di `package.json` → `build`:

| Kunci | Nilai |
| --- | --- |
| `appId` | `id.karaoke.room` |
| `productName` | `Karaoke Room` |
| `executableName` | `karaoke-room` (tidak boleh karakter `@`) |
| `files` | `dist/**/*`, `filters/*.txt`, `package.json` |
| `asar` | `true` (filter adblock ikut di dalam asar) |
| `linux.target` | `AppImage`, `deb` |
| `linux.category` | `AudioVideo` |

## Hasil uji di mesin dev (2026-12-13)

| Target | Hasil |
| --- | --- |
| `--linux dir` | ✅ `release/linux-unpacked/` (288 MB), binary `karaoke-room`, `app.asar` 14 MB berisi `dist/` + `filters/` |
| `--linux AppImage` | ✅ `release/Karaoke Room-0.1.0 AppImage` ±129 MB |
| `--linux deb` | ❌ `fpm ... process failed 1` (fpm Ruby tidak cocok dengan Arch). Jalankan di Ubuntu 22.04/24.04 runner. |

Binary `linux-unpacked/karaoke-room` sudah dicoba di mesin dev: adblocker
memuat dua filter, mode mock berjalan, tidak ada `ERR_FILE_NOT_FOUND`.

## Langkah di runner Ubuntu (usulan CI)

```yaml
- run: cd electron && npm ci
- run: cd electron && npm run test && npm run build && npm run test:smoke   # xvfb-run -a
- run: cd electron && npx electron-builder --linux deb AppImage
- upload: electron/release/*.deb, electron/release/*.AppImage
```

Prasyarat runner (Ubuntu 24.04, nama paket per 2026-12-14): `binutils` (`ar`),
`fakeroot`, `dpkg`, `xvfb`, `libgtk-3-0t64`, `libnss3`, `libasound2t64`,
`libgbm1`, `libxss1`, `libxtst6`, `libatspi2.0-0t64`, `libatk-bridge2.0-0t64`,
`libdrm2`, `libxkbcommon0`, `libxcomposite1`, `libxdamage1`, `libxrandr2`.

Catatan nama paket di 24.04: paket lama `libatspi2.0-0` **berganti nama**
menjadi `libatspi2.0-0t64` (bukan dihapus) — itu dependensi aksesibilitas
Chromium; tanpa paket ini Electron gagal jalan dengan error pustaka. Paket
lama yang berganti nama dengan cara sama: `libgtk-3-0` -> `libgtk-3-0t64`,
`libasound2` -> `libasound2t64`, `libatk-bridge2.0-0` -> `libatk-bridge2.0-0t64`.
`libatk-bridge2.0-0t64` sudah menarik `libatspi2.0-0t64` sebagai dependensi,
tetapi tetap ditulis eksplisit agar jelas. `fakeroot`/`dpkg`/`xvfb` dipakai
runner; hanya `binutils` yang wajib bagi fpm electron-builder.

## Keputusan yang perlu DevOps

1. **Autostart & kiosk sesi OS**: paket `.deb` hanya memasang aplikasi. Untuk
   mini PC ruangan tetap perlu unit systemd user (atau autostart XDG) +
   display manager tanpa panel/taskbar. Rekomendasi ringkas:
   ```ini
   # ~/.config/systemd/user/karaoke-room.service
   [Service]
   Environment=KARAOKE_API_URL=http://192.168.1.10:8080
   Environment=KARAOKE_REVERB_URL=ws://192.168.1.10:8083
   # KARAOKE_REVERB_KEY tidak perlu: app mengambil key dari
   # GET /api/local/realtime/config. Set hanya bila ingin mengunci key
   # eksplisit (nilainya harus sama dengan REVERB_APP_KEY server).
   ExecStart=/opt/Karaoke Room/karaoke-room
   Restart=always
   ```
   (path executable mengikuti hasil install; verifikasi di runner.)
2. **Ikon & nama desktop**: belum ada ikon aplikasi kustom (electron-builder
   memakai ikon default Electron) dan peringatan `desktopName` muncul karena
   opsi itu tidak lolos validasi skema electron-builder 26.18.0. Tambahkan
   `linux.icon` (512×512 PNG) dan `desktop` entry bila perlu.
3. **Perubahan ukuran paket**: `react`/`react-dom` ikut ke `node_modules`
   dalam asar (tidak terpakai saat runtime karena renderer sudah di-bundle
   Vite). Bisa dipindah ke `devDependencies` jika bundling Vite tetap
   resolve — hemat ±5 MB.
4. **Kunci jaringan**: aplikasi belum memakai proxy/kiosk jaringan; whitelist
   navigasi hanya di level aplikasi.

<<<<<<< HEAD
## Hasil uji di runner Ubuntu (2026-12-14) — keadaan akhir

Bagian ini adalah **satu-satunya tabel hasil uji yang berlaku**. Dua baris
"gagal" di bawah adalah keadaan sebelum perbaikan build di branch ini; angka
terakhir di setiap baris adalah keadaan master + perbaikan build.

Build dijalankan di **container Ubuntu 24.04.5 LTS** (Node 22.24.0), pada
pohon master (`9c308bc`) + commit build-fix di atasnya.

| Tahap | Sebelum perbaikan | **Keadaan akhir (berlaku)** |
| --- | --- | --- |
| `npm ci` | exit 0 | exit 0 |
| `npm run build` | **exit 2**, 31 error TS (`tsconfig` extends ke luar folder) | **exit 0**, 0 error TS |
| `electron-builder --linux deb AppImage` | **exit 1**, `fpm`: *Parent directory does not exist: release/@karaoke* | **exit 0**, `.deb` **dan** `.AppImage` terbuat |
| `npx vitest run` | — | **161/161 (17 berkas)** (sama dengan master; tidak ada berkas test yang berubah) |
| Runtime `linux-unpacked/karaoke-room` (xvfb) | — | proses hidup sampai timeout, **dua baris `[adblock] filter dimuat`** muncul |
| AppImage dijalankan dengan profil sementara (`KARAOKE_USER_DATA`) | — | hidup sampai timeout; profil terisi, `device.json` **tidak** dibuat (kios belum dipasangkan) |

`sha256sum -c AUDIT_FINGERPRINT_final.sha256` dari dalam `electron/` dijalankan
**sekali** pada keadaan akhir: **67/67 OK**. Manifest itu ikut berubah karena
`package.json`, `package-lock.json`, `tsconfig.json`, dan berkas dokumen ini
termasuk yang di-hash — perubahan build **tidak** dikeluarkan dari hash.

### Artefak (build dengan perbaikan)

| Berkas | Ukuran (byte) |
| --- | --- |
| `release/karaoke-room-0.1.0-amd64.deb` | 102.756.824 (98 MB) |
| `release/karaoke-room-0.1.0-x86_64.AppImage` | 129.635.052 (124 MB) |

Perbedaan ukuran dari catatan mesin dev: AppImage di mesin dev tercatat
±129 MB dengan nama `Karaoke Room-0.1.0.AppImage`; sekarang nama berkas dan
paket diubah (lihat perbaikan) sehingga ukurannya sedikit berbeda.

### Di mana `device.json` mendarat (di luar asar)

`device.json` **tidak pernah** berada di dalam `app.asar`. Ia ditulis ke
`app.getPath('userData')` (`dist/main/backend/client.js`:
`path.join(app.getPath('userData'), 'device.json')`), dan bila env
`KARAOKE_USER_DATA` diisi, `dist/main/index.js` memanggil
`app.setPath('userData', …)` sebelum jendela lahir.

Bukti pada paket hasil build ini:

| Pemeriksaan | Hasil |
| --- | --- |
| isi `app.asar` (AppImage **dan** deb) | 793 entri; `dist/`, `filters/`, `node_modules/`, `package.json` |
| `app.asar` memuat `device.json`? | **tidak** (0 entri berakhiran `device.json`) |
| `find` di seluruh isi deb | tidak ada `device.json` |
| kode paket membaca `userData` | `true` (`path.join(app.getPath('userData'), 'device.json')`) |
| default path (tanpa env) | `$HOME/.config/Karaoke Room/device.json` |
| dengan `KARAOKE_USER_DATA=/x` | `/x/device.json` |
| AppImage dijalankan (xvfb, profil sementara) | proses hidup sampai timeout, folder profil terisi `Cache/`, `Preferences`, `Local State`, …; tidak ada `device.json` karena kios **belum dipasangkan** (berkas baru lahir lewat pairing, bukan saat boot) |

Catatan: `--user-data-dir=…` **tidak** dipakai aplikasi ini untuk profil
device; flag itu milik Chromium dan tidak mengubah `app.getPath('userData')`.
Gunakan `KARAOKE_USER_DATA` (atau `$HOME/.config/Karaoke Room`).

### Blocker build pada commit ini

`npm run build` gagal tanpa perubahan konfigurasi. Dua penyebab terpisah:

1. `electron/tsconfig.json` mewarisi `../frontend/tsconfig.base.json`. Berkas
   itu **tidak ada di dalam image/CI `electron/`** (folder `frontend/` bukan
   bagian dari unit build electron), jadi `error TS5083: Cannot read file
   '/build/frontend/tsconfig.base.json'`, dan 31 error turunan
   (`esModuleInterop`, `allowSyntheticDefaultImports`, `import.meta`,
   `skipLibCheck`, DOM lib untuk `electron.d.ts`).
2. Nama paket `@karaoke/room-electron` membuat electron-builder menulis deb ke
   `release/@karaoke/…` yang tidak pernah dibuat, sehingga `fpm` gagal dengan
   *Parent directory does not exist*. Selain itu `fpm` bundel electron-builder
   butuh `ar` (paket `binutils`) yang tidak ada di `ubuntu:24.04` minimal.

### Perbaikan yang dipakai (diusulkan sebagai PR terpisah, bukan di PR #1)

1. `electron/tsconfig.json`: lepas `extends` ke `frontend/`, salin nilai yang
   dipakai (`target ES2022`, `module ESNext`, `moduleResolution Bundler`,
   `lib ES2023 + DOM`, `esModuleInterop`, `allowSyntheticDefaultImports`,
   `resolveJsonModule`, `isolatedModules`, `verbatimModuleSyntax`,
   `skipLibCheck`, `strict`, dll). Build jadi `exit 0`, **0 error TS**.
2. `electron/package.json`: `name` → `karaoke-room-electron` (tanpa `@`), dan
   `build.artifactName` → `karaoke-room-${version}-${arch}.${ext}` supaya nama
   berkas tidak memuat spasi. `package-lock.json` ikut diubah `name`-nya.
3. Runner wajib memasang `binutils` (`ar`), `fakeroot`, `dpkg`, `xvfb`, dan
   pustaka runtime Electron (`libgtk-3-0t64`, `libnss3`, `libasound2t64`,
   `libgbm1`, `libxss1`, `libxtst6`, `libatk-bridge2.0-0t64`, `libdrm2`,
   `libxkbcommon0`, `libxcomposite1`, `libxdamage1`, `libxrandr2`).

### Keterbatasan yang diketahui pada paket Linux

Tiga hal ini bukan kegagalan build dan sengaja tidak diperbaiki di branch
build-fix; dicatat supaya tidak dilaporkan sebagai bug saat pemasangan.

1. **`desktopName` tidak diset** (`desktop.entry` hanya berisi `Name`,
   `Comment`, `StartupWMClass`). electron-builder memperingatkan bahwa tanpa
   `desktopName` + `linux.syncDesktopName: true`, sebagian desktop environment
   tidak mengaitkan jendela dengan entri `.desktop`-nya, sehingga ikon aplikasi
   bisa muncul terpisah di taskbar alih-alih bergabung. Pada kiosk fullscreen
   hampir tidak terlihat, tetapi teknisi yang memeriksa taskbar akan bingung.
2. **fpm men-downcase nama paket** karena `productName` "Karaoke Room" memuat
   spasi dan huruf kapital (peringatan `oldname: "Karaoke Room" -> fixedname:
   "karaoke room"`). Akibatnya nama tampilan di menu aplikasi menjadi huruf
   kecil. Paket tetap terbuat dan berfungsi.
3. **Ikon masih ikon default Electron** (belum ada `linux.icon`). Di mini PC
   pelanggan ikon akan terlihat sebagai logo Electron, bukan logo karaoke. Ini
   kosmetik yang langsung terlihat pelanggan; perbaikannya = menambahkan
   `linux.icon` 512×512 PNG.

### Bukti adblocker membaca filter dari dalam asar

Isi `app.asar` (dibaca dari header asar hasil build):

```
filters/easylist.txt        2.187.900 byte
filters/ublock-filters.txt    455.159 byte
dist/**.js                     20 berkas
```

Saat `linux-unpacked/karaoke-room` dijalankan (xvfb, headless):

```
[adblock] filter dimuat: easylist.txt (2186667 byte)
[adblock] filter dimuat: ublock-filters.txt (454353 byte)
```

Ukuran yang tercetak (2.186.667 / 454.353) adalah panjang string setelah
`readFile(..., 'utf8')` + `.trim()`; ukuran byte mentahnya ada di tabel asar
di atas (2.187.900 / 455.159). Angka patokan yang diminta Koordinator
(±83,8 KB dan ±10,5 KB) **tidak diturunkan dari repo ini** — entah versi
filter di commit lain, atau ukuran terkompresi dengan alat berbeda; gzip
berkas yang sama di sini menghasilkan 772.358 dan 113.801 byte. Yang
terbukti di build ini: kedua berkas ikut ke dalam asar **dan** termuat saat
runtime tanpa error `Daftar filter adblocker tidak ditemukan di filters/.`.

### Batasan kiosk tingkat OS

Electron **tidak bisa** mengunci hal-hal berikut; semuanya harus dikunci di
level OS/sesi, bukan aplikasi:

| Aksi | Kenapa tidak bisa dikunci Electron |
| --- | --- |
| `Ctrl+Alt+F1` … `F12` | Perpindahan VT ditangani kernel/login manager (`logind`), bukan proses GUI |
| Tombol power / reset fisik | Ditangani firmware/ACPI; `systemd-logind` bisa menolak tapi tombol tetap memutus listrik pada reset |
| Kill dari sesi lain (`kill -9`, SSH, `pkill`) | Proses dengan UID sama selalu bisa dibunuh oleh UID itu sendiri / root |

Kiosk sungguhan butuh: autologin user khusus kiosk, sesi Wayland/X tanpa
panel & tanpa shortcut switching VT, `Ctrl+Alt+Fn` dan `SysRq` dinonaktifkan
di `logind`/keyboard config, dan user kiosk tanpa akses shell ke sesi lain.

## Prosedur teknisi: memasang ulang device (hapus `device.json`)
=======
## Prosedur teknisi: memasang ulang device (pairing ulang)

Ada DUA jalan, keduanya tidak bisa dipakai pelanggan dari remote tablet:

| Cara | Kapan | Langkah |
| --- | --- | --- |
| Tahan `Ctrl+Shift+U` ±3 detik | teknisi di depan layar Room | tahan di keyboard mesin Room; layar pairing muncul TANPA restart |
| `kill -USR1 <pid>` | akses SSH | `pkill -USR1 -f karaoke-room` |

Keduanya dihitung di MAIN process (`main/unpair.ts` + `main/window.ts`), bukan
di renderer: kiosk tetap menelan semua input lain, dan tidak ada tombol di UI
yang bisa ditekan pelanggan. Efeknya sama dengan `IPC room:clear-device`:
`device.json` DAN `realtime.json` dihapus, Reverb dihentikan, mode pairing
dibuka, dan renderer langsung menampilkan layar pairing.

Tidak perlu menghentikan aplikasi dan tidak perlu menghapus berkas manual
(menghapus `device.json` saat app berjalan TIDAK cukup: main masih memegang
token di memori).
>>>>>>> origin/master

Profil device disimpan di satu berkas JSON:

```
$HOME/.config/Karaoke Room/device.json
```

Path itu default Electron untuk nama produk (`package.json` →
`productName: "Karaoke Room"`), yaitu `app.getPath('userData')`. Bila kiosk
dijalankan dengan `KARAOKE_USER_DATA`, lokasinya mengikuti folder itu:
`<KARAOKE_USER_DATA>/device.json`. Cache konfigurasi Reverb (key publik
server) ada di sebelahnya sebagai `realtime.json`. Cek cepat dari shell:

```bash
ls -la "$HOME/.config/Karaoke Room/device.json"
# atau, bila KARAOKE_USER_DATA dipakai:
ls -la "${KARAOKE_USER_DATA:-$HOME/.config/Karaoke Room}/device.json"
```

### Langkah (jalur manual, bila kedua trigger tidak tersedia)

1. Hentikan aplikasi supaya berkas tidak ditulis ulang saat proses berjalan:
   ```bash
   systemctl --user stop karaoke-room.service   # bila memakai unit di atas
   pkill -f 'karaoke-room'                      # jalur manual
   ```
2. Cadangkan lalu hapus berkas profil:
   ```bash
   cp "$HOME/.config/Karaoke Room/device.json" "$HOME/device.json.bak"
   rm -f "$HOME/.config/Karaoke Room/device.json"
   ```
3. Jalankan lagi aplikasi:
   ```bash
   systemctl --user start karaoke-room.service   # atau: karaoke-room &
   ```

### Akibatnya

- Berkas tidak ada = "belum dipasangkan": kiosk membuka **layar pairing** dan
  **pairing ulang wajib** dengan kode dari tablet/backend.
- Token device lama tidak berlaku lagi; backend akan menganggap perangkat ini
  perangkat baru setelah pairing.

### Memastikan kiosk TERKUNCI lagi setelah pairing ulang

1. Pastikan berkas profil terisi lagi, dengan izin hanya untuk pemilik:
   ```bash
   ls -l "$HOME/.config/Karaoke Room/device.json"   # harus -rw------- (0600)
   ```
2. Kiosk dianggap terpasang hanya bila isi berkas lolos validasi (`deviceToken`
   ≥ 32 karakter, `roomId` UUID). Bila isi rusak, kiosk **tetap terkunci**
   (tidak membuka pairing) dan menulis baris ini ke log:
   ```
   [kiosk] <path>/device.json RUSAK (<alasan>); kiosk DITAHAN TERKUNCI. ...
   ```
3. Tutup dan buka aplikasi sekali, lalu periksa log — TIDAK boleh ada baris
   `RUSAK`, dan status di footer layar harus menampilkan nama ruangan, bukan
   "Belum dipasangkan".
4. Uji kunci fisik: tekan satu tombol di keyboard layar Room; input harus
   tidak bereaksi (kiosk menelan input saat terpasang).

Tidak ada tombol/mekanisme "force-pair" di UI aplikasi. Satu-satunya jalan
kembali ke layar pairing adalah trigger teknisi (Ctrl+Shift+U ditahan atau
SIGUSR1) atau langkah manual di atas saat aplikasi berhenti.

