# Respons atas CODE_AUDIT_REPORT — Electron Room Client

- **Tanggal**: 2026-12-14
- **Basis audit**: `CODE_AUDIT_REPORT.md` (FAIL, M1) dan `SECURITY_AUDIT_REPORT.md` (FAIL, SF-1)
- **Laporan auditor tidak diubah.** Status di sana masih FAIL sampai diaudit ulang.

## Status temuan

| Temuan | Status | Perbaikan |
| --- | --- | --- |
| **M1 / SF-1** — `setPairingMode` tidak pernah dipanggil | **Diperbaiki** | `main/pairing.ts` (keputusan murni) + `syncPairingMode()` di `main/index.ts` dipanggil dari `publishStatus()`; test unit + test statis + smoke baru |
| **S1 / SS-1** — test injeksi vacuous | **Diperbaiki** | `bridge.test.ts` kini memanggil `videoScript(evil)` dan memeriksa payload serta `new Function(script)` |
| **S2 / SS-3** — `navigate()` tanpa validasi ID | **Diperbaiki** | `navigate()` memeriksa `isValidVideoId` lalu memakai `watchUrl()`; `bridge.ts` juga memakai `watchUrl()` |
| **S3 / SS-2** — `channels.test.ts` tidak membaca preload | **Diperbaiki** | Test membaca teks `preload/preload.ts`, mengekstrak literal `IPC_CHANNELS`/`PUSH_CHANNELS`, dan membandingkannya persis dengan `shared/ipc.ts` |
| **S4 / SN-3** — smoke tidak menguji mode terkunci | **Diperbaiki** | `smoke/locked.spec.ts`: profil terpasang, tanpa `--mock`, `before-input-event` memeriksa `defaultPrevented` |
| **Audit ulang** — kunci terlambat saat boot | **Diperbaiki** | `loadDevice()` pindah sebelum `createRoomWindow()`, `initialPairingMode` wajib dari pemanggil, `window.ts` tidak lagi hardcode `true`; `refreshStateOnce` tidak di-`await` di boot |
| **N1 / SN-1** — komentar `isValidServerUrl` kontradiktif | **Diperbaiki** | Komentar ditulis ulang |
| **N2** — `config.ts` vs `reverbUrl` env jahat | Tidak dikerjakan | Risiko rendah (kiosk dipasang teknisi); dicatat sebagai sisa |
| **SN-2** — `dist/` ikut ter-commit | Tidak relevan | `electron/.gitignore` sudah memuat `dist/`; `git status` hanya menampilkan `?? electron/` |

## Yang perlu diketahui auditor

- **`pairingMode` awal bukan lagi `true` hardcode.** Audit ulang menemukan celah: jendela lahir dengan input terbuka, lalu dikunci baru setelah `installAdblocker()` (parse ±94 ribu baris) dan `refreshStateOnce()` (tunggu jaringan). Sekarang `boot()` melakukan `await loadDevice()` **sebelum** `createRoomWindow()` dan mengirim `initialPairingMode = wantsPairingMode({ mock, devicePaired: deviceRecord !== null })`. `window.ts` tidak punya nilai default: field `initialPairingMode` wajib di `RoomWindowOptions`, jadi kode yang lupa mengisinya tidak lolos typecheck.
- **Jaringan tidak lagi menahan boot.** `refreshStateOnce()` saat boot dipanggil dengan `void ... .catch(...)`, bukan `await`; `installAdblocker()` juga tidak di-`await` sebelum jendela dibuat. Handler pemutar YouTube dipasang setelah filter siap.
- Karena itu test penjaga tidak memeriksa literal di `window.ts`, melainkan:
  1. `main/pairing.test.ts` — keputusan `!mock && !devicePaired`;
  2. `main/pairing.sync.test.ts` — **test perilaku** pada `syncPairingModeWith` dan `clearDeviceAndSyncPairing` (fungsi yang dipakai `main/index.ts`): device terpasang → `setPairingMode(false)`, belum terpasang → `setPairingMode(true)`, mock → selalu `false`, nilai sama → tidak dipanggil, tanpa window → tidak melempar, serta siklus `clearDevice` yang membuka kembali input. Tidak ada pembacaan teks source di sini;
  2b. `main/clearDevice.wiring.test.ts` — **test sambungan**: memuat `main/index.ts` asli dan memanggil handler `room:clear-device` yang didaftarkan `registerIpc()`, jadi menguji jalur yang benar-benar berjalan di main process (bukan fungsi kembar);
  3. `main/pairing.sync.test.ts` (blok boot) — penjaga urutan boot: `loadDevice` sebelum `createRoomWindow`, `initialPairingMode` terkirim, `window.ts` tanpa `pairingMode: true`, tidak ada `await refreshStateOnce()`;
  4. `smoke/locked.spec.ts` — perilaku runtime pada profil terpasang, diuji **segera setelah window pertama terbuka**, sebelum pairing/YouTube selesai.
