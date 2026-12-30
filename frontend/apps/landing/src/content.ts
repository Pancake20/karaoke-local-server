export interface NavLink {
  href: string;
  label: string;
}

export const NAV_LINKS: NavLink[] = [
  { href: '#masalah', label: 'Masalah dan solusi' },
  { href: '#fitur', label: 'Fitur' },
  { href: '#alur', label: 'Alur kerja' },
  { href: '/demo/', label: 'Demo' },
  { href: '#venue', label: 'Venue' },
  { href: '#paket', label: 'Paket' },
  { href: '#faq', label: 'FAQ' },
  { href: '#kontak', label: 'Kontak' },
];

export interface Feature {
  id: string;
  index: string;
  place: string;
  title: string;
  body: string;
  points: string[];
  tone: 'light' | 'dark';
}

export const FEATURES: Feature[] = [
  {
    id: 'central-cloud',
    index: '01',
    place: 'Di cloud',
    title: 'Central Cloud untuk banyak tenant',
    body: 'Superadmin mengelola tenant, site, paket langganan flat per site dengan batas ruangan, invoice manual, penerbitan lisensi, monitoring, dan audit log dari webapp browser.',
    points: [
      'Satu tenant sama dengan satu site pada MVP.',
      'Lisensi Ed25519 diterbitkan dari Central Cloud.',
      'Telemetry dan audit log ringkas dari tiap site.',
    ],
    tone: 'light',
  },
  {
    id: 'local-server',
    index: '02',
    place: 'Di lokasi',
    title: 'Local Server yang tetap bekerja saat internet putus',
    body: 'API lokal, database operasional, dan WebSocket Laravel Reverb menangani ruangan, sesi, antrean YouTube, transaksi, struk, branding, dan validasi lisensi tanpa menunggu cloud.',
    points: [
      'Local-first untuk operasional harian.',
      'Realtime untuk kasir, tablet, dan Room Client.',
      'Sinkronisasi ringkas ke cloud saat terhubung.',
    ],
    tone: 'dark',
  },
  {
    id: 'kasir',
    index: '03',
    place: 'Webapp kasir',
    title: 'Kasir dengan pembayaran di muka per jam',
    body: 'Buka sesi untuk blok 60 menit, perpanjang blok berikutnya, lalu akhiri sesi. Nominal dihitung server dari tarif per jam. Setiap pembukaan dan perpanjangan menghasilkan transaksi serta struk sendiri.',
    points: [
      'Cash, QRIS statis, transfer, atau EDC.',
      'Keluar lebih awal tanpa refund.',
      'Auto-end tanpa tagihan tambahan.',
      'Cetak struk dari browser.',
    ],
    tone: 'light',
  },
  {
    id: 'tablet',
    index: '04',
    place: 'Webapp tablet',
    title: 'Tablet pelanggan tanpa instalasi aplikasi',
    body: 'Pelanggan mencari lagu lewat judul, nama penyanyi, atau kata kunci di pencarian YouTube dari tablet, menambah dan menghapus antrean, lalu mengatur playback dan volume sesuai izin kasir.',
    points: [
      'Webapp browser di tablet Android.',
      'Cari judul, penyanyi, atau kata kunci lewat YouTube.',
      'Antrean dan playback realtime.',
      'Sisa waktu sesi terlihat.',
    ],
    tone: 'light',
  },
  {
    id: 'room-client',
    index: '05',
    place: 'Room Client',
    title: 'Room Client Electron dalam mode kiosk',
    body: 'Mini PC menjalankan satu berkas AppImage, membuka pemutaran video YouTube layar penuh, menampilkan timer dan peringatan sebelum sesi berakhir, serta memulihkan sesi setelah restart.',
    points: [
      'Adblocker dan kiosk lockdown.',
      'Satu berkas AppImage per room.',
      'Auto-recovery lewat device.json.',
    ],
    tone: 'light',
  },
  {
    id: 'branding',
    index: '06',
    place: 'Branding site',
    title: 'Branding site mengikuti venue',
    body: 'Logo site diunggah sebagai PNG, JPEG, atau WebP maksimal 1 MB dari menu Branding. Logo tampil di portal login kasir dan halaman pairing tablet; bila kosong, wordmark default yang dipakai.',
    points: [
      'Disimpan di server lokal.',
      'Preview dan tombol hapus.',
      'Tanpa kolom URL logo.',
    ],
    tone: 'light',
  },
  {
    id: 'lisensi',
    index: '07',
    place: 'Lisensi',
    title: 'Lisensi dan masa tenggang offline',
    body: 'Lisensi kriptografis diverifikasi setiap kali sesi baru dibuka. Saat offline, operasional normal sampai hari ke-4, peringatan muncul hari ke-5, dan sesi baru diblokir pada hari ke-7.',
    points: [
      'Heartbeat dan verifikasi Ed25519.',
      'Sesi berjalan selesai dengan aman.',
      'Halaman status lisensi tetap dapat dibuka.',
    ],
    tone: 'light',
  },
];

