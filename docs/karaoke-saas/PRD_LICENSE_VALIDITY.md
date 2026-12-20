# PRD: Masa Berlaku Lisensi Mengikuti Tanggal Langganan (item 105)

Keputusan owner 2026-12-20: masa berlaku lisensi site mengikuti **tanggal akhir
langganan ditambah masa tenggang**, bukan lagi bergulir 30 hari sejak lisensi
diterbitkan. Dokumen ini menjadi acuan perubahan Cloud, Superadmin, dan tes untuk
item 105.

## 1. Masalah

Sebelum item 105, `LicenseService::issue()` di Cloud selalu memakai
`issued_at + config('licensing.ttl_days')` (default 30 hari) ketika `expires_at`
tidak diisi manual. Akibatnya:

- Mengubah tanggal akhir langganan di halaman Langganan tidak mengubah lisensi
  sampai lisensi lama kedaluwarsa dan diterbitkan ulang (hingga 30 hari).
- Tanggal berlaku lisensi di halaman Lisensi tidak dapat ditelusuri ke data
  langganan site.
- Site yang langganannya sudah berakhir tetap mendapat lisensi aktif selama
  sisa TTL.

## 2. Aturan Perilaku

### 2.1 Langganan acuan

Langganan acuan sebuah site adalah baris `subscriptions` milik site dengan
`ends_at` terbaru yang statusnya **bukan** `cancelled`. Urutan penentu:
`ends_at` terbaru, lalu `created_at` terbaru bila `ends_at` sama.

Status baris langganan (`active`, `grace_period`, `expired`) tidak menentukan
status lisensi; hanya dipakai untuk mengecualikan baris `cancelled`. Status
lisensi dihitung dari tanggal acuan:

- `now <= ends_at`: `active`
- `ends_at < now <= expires_at`: `grace_period`
- `now > expires_at`: `expired`

Batas dibandingkan inklusif agar detik terakhir `ends_at` (23:59:59 WIB) masih
`active` dan detik terakhir `expires_at` masih `grace_period`, sejalan dengan
aturan Local Server yang memakai `now > expires_at` sebagai batas kedaluwarsa.

### 2.2 Tanggal berlaku

`expires_at` lisensi = `ends_at` langganan acuan + `grace_days` hari, dengan
zona waktu Asia/Jakarta dipertahankan. Contoh: `ends_at` 2026-12-20 23:59:59 WIB
dan `grace_days` 7 menghasilkan `expires_at` 2026-12-27 23:59:59 WIB.

Bila `grace_days` bernilai 0, `expires_at` sama dengan `ends_at` sehingga tidak
ada jendela masa tenggang.

### 2.3 Site dan tenant yang dibatasi

Status site atau tenant `suspended` atau `cancelled` selalu menang atas hasil
hitungan tanggal. Tanggal `expires_at` tetap mengikuti langganan acuan bila ada,
supaya halaman Lisensi menampilkan tanggal yang konsisten.

### 2.4 Site tanpa langganan

Bila site belum memiliki baris `subscriptions` sama sekali, lisensi memakai
perilaku lama: status mengikuti site/tenant (`active` bila tidak dibatasi) dan
`expires_at` = waktu terbit + `config('licensing.ttl_days')` (default 30 hari).

Alasan: site yang baru dibuat atau belum diinput langganannya tidak boleh
langsung diblokir, dan alur penerbitan manual Superadmin tetap kompatibel.
Setelah site memiliki baris langganan, aturan tanggal pada §2.1 dan §2.2
berlaku penuh.

### 2.5 Semua langganan dibatalkan

Bila site memiliki baris langganan tetapi semuanya berstatus `cancelled`,
lisensi berstatus `cancelled` dan `expires_at` diambil dari baris `cancelled`
dengan `ends_at` terbaru ditambah `grace_days` baris itu. Site yang langganannya
dibatalkan tidak boleh tetap mendapat lisensi aktif, tetapi tanggal acuannya
tetap dapat ditelusuri.

### 2.6 Penerbitan ulang oleh `ensure()`

`ensure()` (dipakai endpoint ensure Superadmin serta heartbeat, license, dan
sync gateway) wajib menerbitkan lisensi baru bila hasil hitungan berbeda dari
lisensi tersimpan:

- status hasil hitungan berbeda dari `status` baris lisensi atau
  `payload.status`;
- `expires_at` hasil hitungan berbeda dari `expires_at` baris lisensi atau
  `payload.expires_at`;
- `max_rooms`, `site_code`, atau `site_id` berubah;
- lisensi tersimpan berstatus `revoked`.

Lisensi yang sudah `expired` dengan tanggal yang sama **tidak** diterbitkan
ulang berulang kali. Untuk site tanpa langganan, lisensi lama tetap dipakai
sampai `expires_at` lewat, lalu diterbitkan ulang dengan TTL bergulir baru
(perilaku lama).

Dengan aturan ini, perubahan tanggal akhir atau masa tenggang di halaman
Langganan berlaku pada sinkronisasi/heartbeat berikutnya (scheduler `cloud:sync`
setiap lima menit untuk site yang online), bukan setelah 30 hari.

### 2.7 Penerbitan manual

