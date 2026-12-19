# Cara memverifikasi kode = kode yang diaudit

`AUDIT_FINGERPRINT_final.sha256` di folder ini adalah sidik jari **65 file** yang
dinyatakan **PASS FINAL** oleh Code Auditor / Security Auditor
(`CODE_AUDIT_REPORT.md`, `SECURITY_AUDIT_REPORT.md`, 2026-12-14 01:17).

Commit HARUS mencocokkan sidik jari ini. Bila `diff` di bawah tidak kosong,
kode yang akan di-commit BUKAN kode yang diaudit — jangan commit.

## Perintah verifikasi

Jalankan dari folder `electron/`:

```sh
find . -type f \
  -not -path './node_modules/*' \
  -not -path './dist/*' \
  -not -path './release/*' \
  -not -path './test-results/*' \
  -not -path './playwright-report/*' \
  -not -path './coverage/*' \
  -not -name 'AUDIT*' \
  -not -name 'CODE_AUDIT_REPORT.md' \
  -not -name 'SECURITY_AUDIT_REPORT.md' \
  | sort | xargs sha256sum | diff - AUDIT_FINGERPRINT_final.sha256
```

- **Tidak ada output** → cocok, sidik jari berlaku penuh.
- **Ada output** → file kode berbeda dari yang diaudit. **Berhenti, jangan
  commit**, minta audit ulang.

Kedua laporan auditor (`CODE_AUDIT_REPORT.md`, `SECURITY_AUDIT_REPORT.md`) sengaja
**dikeluarkan** dari daftar hash. Auditor memperbarui laporannya setelah PASS, dan
kalau ikut ter-hash, sidik jari akan selalu berbeda dari kode yang diaudit walau
sumbernya identik. Sidik jari mewakili kode, bukan laporan.

### Perubahan berkas laporan BUKAN tanda kode berubah

Keputusan Koordinator (2026-12-14): laporan audit **tetap ter-commit** di repo
sebagai jejak audit. Konsekuensinya harus dibaca dengan benar:

- Commit berikutnya yang **hanya** memperbarui `CODE_AUDIT_REPORT.md`,
  `SECURITY_AUDIT_REPORT.md`, atau `AUDIT_*.md` akan terlihat "laporan berubah"
  di `git status` / `git show --stat`, **padahal kodenya tidak bergerak**.
- Cara memeriksa yang benar: **bandingkan checksum isi sidik jari**, bukan status
  git pada berkas laporan. Yaitu jalankan blok `find ... | sha256sum | diff`
  di atas, lalu bandingkan `sha256sum AUDIT_FINGERPRINT_final.sha256` dengan
  checksum yang disertifikasi auditor.
- Checksum sidik jari yang disertifikasi untuk commit `71ac9c6`:
  `4bcd76c08057b84581f2badd2152e66706a307062128d0f78ea01cd3c6a637c5`
  (65 file, 135 test).

## Catatan

- File `AUDIT*` (termasuk sidik jari ini sendiri) sengaja dikecualikan dari daftar
  hash, supaya file ini tidak membuat sidik jarinya sendiri basi.
- `dist/`, `node_modules/`, `test-results/`, `playwright-report/`, `coverage/`
  dikecualikan dan semuanya ada di `.gitignore` — tidak ikut ter-commit.
- Sidik jari lama (`v2`, `v3`, `v4`, `v5`) dan salinan di `/tmp/opencode/` sudah
  **tidak berlaku**. Hanya berkas ini yang berlaku.

## Keadaan yang diaudit

| Item | Nilai |
|---|---|
| Unit test | 135/135 lulus (15 file) |
| Typecheck | exit 0 (tsconfig + tsconfig.preload) |
| Lint | exit 0 |
| Build | exit 0, `dist/` dibangun dari nol (`rm -rf dist`) |
| Smoke Electron | 4/4 lulus |
| `dist/main/index.js` | `setPairingMode` 5x, `initialPairingMode` 6x |
| `dist/main/window.js` | hardcode `pairingMode: true` = 0 |

## Keputusan yang disengaja (bukan kelalaian)

### `deps.setPairingMode` boleh `null`/`undefined` — pemanggilan opsional `?.` ditunda

`main/pairing.ts` memanggil `deps.setPairingMode?.(next)`, dan `main/index.ts:222`
mengisinya `roomWindow ? (active) => roomWindow?.setPairingMode(active) : undefined`
— jadi saat `roomWindow` belum ada, nilainya memang `undefined`.

Jalur itu **aman**: `createPairingModeHolder()` (`main/pairingMode.ts`) hanya
mencatat mode bila `result.applied === true`. Bila pengunci tidak tersedia, state
tidak ditulis, sehingga panggilan berikutnya (saat jendela sudah ada) tetap
mencoba memasang kunci. Gagal-tertutup secara struktural, bukan lewat kebiasaan.

Dibuktikan dengan mutasi, bukan hanya dibaca: mengembalikan perbaikan menjadi
`applied = result.next;` (tanpa syarat `result.applied`) membuat **2 test GAGAL**
di `main/pairing.sync.test.ts` — lalu dipulihkan dan hijau lagi.

Menghapus `?.` **bukan perubahan satu karakter**: `setPairingMode` harus dijadikan
wajib, dan cabang "jendela belum ada" harus dipindah ke jalur terpisah — itu
mengubah bentuk API internal `syncPairingModeWith`. Auditor menilai pemanggilan
opsional ini **bukan risiko** di produksi (cabang `undefined` tidak tercapai saat
boot). Perubahannya **sengaja ditunda** ke pekerjaan terpisah setelah commit,
karena risikonya lebih besar daripada manfaatnya sebelum commit.

## Yang belum terbukti (jangan diklaim selesai)

- `.deb` dan `.AppImage` — butuh runner Ubuntu (DevOps). Mesin ini Arch/CachyOS,
  tidak punya `fpm`/`dpkg-deb`.
- Autoplay, selector `Accept all`, dan efektivitas adblock di jalur YouTube asli —
  hanya bisa diuji QA di perangkat Room fisik.