export interface WorkflowStep {
  title: string;
  body: string;
}

export const WORKFLOW: WorkflowStep[] = [
  {
    title: 'Siapkan tenant dan site',
    body: 'Superadmin membuat tenant, site, paket langganan, dan invoice. Lisensi kriptografis dikelola dari Central Cloud.',
  },
  {
    title: 'Pasang server dan perangkat',
    body: 'Teknisi menjalankan Local Server lewat Docker Compose, menyalin satu AppImage ke tiap Mini PC, lalu melakukan pairing Room Client dan tablet dari menu Perangkat.',
  },
  {
    title: 'Buka sesi dan terima pembayaran',
    body: 'Kasir memilih ruangan, durasi kelipatan 60 menit, dan metode bayar. Struk dicetak untuk setiap pembayaran. Perpanjangan membuat transaksi baru.',
  },
  {
    title: 'Pelanggan memilih lagu',
    body: 'Tablet mencari judul, penyanyi, atau kata kunci YouTube dari ruangan. Antrean dan playback tersinkron ke Room Client lewat WebSocket.',
  },
  {
    title: 'Pantau dan sinkronkan',
    body: 'Ringkasan sesi, transaksi, telemetry, dan audit log dikirim ke Central Cloud saat koneksi tersedia.',
  },
];

export interface Venue {
  name: string;
  body: string;
}

export const VENUES: Venue[] = [
  {
    name: 'Ruang karaoke keluarga',
    body: 'Beberapa ruangan privat dengan satu kasir dan satu tablet per ruang.',
  },
  {
    name: 'Kafe dan lounge',
    body: 'Sesi per jam yang mudah ditambah saat pelanggan memperpanjang waktu duduk.',
  },
  {
    name: 'Ruang privat',
    body: 'Kontrol playback dan antrean di tangan pelanggan, kunci tablet di tangan kasir.',
  },
  {
    name: 'Tempat karaoke',
    body: 'Banyak room, perangkat, dan transaksi yang dipantau dari satu dashboard site.',
  },
];

export interface FaqItem {
  question: string;
  answer: string;
}

export const FAQ_ITEMS: FaqItem[] = [
  {
    question: 'Apakah Void tetap berjalan saat internet putus?',
    answer:
      'Operasional lokal tetap berjalan. Local Server, kasir, dan tablet memakai jaringan lokal. Pemutaran video YouTube di Room Client tetap membutuhkan internet aktif. Saat offline, operasional normal sampai hari ke-4, peringatan muncul hari ke-5, dan sesi baru diblokir pada hari ke-7.',
  },
  {
    question: 'Metode pembayaran apa yang dicatat kasir?',
    answer:
      'Cash, QRIS statis, transfer, dan EDC. Pembayaran dicatat manual dan struk dicetak dari browser.',
  },
  {
    question: 'Apakah pelanggan perlu memasang aplikasi di tablet?',
    answer:
      'Tidak. Tablet memakai webapp browser. Room Client adalah aplikasi Electron yang berjalan di Mini PC ruangan.',
  },
  {
    question: 'Bagaimana Room Client dipasang di ruangan?',
    answer:
      'Salin satu berkas karaoke-room-<versi>.AppImage ke Mini PC, jalankan, lalu masukkan kode pairing dari dashboard kasir. Tidak perlu npm atau Electron terpasang di mesin ruang.',
  },
  {
    question: 'Apakah satu tenant bisa punya banyak site?',
    answer:
      'Pada MVP, satu tenant sama dengan satu site. Paket langganan dihitung flat per site dengan batas maksimal ruangan.',
  },
  {
    question: 'Apakah ada pendaftaran mandiri atau daftar harga di halaman ini?',
    answer:
      'Belum ada pendaftaran mandiri. Aktivasi tenant dan site dilakukan oleh Superadmin. Paket dan harga bulanan di bagian Pilihan paket diambil dari katalog paket publik yang dikelola Superadmin, sedangkan penagihan tetap diatur lewat invoice manual.',
  },
];