`POST /api/cloud/sites/{site}/license` tetap menerima `status` dan `expires_at`
eksplisit. Bila `expires_at` diisi, nilai itu menang. Bila tidak diisi, tanggal
langganan acuan dipakai; fallback TTL hanya berlaku bila site tidak memiliki
baris langganan.

## 3. Verifikasi Local Server (tanpa perubahan kode)

`local-server/app/Services/LicenseService::evaluate()` sudah mendukung status
baru, diverifikasi dengan membaca kode (folder `local-server/` tidak diubah):

1. Payload `cancelled` atau `suspended` langsung menghasilkan status tersebut.
2. Payload `expired`, atau `now > payload.expires_at`, menghasilkan `expired`.
3. Offline hari ke `grace_days` (minimal 1) menghasilkan `suspended`.
4. Offline hari ke `min(5, grace_days)` menghasilkan `grace_period`.
5. Selain itu status mengikuti payload: `trial` atau `active`.
6. `can_start` hanya benar untuk `trial`, `active`, dan `grace_period`.

Konsekuensi: lisensi `grace_period` yang diterbitkan Cloud tetap mengizinkan
sesi baru sampai `expires_at`, sedangkan lisensi `expired` memblokir sesi baru.
Tidak ada endpoint, field payload bertanda tangan, atau perubahan kontrak API.

## 4. Perubahan Superadmin

- **Halaman Lisensi:** badge status memakai label `trial` dan `grace_period`;
  kolom berlaku menampilkan tanggal kedaluwarsa dan sumbernya (tanggal akhir
  langganan + masa tenggang, atau TTL bergulir bila belum ada langganan); Alert
  peringatan tampil untuk lisensi `grace_period`, `expired`, atau yang berakhir
  dalam 7 hari.
- **Halaman Langganan:** subtitle dan hint form menjelaskan bahwa tanggal akhir
  dan masa tenggang menentukan masa berlaku lisensi; tabel menampilkan tanggal
  lisensi berlaku sampai.
- Memakai komponen, token, dan pola yang sudah ada di `frontend/packages/ui`.
  Tanpa dependency baru, tanpa em dash, copy Bahasa Indonesia.

## 5. Dampak Data (belum dijalankan)

Perubahan ini tidak mengubah data secara langsung; data berubah saat
`ensure()`/`issue()` berikutnya berjalan setelah kode dideploy.

- `karaoke-harmoni`: langganan berakhir 2026-12-20 23:59:59 WIB, masa tenggang
  7 hari, sehingga lisensi berakhir 2026-12-27 23:59:59 WIB (sebelumnya
  2027-01-19 dari TTL 30 hari).
- `karaoke-bombastis`: langganan berakhir 2027-01-19 23:59:59 WIB, masa tenggang
  7 hari, sehingga lisensi berakhir 2027-01-26 23:59:59 WIB.

Konsekuensi untuk `karaoke-harmoni` perlu keputusan owner: perpanjang tanggal
langganan bila site harus tetap aktif melewati 2026-12-27. Tidak ada perubahan
data produksi yang dijalankan dari item ini.

## 6. Acceptance Criteria

- [ ] Given site dengan langganan berakhir 2026-12-20 23:59:59 WIB dan masa
      tenggang 7 hari, When waktu sekarang sebelum tanggal akhir, Then status
      lisensi `active` dan `expires_at` 2026-12-27 23:59:59 WIB.
- [ ] Given waktu sekarang di antara tanggal akhir dan `expires_at`, Then status
      lisensi `grace_period` dengan tanggal yang sama.
- [ ] Given waktu sekarang setelah `expires_at`, Then status lisensi `expired`.
- [ ] Given site tanpa baris langganan, Then status `active` dan `expires_at`
      memakai TTL `licensing.ttl_days` seperti sebelumnya.
- [ ] Given site hanya memiliki langganan `cancelled`, Then status lisensi
      `cancelled` dan tanggal berlaku dari langganan `cancelled` terbaru.
- [ ] Given site atau tenant `suspended`/`cancelled`, Then status itu menang atas
      hasil hitungan tanggal.
- [ ] Given tanggal akhir atau `grace_days` langganan diubah, When `ensure()`
      dipanggil, Then lisensi baru diterbitkan dengan status dan `expires_at`
      hasil hitungan baru.
- [ ] Given lisensi sudah `expired` dengan tanggal yang sama, When `ensure()`
      dipanggil lagi, Then lisensi yang sama dikembalikan tanpa penerbitan
      berulang.
- [ ] Given endpoint gateway `GET /api/cloud/sites/{site_code}/license`, Then
      payload memuat `status` dan `expires_at` hasil hitungan baru dan signature
      tetap valid.
- [ ] Given perubahan UI, Then halaman Lisensi menampilkan status, tanggal
      berlaku, sumber tanggal, dan peringatan mendekati kedaluwarsa; halaman
      Langganan menjelaskan hubungan tanggal langganan dengan masa berlaku
      lisensi; tanpa em dash dan tanpa dependency baru.
- [ ] Given verifikasi, Then PHPUnit Cloud dan tes, typecheck, lint, serta build
      frontend lulus.
