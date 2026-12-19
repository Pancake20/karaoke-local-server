# SECURITY_AUDIT_REPORT — Electron Room Client (FINAL)

- **Scope**: `torpedo/electron/` (main, preload, shared, renderer, filters, smoke)
- **Auditor**: Code Auditor / Security Auditor (read-only)
- **Tanggal**: 2026-12-14, 01:17
- **Keadaan yang diaudit (FINAL)**: kode di disk pukul 01:13; sidik jari resmi **`electron/AUDIT_FINGERPRINT_final.sha256`** (65 file) — `diff` kosong terhadap disk dan sumber tetap identik pukul 01:17. **v2, v3, v4, v5, dan v6 tidak berlaku.**

### PEMBARUAN 11:22 (03:22 UTC) — sidik jari 1 entri diganti, bukan audit ulang

`main/pair.saveFailure.wiring.test.ts` **ditulis ulang 11:17:01 oleh Frontend Developer** untuk menutup
celah mock, bukan karena restart/reload server. `sha256sum -c`
atas `412d489d…` karenanya **66 OK / 1 FAILED** (`b94df520…` → `d92c6ae0…`).

Status tidak saya turunkan ke FAIL, dan tidak saya naikkan jadi PASS penuh. Yang saya ukur:
66 berkas lain **identik byte-per-byte**, kode produksi tetap (`client.ts b740e301…`, `index.ts 5079d21c…`,
`pairingMode.ts 3e1f3c56…`, `device-state.ts 259d7e70…`), `saveDevice` masih menulis dengan
`mode: 0o600` (`client.ts:100`), tidak ada `MUTASI`/`.only`/`.skip`/`.todo`, `vitest` **161/161 (17 berkas)**.

Berkas test baru **lebih kuat** — diuji dengan mutasi balik pada salinan `git archive` (baseline 161/161):

| Mutasi | `b94df520…` | `d92c6ae0…` |
|---|---|---|
| Pola lama: `device` diset sebelum `saveDevice`, error ditelen | **2 MERAH** | **2 MERAH** |
| #7 pesan gagal-simpan dikembalikan ke pesan jaringan | **1 MERAH** | **1 MERAH** |
| #5 hapus hanya `device = null` | hijau | hijau (*baris redundan*) |

Yang relevan untuk SS-2/SS-3: assertion baca-ulang disk yang baru membedakan **"penulisan gagal"** dari
**"penulisan berhasil lalu memori dilupakan"** — pola lama tetap menulis token ke disk sebelum menelan
error, jadi `loadDeviceState()` berbunyi `sah` dan test MERAH; kode benar meninggalkan disk `kosong`.
Ini asersi pada keadaan disk, bukan pada teks log kita, jadi bukan test yang lulus karena mencocokkan
pesan sendiri.

Manifest disegarkan untuk **satu baris**; checksum berkas kini
**`f3624ed8fe2e298b4194c2a3b1ee72f535d208b3f01b9918d30f9a709827957d`**, `sha256sum -c` **67/67 OK**
saat ditulis. PASS tetap **tidak** mencakup konfigurasi build dan **tidak** mencakup commit/rebase.

# STATUS putaran 67 file / **161 test** (10:37) — **PASS** *(digantikan 11:22 di atas)*

Sidik jari **67 entri**, checksum berkas **`412d489d6d872c36a2cfe47fc4323efb076749a45ab8caed042d4f93367991f5`**;
`sha256sum -c` **67/67 OK**; `diff` ad-hoc **KOSONG**; `tsc` 0; `vitest` **161/161 (17 file)**.
Semua checksum sebelumnya **tidak berlaku**.

**SS-1 / S1-a TERTUTUP** (mutasi balik, baseline 161/161):

| Mutasi | Hasil |
|---|---|
| `readDeviceFileRaw()` → `catch { return null }` | **3 MERAH** |
| `loadDeviceState()` → `catch { kind: 'kosong' }` | **3 MERAH** |

**SS-2 TERTUTUP** — `saveDevice` atomik (`client.ts:96-111`): tulis `.tmp` → `rename`, `rm(tmp, force)` + `throw`
bila `rename` gagal.

| Mutasi | Hasil |
|---|---|
| `tmp+rename` → `writeFile` langsung | **2 MERAH** |
| `catch rename` ditelen (`.tmp` yatim, tidak `throw`) | **1 MERAH** |

**SS-3 TERTUTUP** — `IPC.pair` tidak menyentuh `device` sebelum simpan berhasil; pada gagal: `device = null`,
`connection = 'offline'`, pesan menyebut ruang disk, `publishStatus()`, `ok: false` (`index.ts:340-362`).

| Mutasi | Hasil |
|---|---|
| pemulihan `device` dicabut (`device = paired` sebelum simpan + hapus `device = null`) | **1 MERAH** |
| pesan dikembalikan ke `'Tidak dapat menghubungi local server.'` | **1 MERAH** |

> **`412d489d…` berlaku untuk KODE APLIKASI, bukan untuk konfigurasi build.** `tsconfig.json`,
> `package.json`, `package-lock.json` ikut dihitung sidik jari tetapi belum pernah masuk sidik jari yang
> saya tanda tangani. Branch build-fix DevOps akan mengubahnya, jadi sidik jari baru menyusul dan
> **PASS ini bukan angka akhir rilis.** Nilai ulang wajib sesudah rebase.