- **M1 kini diuji sebagai perilaku, bukan teks.** Putaran terakhir mengganti test yang hanya memeriksa kata di source dengan test pada fungsi yang benar-benar dipakai: `syncPairingModeWith` (argumen `false`/`true` yang dikirim ke `setPairingMode`, mock, idempoten, tanpa window) dan `clearDeviceAndSyncPairing` (siklus reset membuka kembali input, mock tetap terkunci, hapus token gagal tidak melepaskan kunci). Mutasi `setPairingMode(next)` → `setPairingMode(true)` membuat 3 test gagal; sudah dipulihkan.
- **Bug "kunci tidak pernah dipasang" (ditemukan koordinator) diperbaiki.** `pairingMode` dulu ditulis `result.next` walau `applied === false` (jendela belum ada), sehingga panggilan berikutnya melihat `current === next` dan `setPairingMode` tidak pernah dipanggil — kiosk terbuka permanen. Sekarang pencatatan hanya terjadi saat benar-benar diterapkan, dan satu-satunya penulisnya adalah `createPairingModeHolder()` di `main/pairingMode.ts` (modul tanpa impor `electron`, supaya bisa dipakai handler IPC yang diuji) yang juga dipakai `main/index.ts`. Mode awal dari konstruktor jendela ditandai lewat `markApplied()`. `clearDeviceAndSyncPairing` memakai aturan yang sama.
- **Test reproduksi memerah, dibuktikan.** Dikembalikan sementara `applied = result.next` di `pairing.ts` → 2 test gagal; `syncPairingModeWith` diubah agar melaporkan `applied: true` walau tanpa sink → 4 test gagal. Keduanya sudah dipulihkan. (Percobaan pertama saya menyalin logika di test dan mutasi pada `main/index.ts` tidak tertangkap; karena itu pemanggil diekstrak ke holder yang sama.)
- **Temuan auditor: `clearDeviceAndSyncPairing` tidak dipakai produksi.** Benar — handler `room:clear-device` menulis ulang langkahnya manual, sehingga test siklus reset menilai fungsi kembar. Sekarang handler HANYA menyambungkan dependensi (`removeToken: clearDevice`, `stopRealtime` yang aman saat `realtime === null`, `publishStatus`, `setPairingMode`) dan urutan langkahnya tetap milik `clearDeviceAndSyncPairing` lewat `runClearDeviceHandler`. Pemegang state pairing dipindah ke `main/pairingMode.ts` (tanpa impor `electron`) supaya `registerIpc()` di `main/index.ts` bisa memakainya dan test bisa memuat `main/index.ts` asli dengan Electron dimock.
- **Test sambungan memuat produksi, bukan menyalin.** `main/clearDevice.wiring.test.ts` mengimpor `main/index.ts` (Electron, backend, jendela, Reverb, bridge dimock), menjalankan `boot()` yang sama, lalu memanggil handler `room:clear-device` yang benar-benar didaftarkan `registerIpc()`: pengirim asing ditolak sebelum apa pun, pengirim sah menghapus token, memanggil `setPairingMode(true)` di jendela, dan menerbitkan `room:status` dengan `devicePaired: false`/`connection: 'unpaired'`; token gagal dihapus mengembalikan `{ ok: false }` dan kunci tidak pernah dilepas.
- **Mutasi disambungan diuji, bukan hanya dibaca.** Pada `clearDeviceAndSyncPairing`: `state.connection = 'unpaired'` dihapus → 1 test gagal; `deps.publishStatus()` dihapus → 1 test gagal; `state.devicePaired = false` dihapus → 1 test gagal. Mengembalikan handler ke langkah manual ala kode lama → 2 test gagal. Semua sudah dipulihkan (`diff` bersih, 16/16 hijau).
- **Mutasi lain diuji, bukan hanya dibaca.** Enam mutasi sengaja dimasukkan lalu dikembalikan:
  - `wantsPairingMode` → `return true`: 3 unit test gagal (dilaporkan koordinator).
  - `if (state.pairingMode) return` → `if (state.pairingMode || true) return`: smoke gagal tepat di assertion input.
  - `roomWindow?.setPairingMode(...)` dihapus: 2 unit test gagal.
  - `pairingMode: true` dikembalikan di `window.ts`: 1 unit test + smoke gagal (`Expected true Received false`).
  - `loadDevice()` dipindah setelah `createRoomWindow()`: 1 unit test gagal.
  - `await refreshStateOnce()` dikembalikan: 1 unit test gagal.
  - `deps.setPairingMode?.(next)` → `deps.setPairingMode?.(true)`: 3 test perilaku gagal (`Expected false, Received true`).
- **Tidak ada channel baru.** `window.ts` tidak lagi mengirim `room:pairing-mode` (channel itu tidak pernah ada di whitelist). Renderer tetap menyimpulkan mode dari `room:status.devicePaired`.
- **`clearDevice`** tetap sesuai desain: setelah `device = null`, `publishStatus()` memicu `setPairingMode(true)` dan layar pairing kembali dengan input terbuka. Handler IPC kini memanggil `runClearDeviceHandler` → `clearDeviceAndSyncPairing`, bukan menyalin langkahnya; efek khusus main (lupakan objek `device`) tetap di handler setelah token berhasil dihapus.

## Hasil verifikasi (kondisi akhir)

| Perintah | Hasil |
| --- | --- |
| `npx vitest run` | 14 file, **128/128 lulus** (105 sebelum M1, 115 sebelum penjaga boot, 119 sebelum test perilaku, 121 sebelum fix bug `applied`, 125 sebelum sambungan handler `clearDevice`, 128 sesudah) |
| `npm run typecheck` | exit 0 |
| `tsc -p tsconfig.preload.json` | exit 0 |
| `npm run lint` | exit 0 |
| `npm run build` | exit 0; `grep -c setPairingMode dist/main/index.js` = **2**; `dist/main/window.js` memakai `options.initialPairingMode`, tanpa `pairingMode: true` |
| `npx playwright test --config playwright.config.ts` | **4/4 lulus** |

## Sisa pekerjaan

- Audit ulang oleh Code Auditor (putaran keempat).
- Uji paket `.deb` di runner Ubuntu (fpm gagal di mesin dev ini).
- Belum ada commit/push.
- N2 (`config.ts` terhadap `reverbUrl` yang dihitung) belum diuji.