### Cakupan: yang DIJAGA vs yang TIDAK (jujur, jangan dibaca sebagai lebih)

| Aspek | Dijaga? | Bukti |
|---|---|---|
| Berkas ADA tapi tak terbaca (EACCES) → TERKUNCI | **ya** | mutasi `catch { return null }` → 3 MERAH |
| ENOENT → `kosong` tidak terkunci | **ya** | mutasi `catch { throw }` → 5 MERAH |
| EISDIR / 0 byte / JSON terpotong → `rusak` + TERKUNCI | **ya** (terukur 10:14) | EISDIR MERAH di bawah `catch { return null }`; validasi → 13 MERAH |
| `saveDevice` atomik (`.tmp` + `rename`) | **ya** | mutasi ke `writeFile` langsung → 2 MERAH |
| `rename` gagal tidak ditelan | **ya** | mutasi `catch` ditelan → 1 MERAH |
| `IPC.pair` tidak mengaktifkan `device` saat simpan gagal | **ya** | mutasi cabut pemulihan → 1 MERAH |
| Pesan tidak menyesatkan ke arah jaringan | **ya** | mutasi pesan → 1 MERAH |
| Electron NYATA dibunuh di tengah penulisan | **TIDAK** | hanya diuji di disk sungguhan dalam vitest |
| `.deb` / AppImage dijalankan | **TIDAK** (AppImage jalan di mesin owner, bukan bukti saya) | belum diaudit |
| Perilaku `asar` saat menulis `userData` | **TIDAK** | penalaran, bukan pengukuran |
| Smoke dengan berkas rusak/EACCES | **TIDAK** | 4 skenario smoke tanpa berkas rusak |
| Prosedur pemulihan `docs/DEVOPS_PACKAGING.md` | **TIDAK** | belum pernah dieksekusi |
| Test boot meng-assert argumen `createRoomWindow` | **TIDAK** (meng-assert `loadDeviceState`/`isPaired`) | follow-up, bukan bug |

Ketiga temuan jalur-tulis **tertutup dan dijaga**. Tidak ada celah terbuka yang saya ketahui pada jalur
baca/tulis `device.json` pada keadaan ini.

## STATUS putaran 66 file / **155 test** (10:14) — **PASS**

Sidik jari **66 entri**, checksum berkas **`ba787853a629c3732b8f99cebd46ab47df3f15758e7b093ac70dd8ac54d186c9`**;
`sha256sum -c` **66/66 OK**; `diff` ad-hoc **KOSONG**; `tsc --noEmit` 0; `vitest` **155/155 (16 file)**.
`8f070d63…` dan semua sebelumnya **tidak berlaku** (6× berganti hari ini).

**SS-1 / S1-a TERTUTUP**, diukur pada sidik jari ini (salinan `git archive`, baseline 155/155):

| Mutasi | Hasil |
|---|---|
| `readDeviceFileRaw()` → `catch { return null }` (rusak dianggap "belum dipasangkan") | **3 MERAH** |
| `loadDeviceState()` → `catch { kind: 'kosong' }` | **3 MERAH** |
| `readDeviceFileRaw()` → `catch { throw }` (semua) | **5 MERAH** |
| teks `reason` diubah, perilaku identik | **HIJAU** (tidak lagi alarm palsu) |

`device.json` yang **ada tetapi tidak terbaca** (EACCES/EISDIR/EIO) kini terbukti oleh test menghasilkan
`rusak` + `isPaired = true` — layar pairing **tidak** terbuka. Arah sebaliknya (`ENOENT` = belum
dipasangkan, boleh pairing) tetap terjaga oleh test kontras **di berkas yang sama**. `EISDIR` ikut
terjaga karena menempuh jalur yang identik dengan EACCES.

## SS-2 / SS-3 — jalur TULIS (diukur 10:19 pada `ba787853`, keduanya **BELUM diperbaiki**)

### SS-2 — `saveDevice` tidak atomik (keparahan RENDAH)

`main/backend/client.ts:90-93`: `writeFile` langsung ke `device.json`, **tanpa** `.tmp` + `rename`.
`grep -rn "rename|\.tmp" main/` → **kosong**. Proses yang terbunuh di tengah menulis meninggalkan
berkas terpotong; kios bereaksi benar (terukur: `rusak` + TERKUNCI), tetapi butuh pemulihan manual.
Perbaikan: tulis ke `device.json.tmp`, lalu `rename` (atomik di POSIX).

### SS-3 — `IPC.pair` meninggalkan `device` di memori saat simpan gagal (keparahan **SEDANG**)

`main/index.ts:342` mengisi `device = {...}` **sebelum** `await saveDevice(device)` di `:349`. Catch di
`:358-362` mengembalikan `{ ok: false }` tetapi **tidak** mengembalikan `device` ke `null`. `device !== null`
menggerakkan empat hal:

| Lokasi | Akibat |
|---|---|
| `index.ts:189` | `devicePaired: true` dikirim ke renderer — **melaporkan terpasang padahal token tidak ada di disk** |
| `index.ts:226` | `syncPairingMode()` → `setPairingMode()` — **layar pairing bisa tertutup** padahal token tak tersimpan |
| `index.ts:262` | `refreshStateOnce()` memakai token yang tidak ada di disk |
| `index.ts:283-291` | `startRealtime()` memakai `deviceToken` yang tidak ada di disk |

Ditambah: catch `:359` menimpa pesan menjadi **"Tidak dapat menghubungi local server"** untuk kegagalan
tulis disk — pesan yang **menyesatkan ke arah jaringan**. Sesudah restart, `loadDeviceState()` membaca disk
→ `kosong` → pairing terbuka lagi, tanpa penjelasan. Gejala ini sulit dilacak karena tampak seperti bug
server.

**Solusi:** pulihkan `device` di catch, dan **pisahkan** pesan kegagalan tulis disk dari `ApiError`.
**Bukti yang dibutuhkan (untuk pengawas):** assert `devicePaired === false` di `publishStatus` **sesudah**
kegagalan, bukan sekadar `ok: false` — `ok: false` sudah benar bahkan di kode yang rusak ini.

**SS-2 (keparahan RENDAH, masih terbuka) — `saveDevice` tidak atomik.** `main/backend/client.ts:90-93`
menulis langsung ke `device.json` tanpa `.tmp` + `rename`; proses yang terbunuh meninggalkan berkas
terpotong. Kios bereaksi benar (terukur: `rusak` + terkunci), tetapi butuh pemulihan manual, dan prosedur
`docs/DEVOPS_PACKAGING.md` belum pernah dijalankan auditor.



**SS-2 (BARU, 10:02, keparahan RENDAH) — `saveDevice` tidak atomik.** `main/backend/client.ts:90-93`
menulis `device.json` langsung dengan `writeFile`, tanpa `.tmp` + `rename`. Proses yang terbunuh di
tengah penulisan meninggalkan berkas terpotong. Kios **selamat** (terukur: JSON terpotong, 0 byte, dan
token terpotong semuanya menjadi `rusak` + `isPaired` true), tetapi butuh pemulihan manual, dan
prosedur di `docs/DEVOPS_PACKAGING.md` belum pernah dieksekusi. Perbaikan: tulis ke `device.json.tmp`
lalu `rename` (atomik di POSIX). **Belum terukur:** apakah alur pairing jujur melaporkan gagal-tulis
token (disk penuh/read-only) — `saveDevice` di semua test adalah `vi.fn()`.

Sidik jari **66 entri**, checksum berkas **`8f070d63ee95e8f400493370454895c4d1ef6097be54bec1881d8290a0674c55`**;
`sha256sum -c` **66/66 OK**; `vitest` **155/155 (16 file)**. `3df0ef18…`/152, `257b9d52…`/151 dan
`953cae76…`/148 **tidak berlaku**.

**SS-1 / S1-a TERTUTUP di tiga lapisan** (mutasi balik, baseline 155/155):

| Mutasi | Suite penuh |
|---|---|
| `readDeviceFileRaw()` → `catch { return null }` (bug S1 semula: rusak = belum dipasangkan) | **3 MERAH** |
| `loadDeviceState()` → `catch` jadi `{ kind: 'kosong' }` | **2 MERAH** |

`device.json` yang **ada tetapi tidak terbaca** (EACCES/EIO) kini terbukti oleh test menghasilkan
`rusak` + `isPaired = true` — layar pairing **tidak** terbuka — dan arah sebaliknya (`ENOENT` = belum
dipasangkan, boleh pairing) tetap terjaga. Kedua arah regresi memerahkan suite **dan** test boot.

**Belum ditelusuri sampai ujung:** test boot `EACCES` meng-assert pada `loadDeviceState()`/`isPaired()`,
bukan pada argumen `createRoomWindow()` untuk kasus itu. Rantai `index.ts` untuk `rusak` dijaga test
terpisah, jadi tidak ada jalur yang tak terjaga — hanya tidak ada satu test yang menelusurinya utuh.

Sidik jari **66 entri**, checksum berkas **`3df0ef18283071a989b759a993f6f381ade7c55cde77d41b8ba5b5fb3b160f79`**;
`sha256sum -c` **66/66 OK**; `vitest` **152/152 (16 file)**. `257b9d52…`/151 dan `953cae76…`/148 **tidak berlaku**.

**SS-1 / S1-a TERTUTUP di dua lapisan** (mutasi balik di salinan terpisah, baseline 152/152):

| Mutasi | Suite penuh | Test boot saja |
|---|---|---|
| `readDeviceFileRaw()` → `catch { return null }` | **3 MERAH** | **1 MERAH** |
| `loadDeviceState()` → `catch` jadi `{ kind: 'kosong' }` | **2 MERAH** | **1 MERAH** |

Artinya `device.json` yang **ada tetapi tidak terbaca** (EACCES/EIO) kini terbukti oleh test menghasilkan
`rusak` + `isPaired = true` — layar pairing **tidak** terbuka — dan arah sebaliknya (`ENOENT` = belum
dipasangkan, boleh pairing) tetap terjaga. Kedua arah regresi memerahkan suite.

**Yang belum ditelusuri sampai ujung:** test boot `EACCES` meng-assert pada hasil `loadDeviceState()`,
bukan pada `created.calls[0].initialPairingMode` untuk kasus itu. Rantai `index.ts` untuk `rusak` dijaga
test terpisah, jadi tidak ada jalur yang tak terjaga — hanya tidak ada **satu** test yang menelusuri
`EACCES` → argumen `createRoomWindow()`. Dicatat sebagai pekerjaan lanjutan, bukan penghalang.

Sidik jari **66 entri**, checksum berkas `257b9d5249075a688f15d633c859ebde39e31c5c453f14b014fe9d8d5077f764`;
`sha256sum -c` **66/66 OK**; `diff` ad-hoc **kosong**; `vitest` **151/151 (16 file)**.
`953cae76…`/148 test adalah keadaan **sebelum** test `EACCES` ditambahkan — tidak berlaku.

**SS-1 / S1-a TERTUTUP**, diukur dengan mutasi balik di salinan terpisah:

| Mutasi | Test MERAH |
|---|---|
| `readDeviceFileRaw()` → `catch { return null }` (bug S1 semula: rusak = belum dipasangkan) | **2** |
| `loadDeviceState()` → `catch` menjadi `{ kind: 'kosong' }` | **1** |
| `readDeviceFileRaw()` → `ENOENT` ikut dilempar | **4** |
| `isPaired()` hanya `sah` | **11** |

**Arti keamanannya:** `device.json` yang ada tetapi tidak terbaca (`EACCES`/I/O) kini **terbukti** —
oleh test, bukan hanya oleh pembacaan kode — menghasilkan `rusak` + `isPaired = true`, sehingga layar
pairing **tidak** terbuka. Arah sebaliknya (`ENOENT` = kios belum dipasangkan, boleh pairing) juga
terjaga oleh test kontras. Kedua arah regresi memerahkan suite.

Sidik jari **`953cae76…38d0ee`, 66 file**; `sha256sum -c` **66/66 OK**; typecheck 0, lint 0, **148/148 (16 file)**.
N1 **tertutup** (`index.ts:39-41` → `wantsPairingMode`; ekspor mati dihapus; mutasi `return true` → **2 MERAH**).

**SS-1 / S1-a MASIH TERBUKA — cakupan penjaga asimetris (diukur 09:33–09:37):**

| Mutasi `readDeviceFileRaw()` | Hasil |
|---|---|
| `ENOENT` dilempar (berkas tidak ada = rusak) | **MERAH 3** — arah aman **terjaga** |
| error lain dilempar, `ENOENT` → `null` | **MERAH 3** — arah aman **terjaga** |
| `catch { return null }` (**bug S1 semula**: rusak = belum dipasangkan) | **HIJAU 148/148** — arah berbahaya **TIDAK terjaga** |
| `readFile().catch(…)` — refaktor, perilaku identik | **HIJAU** (baik: test tidak mengunci bentuk penulisan) |

**Dampak keamanan:** bila `readDeviceFileRaw()` kembali menyamakan "tidak ada" dengan "tidak terbaca",
`device.json` yang rusak/EACCES akan diklasifikasi `kosong` → `isPaired=false` → **layar pairing terbuka
di kios yang seharusnya terkunci**. Hari ini kode benar (saya buktikan: `EACCES` → `rusak`, `isPaired` true),
tetapi **tidak ada satu test pun** yang memerah bila perbaikan itu dicabut.

**Solusi (12 baris):** satu test dengan `readFile` yang melempar `EACCES` → `kind === 'rusak'` dan
`isPaired === true`. Sudah saya buktikan: lulus pada kode sekarang, **gagal** pada M1. Rincian: `CODE_AUDIT_REPORT.md`.

Sidik jari **`953cae76…38d0ee`, 66 file**; `sha256sum -c` **66/66 OK**, diff kosong; typecheck 0, lint 0,
**148/148 (16 file)**. N1 **tertutup** (`index.ts:39-40` memanggil `wantsPairingMode`, ekspor mati di
`pairingMode.ts` dihapus).

**SS-1 (S1-a) MASIH TERBUKA pada keadaan ini, dan itu hasil pengukuran, bukan dugaan:**
`readDeviceFileRaw()` dikembalikan ke `catch { return null }` (bug S1 semula) → **148/148 HIJAU**.
Arah sebaliknya (`ENOENT` dianggap rusak) → MERAH 4 test. Jadi penjaga baru menutup satu arah saja;
**gagal-terbuka pada berkas rusak masih tidak terjaga test**, karena kedua test meniru
`fs/promises.readFile` sehingga cabang `catch` non-ENOENT tidak pernah dieksekusi.
Rincian + solusi: `CODE_AUDIT_REPORT.md` S1-a.

## STATUS: **PASS** — berlaku untuk keadaan **65 file (135 test)**, checksum `4bcd76c0…6a637c5`

Konfirmasi atas permintaan Koordinator (2026-12-14 07:57), diverifikasi sendiri:

- **PASS berlaku penuh** untuk `electron/AUDIT_FINGERPRINT_final.sha256` (65 file, checksum `4bcd76c0…6a637c5`, dibuat 08:26:50); perintah di `AUDIT_VERIFY.md` dijalankan apa adanya → **exit 0, `diff` kosong**, dan tetap kosong setelah 45 detik. Semua checksum sebelumnya (`2d46e281…`, `de8d4137…`, `1a014b6c…`) **tidak berlaku lagi**. Gate pada keadaan ini: typecheck 0, lint 0, **135/135** (15 file), build 0, **smoke 4/4**.

> **Batas PASS ini.** PASS menyatakan: delapan area audit keamanan lulus, temuan yang saya laporkan tertutup, dan kode identik dengan yang saya uji. PASS **tidak** menyatakan kiosk gagal-tertutup di semua jalur. Satu jalur **gagal-terbuka** teridentifikasi 08:16 dan **berbeda dari keputusan Koordinator**: `device.json` rusak → `loadDevice()` `null` → layar pairing terbuka (S1 di bawah). Keputusan Koordinator adalah **korup = TERKUNCI**; keadaan ini kebalikannya, sehingga PASS ini tidak boleh dipakai sebagai bukti bahwa keputusan itu sudah diterapkan.
- **Selisih dari laporan FINAL sebelumnya hanya dua, keduanya tanpa perubahan perilaku keamanan:**
  1. **Dua test ditambahkan**, tanpa perubahan kode produksi:
     - `changeVideo dengan video ID tidak sah tidak merusak antrean` (`main/bridge/bridge.test.ts:105`) menutup **Sisa-1**. Mutasi: hapus `.catch()` di `enqueue()` → test **GAGAL**.
     - `runClearDeviceHandler menerapkan efek clearDevice tanpa bergantung pada handler` (`main/clearDevice.wiring.test.ts:234`) menutup celah yang saya catat sebelumnya — wiring test lama lolos walau `deps.publishStatus()` dihapus. Mutasi: hapus `deps.publishStatus()` → test baru **GAGAL**.
  2. **Dua laporan auditor dikeluarkan dari hash.** Saat itu jumlahnya turun 65 → 63; sesudah `device-state.ts` + boot test ditambahkan, keadaan yang disertifikasi sekarang **65 file** (65 berkas kode, laporan di luar). Ini **memperkuat**, bukan melemahkan: sidik jari kode jadi tidak tercemar perubahan dokumen, sehingga `diff` kosong benar-benar berarti "kode sama". Seluruh berkas kode, test, dan konfigurasi tetap tercakup.

**Source produksi identik dengan yang saya audit:** ya, untuk semua berkas yang relevan dengan temuan keamanan — `main/bridge/bridge.ts`, `scripts.ts`, `normalize.ts`, `whitelist.ts` **tidak berubah satu byte**. Dua berkas produksi berubah setelah sertifikasi 01:13 dan sebelum snapshot 65/63 (`main/pairingMode.ts` baru, `main/pairing.ts` holder dipindah keluar); keduanya sudah saya periksa dan tercakup dalam keadaan ini.

### S1 (BARU, dinilai 08:16) — `loadDevice()` menyatukan "berkas tidak ada" dan "berkas rusak", dan hasilnya **gagal-terbuka**

**Lokasi**: `main/backend/client.ts:51-58` — `try { parseDeviceRecord(JSON.parse(raw)) } catch { return null }`. Satu `catch` untuk semua sebab; `parseDeviceRecord` (`:79`) juga mengembalikan `null` untuk isi yang tidak sah.

**Bukti perilaku** (saya jalankan, bukan menalar): `parseDeviceRecord('bukan objek')`, `parseDeviceRecord({})`, `parseDeviceRecord({deviceToken:'pendek', roomId:'x'})` semuanya `null`; `loadDevice()` juga `null` untuk sebab mana pun. Karena boot menghitung `initialPairingModeFor(mock, deviceRecord !== null)` (`main/index.ts:463`), maka `device.json` **rusak** → `null` → `initialPairingMode = true` → **input renderer dibuka, layar pairing tampil**.

**Risiko**: fail-open. Kiosk yang seharusnya terkunci menampilkan layar pairing tanpa intervensi operator, dan tidak ada sinyal apa pun yang membedakannya dari instalasi baru. `deviceToken` di berkas rusak juga hilang tanpa jejak, sehingga admin tidak tahu harus memasangkan ulang.

**Dampak nyata**: sedang, bukan kritis. Layar pairing tidak memberi akses ke menu atau kontrol apa pun; yang terbuka hanyalah UI pairing, dan halaman YouTube tetap tidak dapat dikendalikan. Penyerang yang bisa menulis ke `userData/device.json` sudah punya akses tingkat user, sehingga ia tidak butuh jalur ini. Jadi ini **masalah keandalan dan keteramatan**, bukan eskalasi hak.

**Apakah `catch { return null }` layak disebut aman?** Tidak — bukan karena ia membuka sesuatu yang berbahaya, melainkan karena ia **menyembunyikan** perbedaan yang penting bagi operator, dan perilakunya **gagal-terbuka** pada komponen yang justru dirancang untuk gagal-tertutup. Untuk kiosk, "tidak bisa membaca profil" secara default seharusnya berarti "terkunci", bukan "minta dipasangkan".

**Solusi**: `loadDevice()` perlu mengembalikan sebab (mis. `{ record } | { absent } | { corrupt, error }`). Lalu boot: `absent` → buka pairing; `corrupt` → **terkunci** + log satu baris yang menyebut path berkas dan sebabnya, sesuai keputusan Koordinator (opsi 2). Sertakan satu test yang menulis `device.json` rusak ke direktori sementara dan memastikan mode terkunci — saat ini `client.test.ts:33` hanya menguji `parseDeviceRecord`, tidak pernah menguji `loadDevice` dengan berkas rusak, sehingga seluruh jalur ini tidak terjaga satu test pun.

**Status: ✅ DIPERBAIKI, tetapi ⚠️ TIDAK DIJAGA TEST (koreksi 08:45).** Mutasi mengembalikan `readDeviceFileRaw()` ke `catch { return null }` membuat **135/135 tetap hijau** — `boot.lockdown.wiring.test.ts:71` mem-`vi.mock` `loadDeviceState`, sehingga cabang `ENOENT` asli tak pernah dieksekusi. Perbaikan ini benar hari ini tetapi bisa dicabut tanpa test memerah: kelas yang sama dengan N1. Perlu satu test `client.test.ts` atas berkas sungguhan + bukti mutasinya. Rincian: `CODE_AUDIT_REPORT.md` S1-a. **Status detail (08:23):** `main/device-state.ts` memisahkan tiga keadaan; `isPaired()` menganggap `rusak` sebagai terpasang (terkunci); `damagedDeviceLogLine()` mencatat path + sebab. **Mutasi**: `isPaired` dikembalikan ke `kind === 'sah'` (bug lama) → **2 test GAGAL**, termasuk test boot nyata. Perlindungan terhadap skenario "satu byte rusak melepas kunci kiosk" sekarang ada dan dijaga test.

### Putaran S1 (08:24–08:26) — hasil verifikasi

Keadaan tanpa sidik jari baru: typecheck 0, lint 0, **135/135** (15 file), build 0, **smoke 4/4**. Test boot nyata meng-assert `initialPairingMode === false` untuk `device.json` rusak **dan** log memuat sebabnya. **Mutasi** `isPaired` → `kind === 'sah'` menggagalkan 2 test. Cakupan yang perlu disebut jujur: smoke tidak memuat skenario berkas rusak, jadi bukti kasus itu berasal dari test wiring yang menjalankan `boot()` dengan `electron` di-mock, bukan dari Electron nyata.

### Alasan `deps.setPairingMode?.()` bukan risiko di produksi (diminta Koordinator)

Bukan risiko karena cabang `undefined` tidak dapat tercapai: `roomWindow` di-assign sebelum `createBridge()` (satu-satunya pemasang `onState → publishStatus()`) dan `installAdblocker()` tidak di-`await`, jadi tidak ada callback yang menyela. Yang memang cacat adalah **pemanggilnya** — ia mencatat nilai yang belum diterapkan sehingga kunci bisa tidak pernah terpasang — dan itu sudah diperbaiki lewat `createPairingModeHolder()` yang hanya menulis bila `result.applied`.

### N1 (BARU) — aturan mode pairing ganda, salinan di `pairingMode.ts` tidak dijaga
`main/pairingMode.ts:53` mengekspor `initialPairingModeFor` yang **tidak dipakai**; `main/index.ts:34` punya salinan sendiri yang memanggil `wantsPairingMode`. Mengubah fungsi yang diekspor itu menjadi `return true;` (input renderer selalu terbuka) membuat **130/130 test tetap hijau**. **Dampak saat ini: tidak ada** (jalur nyata diuji di `main/pairing.test.ts:9-15` + `smoke/locked.spec.ts`). Ini ranjau, bukan bug aktif. Solusi: hapus ekspor itu atau jadikan satu-satunya sumber di `main/index.ts:34`. Tidak menghalangi commit. **Status per 08:31: ekspor itu kini DIJAGA** — `main/boot.lockdown.wiring.test.ts:94` mengimpornya dari `pairingMode.ts`; mutasi `return true` memerahkan 2 test (dulu 0), dan mutasi salinan di `main/index.ts:37` juga memerahkan 2 test. **Ranjaunya terdefuse.** Sisa: duplikasi dua implementasi aturan yang sama + komentar `pairingMode.ts:9-10` masih menyesatkan — utang, bukan risiko.

### Rincian temuan

Tidak ada kerentanan yang memberi akses Node/Electron ke pihak luar. Delapan area wajib lulus, termasuk yang sebelumnya gagal: penguncian input kiosk kini aktif **sejak jendela lahir** dan sudah dibuktikan pada runtime nyata. Satu catatan sisa (test untuk jalur `watchUrl` yang melempar) tidak bersifat blocker.

---

## 1. Peringatan integritas acuan

**(a) v2 yang Anda kirim TIDAK memuat perbaikan M1.** `main/window.ts` v2 ber-hash `e103eb07…` dan `main/index.ts` v2 `91da78c7…` — **identik dengan beku #1 (00:02)**. `diff` antara kedua berkas sidik jari Anda hanya berisi `bridge.ts` dan `BACKEND_CONTRACT.md`. Di v2, `setPairingMode` masih **0 pemanggil**, jadi commit tepat v2 berarti kiosk berjalan dengan input renderer terbuka permanen.

**(b) Worker tidak berhenti selama audit.** `main/pairing.ts` muncul 00:25:04; `main/window.ts` berubah 00:29 dan 00:32:49; `main/index.ts` 00:32:50; `main/pairing.sync.test.ts` 00:32:23.

Karena itu verdict ini adalah **PASS untuk keadaan 00:33**, bukan untuk v2. Perubahan setelah v2 adalah yang justru menutup semua temuan.

---

## 2. Ringkasan 8 area wajib (keadaan 00:33)

| # | Area | Hasil | Bukti |
|---|---|---|---|
| 1 | `webPreferences` | ✅ PASS | `main/window.ts:121-132` & `:155-161`: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `allowRunningInsecureContent: false`, `webviewTag: false`, `nodeIntegrationInWorker/InSubFrames: false` |
| 2 | Preload & whitelist kanal | ✅ PASS | tanpa `ipcRenderer`/`require` mentah; `channels.test.ts:53-63` membandingkan literal preload **persis** (isi & urutan) dua arah dengan `shared/ipc.ts` |
| 3 | Validasi payload IPC | ✅ PASS | `validate.ts`: tipe, batas panjang, rentang, `code` `/^\d{4,8}$/`; `video.ts:2` `^[A-Za-z0-9_-]{11}$` |
| 4 | Injeksi `executeJavaScript` | ✅ PASS | `scripts.ts:24` `JSON.stringify` (hash `scripts.ts` tak berubah lintas versi); `watchUrl()` setelah `isValidVideoId` di `bridge.ts:218` & `index.ts:110,129`; test injeksi menguji fungsi sebenarnya |
| 5 | Whitelist navigasi | ✅ PASS | `whitelist.ts:25-29` + `isAllowedNavigation` hanya `https:`; menolak `youtube.com.evil.tld`, `evil-youtube.com`, `youtube.co`; trailing dot di-strip |
| 6 | Kiosk lockdown | ✅ PASS | `window.ts:205` `pairingMode = options.initialPairingMode`; `index.ts:432` `loadDevice()` **sebelum** `createRoomWindow()`; `Menu.setApplicationMenu(null)`; dua lapis `before-input-event`; `context-menu`, `setWindowOpenHandler`, `will-navigate`, `will-redirect`, tolak `close`; dibuktikan `smoke/locked.spec.ts` |
| 7 | Adblocker | ✅ PASS | `adblocker.ts`: hanya `readFile` dari `app.getAppPath()/filters`; tidak memanggil `Engine.fromLists`/`fromPrebuilt*`; tanpa fetch saat start |
| 8 | Device token | ✅ PASS | `client.ts:62` `mode: 0o600`; `parseDeviceRecord` memvalidasi isi disk; `RoomStatus` tanpa token; tidak ada log token |

---

## 3. Temuan (semua tertutup)

### SF-1 — Kunci input renderer ✅ TERTUTUP

Dahulu: `main/window.ts` hardcode `pairingMode: true`, `setPairingMode` tanpa pemanggil. Sekarang:

```ts
// main/window.ts:205
const state = { pairingMode: options.initialPairingMode };

// main/index.ts:432-444 — device dibaca SEBELUM jendela lahir
const deviceRecord = await loadDevice();
const initialPairingMode = wantsPairingMode({
  mock: config.mock,
  devicePaired: deviceRecord !== null,
});
pairingMode = initialPairingMode;
roomWindow = createRoomWindow({ ..., initialPairingMode });
```

Ini menutup **dua** cacat sekaligus: (1) kunci tidak pernah aktif, dan (2) celah startup yang sempat saya laporkan — `installAdblocker()` dan `refreshStateOnce()` (jaringan) sekarang berjalan **setelah** kunci terpasang, dan `refreshStateOnce` dipanggil dengan `void ... .catch(...)` sehingga jaringan lambat tidak menahan apa pun.

Bukti perilaku, bukan hanya kode: `smoke/locked.spec.ts` (profil terpasang, tanpa `--mock`) mengirim `keyDown` lalu memastikan **semua** `before-input-event` renderer `defaultPrevented === true`. Lulus.

### Perubahan `bridge.ts` ✅ AMAN (tidak melemahkan)

Perubahan v2 mengganti URL manual menjadi `watchUrl()` yang **melempar** bila ID tidak sah — ini memperkuat, bukan melemahkan. `JSON.stringify` di `scripts.ts` tidak berubah, `normalize.ts` (diff-snapshot + echo-guard) ber-hash identik di semua versi, dan `enqueue()` menangkap throw lewat `.catch()`.

---

## 4. Sisa (tidak menghalangi commit)

### Sisa-1 — Jalur `watchUrl` yang melempar belum diuji
`bridge.ts:218` memanggil `watchUrl()` di luar `run()`. Aman karena `.catch()` di `enqueue()` (`:195-205`) + `.finally(onState)`, sehingga tidak ada unhandled rejection dan antrean tidak rusak — tetapi belum ada test yang mengunci jaminan ini. Disarankan satu test: `changeVideo('bukan-id')` tidak merusak antrean. **Dampak: rendah.**

### Sisa-4 — `pairingMode` bisa tercatat tanpa `applied` (ditemukan penulis kode; saya konfirmasi dan uji) — ✅ tertutup
Pemanggil lama menulis `pairingMode = result.next` walau `applied === false`, sehingga pencatatan jadi "sudah terkunci" padahal `setPairingMode` belum dipanggil; panggilan berikutnya melihat `current === next` dan kunci tidak pernah terpasang. Laten (tidak terpicu karena `roomWindow` tidak pernah null), tetapi strukturnya rapuh.

Perbaikan: `createPairingModeHolder()` (`main/pairing.ts`) menyimpan nilai teraplikasi di closure tanpa setter publik; hanya `sync()` yang menulis bila `result.applied`, plus `markApplied()` untuk penyemaian saat boot (`main/index.ts:455`). Gagal-tertutup secara struktural.

Dibuktikan mutasi: `if (result.applied) applied = result.next;` → `applied = result.next;` membuat 2 test gagal. Pulih → 130/130 lulus.

### Sisa-2 — ✅ tertutup
`syncPairingModeWith()` **benar** diuji dan **dipakai** produksi (`main/index.ts:213` → `syncPairingMode()` → `publishStatus()`), jadi spy `toHaveBeenCalledWith(false/true)` mencerminkan produksi.

`clearDeviceAndSyncPairing()` kini juga **dipakai** produksi lewat `runClearDeviceHandler()` (`main/index.ts:376` → `main/pairing.ts:143`), tanpa salinan logika. Mutation test saya: melepas sambungan itu membuat **3/3 test `clearDevice.wiring.test.ts` gagal**. Menghapus `deps.publishStatus()` di dalamnya membuat `pairing.sync.test.ts` gagal sementara wiring test tetap hijau — sah, karena handler memanggil `publishStatus()` lagi setelah sukses; tidak ada status yang hilang.

### Sisa-3 — `dist/` harus di-build ulang ✅ sudah dipenuhi
`dist/main/index.js` bertanggal 00:45:24 (setelah source 00:36), memuat `setPairingMode` 2×, `initialPairingMode` 4×, dan 0 hardcode. `dist/` ada di `.gitignore` (`:2`). **Dampak: tidak ada.**

### Risiko packaging filter adblock ✅ tertutup
`package.json` → `build.files` memuat `"filters/*.txt"` eksplisit, dan `filtersDir()` memakai `app.getAppPath()` → resolves ke `asar/filters`. `smoke/app.spec.ts:120-121` memverifikasi kedua filter benar-benar dimuat.

---

## 5. Yang dikonfirmasi aman

- Tidak ada `nodeIntegration`, `enableRemoteModule`, `webviewTag` di jalur mana pun.
- Tidak ada `shell.openExternal`/`shell.openPath` yang dapat dipicu renderer.
- Render dari `file://` sendiri; dev server hanya saat `config.dev`.
- Tidak ada `Engine.fromLists`/`fromPrebuilt*`/`fetch` di jalur adblocker.
- Token device tidak dikirim ke renderer, tidak masuk `RoomStatus`, tidak dilog.
- Semua `ipcMain.handle` memeriksa `isFromRoom(event.sender.id)`.
- `executeJavaScript` tidak diekspos ke renderer.
- `IPC.simulate` di-gate `config.mock`; jalur Reverb memfilter `video_id` lewat regex sebelum dipakai.
- Escalasi lewat event Reverb **tidak** ditemukan: `room.playback` masih dorman, dan `room.state` hanya menghasilkan aksi dari enum + ID tervalidasi.
- Echo-guard/diff-snapshot tidak berubah di seluruh revisi (`normalize.ts` hash `0a6f7e23…`).

---

## 6. Bukti eksekusi (saya jalankan sendiri)

```
npm run typecheck          → exit 0 (tsconfig + tsconfig.preload)
npx vitest run             → 130/130 lulus (14 file)
npx playwright test        → 4/4 lulus
  ✓ app.spec.ts        kiosk + BrowserView + adblocker
  ✓ lockdown.spec.ts   navigasi keluar & window baru ditolak
  ✓ locked.spec.ts     profil terpasang: input renderer benar-benar ditelan
  ✓ pairing.spec.ts    mode produksi tanpa backend: pairing tampil
```

---

## 7. Kesimpulan

**Verdict: PASS.**

Semua temuan v1/v2 (M1/SF-1, S1–S4, N1) tertutup dan terverifikasi. Perubahan `main/bridge/bridge.ts` yang Anda minta diperiksa **tidak melemahkan** validasi, escape sebelum `executeJavaScript`, maupun echo-guard — justru menutup jalur URL manual. Tiga sisa bersifat penguatan test dan prosedur build, bukan risiko keamanan.

**Syarat sebelum commit**: pastikan worker sudah benar-benar berhenti, lalu verifikasi terhadap **`electron/AUDIT_FINGERPRINT_final.sha256`** (65 file) memakai perintah di `electron/AUDIT_VERIFY.md`. Jika ada beda, PASS ini tidak berlaku untuk byte tersebut. Sidik jari lama di `/tmp/opencode/` tidak berlaku.

**Tidak diperiksa**: build/packaging `electron-builder`, autoplay di perangkat fisik, dan efektivitas adblock terhadap iklan sisipan server YouTube.
