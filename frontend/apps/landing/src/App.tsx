import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { FAQ_ITEMS, FEATURES, NAV_LINKS, VENUES, WORKFLOW } from './content';
import type { Feature } from './content';
import {
  CheckIcon,
  CloseIcon,
  CloudIcon,
  KeyIcon,
  KioskIcon,
  MenuIcon,
  PaletteIcon,
  ReceiptIcon,
  ServerIcon,
  StageVignette,
  TabletIcon,
} from './icons';
import voidWordmark from './assets/void-wordmark.png';
import { fetchPublicPlans, formatRupiah } from './plans';
import type { PublicPlan } from './plans';

const FEATURE_ICONS: Record<string, ReactNode> = {
  'central-cloud': <CloudIcon />,
  'local-server': <ServerIcon />,
  kasir: <ReceiptIcon />,
  tablet: <TabletIcon />,
  'room-client': <KioskIcon />,
  branding: <PaletteIcon />,
  lisensi: <KeyIcon />,
};

export function App() {
  return (
    <>
      <a className="skip-link" href="#konten">
        Lewati ke konten utama
      </a>
      <SiteHeader />
      <main id="konten">
        <Hero />
        <ProblemSolution />
        <Features />
        <Workflow />
        <DemoProduk />
        <Venues />
        <Plans />
        <Faq />
        <Closing />
        <Contact />
      </main>
      <SiteFooter />
    </>
  );
}

function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen || typeof window.matchMedia !== 'function') return;
    const wideQuery = window.matchMedia('(min-width: 961px)');
    const handleWide = () => {
      if (wideQuery.matches) setMenuOpen(false);
    };
    wideQuery.addEventListener('change', handleWide);
    return () => wideQuery.removeEventListener('change', handleWide);
  }, [menuOpen]);

  return (
    <header className="site-header" id="atas">
      <div className="site-header__inner">
        <a className="wordmark" href="#atas" aria-label="Void, kembali ke atas">
          <img className="wordmark__image" src={voidWordmark} alt="Void" width={96} height={30} />
        </a>
        <nav className="desktop-nav" aria-label="Menu utama">
          <ul>
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="site-header__actions">
          <a className="button button--small button--outline header-cta" href="#fitur">
            Lihat fitur
          </a>
          <button
            ref={menuButtonRef}
            type="button"
            className="menu-button"
            aria-expanded={menuOpen}
            aria-controls="menu-mobile"
            onClick={() => setMenuOpen((value) => !value)}
          >
            {menuOpen ? <CloseIcon /> : <MenuIcon />}
            <span>{menuOpen ? 'Tutup' : 'Menu'}</span>
          </button>
        </div>
      </div>
      <nav id="menu-mobile" className="mobile-nav" aria-label="Menu seluler" hidden={!menuOpen}>
        <ul>
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <a href={link.href} onClick={() => setMenuOpen(false)}>
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}

function Hero() {
  return (
    <section className="hero" id="hero">
      <div className="hero__copy">
        <p className="hero__eyebrow">Platform karaoke SaaS multi-tenant</p>
        <h1 id="hero-title">
          Satu sistem karaoke untuk <em>banyak venue.</em>
        </h1>
        <p className="hero__lede">
          Void menyatukan Central Cloud multi-tenant, Local Server local-first, kasir, tablet,
          dan Room Client. Operasional harian tetap berjalan dari jaringan lokal, lalu
          menyinkronkan ringkasan ke cloud saat terhubung.
        </p>
        <div className="hero__actions">
          <a className="button button--primary" href="#fitur">
            Lihat fitur
          </a>
          <a className="button button--ghost" href="#alur">
            Baca alur kerja
          </a>
        </div>
        <ul className="hero__facts" role="list">
          <li>Cloud multi-tenant</li>
          <li>Local-first</li>
          <li>Webapp tanpa instalasi</li>
          <li>Room Client kiosk</li>
        </ul>
      </div>
      <figure className="hero__figure">
        <div className="board" aria-hidden="true">
          <div className="board__top">
            <span className="board__brand">Void</span>
            <span className="board__room">Nama ruangan</span>
          </div>
          <StageVignette className="board__stage" />
          <p className="board__label">Sesi berjalan</p>
          <p className="board__timer">00:00:00</p>
          <div className="board__rule" />
          <p className="board__label">Antrean</p>
          <ol className="board__queue">
            <li>
              <span>01</span>
              Contoh judul lagu
            </li>
            <li>
              <span>02</span>
              Menunggu giliran
            </li>
          </ol>
          <p className="board__note">Kontrol tablet aktif</p>
        </div>
        <figcaption>Gambaran antarmuka Room Client, bukan tangkapan layar.</figcaption>
      </figure>
    </section>
  );
}

function ProblemSolution() {
  return (
    <section className="section section--split" id="masalah">
      <div className="section__head">
        <p className="section__kicker">Masalah dan solusi</p>
        <h2 id="masalah-title">Operasional karaoke sering terpecah di banyak meja.</h2>
        <p className="section__lede">
          Sesi, pembayaran, antrean lagu, dan status perangkat perlu dibaca dari sumber yang
          sama. Void menempatkan operasional di Local Server dan ringkasannya di Central Cloud.
        </p>
      </div>
      <div className="split">
        <div className="split__column">
          <h3>Tanpa satu sistem</h3>
          <ul className="plain-list" role="list">
            <li>Sesi dan pembayaran dicatat terpisah dari antrean lagu.</li>
            <li>Internet putus, operasional ikut berhenti.</li>
            <li>Status ruangan dan perangkat tidak terlihat dari satu tempat.</li>
            <li>Branding tiap site tidak konsisten.</li>
          </ul>
        </div>
        <div className="split__column split__column--solution">
          <h3>Dengan Void</h3>
          <ul className="plain-list plain-list--check" role="list">
            <li>Local Server menangani ruangan, sesi, transaksi, dan antrean.</li>
            <li>Data operasional tetap di lokasi, dengan heartbeat dan sinkronisasi ringkas ke cloud.</li>
            <li>Kasir dan tablet membaca state yang sama lewat WebSocket.</li>
            <li>Branding site diatur dari menu Branding.</li>
          </ul>
        </div>
      </div>
    </section>
  );
}

function Features() {
  return (
    <section className="section" id="fitur">
      <div className="section__head">
        <p className="section__kicker">Komponen</p>
        <h2 id="fitur-title">Tujuh bagian yang bekerja sebagai satu sistem.</h2>
        <p className="section__lede">
          Setiap komponen punya peran jelas: cloud mengelola tenant dan lisensi, server lokal
          menjalankan operasional, dan perangkat menghubungkan kasir, pelanggan, serta ruangan.
        </p>
      </div>
      <div className="feature-stack">
        {FEATURES.map((feature) => (
          <FeatureRow key={feature.id} feature={feature} />
        ))}
      </div>
    </section>
  );
}

function FeatureRow({ feature }: { feature: Feature }) {
  return (
    <article
      className={`feature feature--${feature.tone}`}
      id={feature.id}
      aria-labelledby={`${feature.id}-title`}
    >
      <div className="feature__meta">
        <span className="feature__index">{feature.index}</span>
        <span className="feature__place">{feature.place}</span>
      </div>
      <div className="feature__content">
        <div className="feature__heading">
          <span className="feature__icon">{FEATURE_ICONS[feature.id]}</span>
          <h3 id={`${feature.id}-title`}>{feature.title}</h3>
        </div>
        <p>{feature.body}</p>
        <ul className="feature__points" role="list">
          {feature.points.map((point) => (
            <li key={point}>
              <CheckIcon className="feature__check" />
              <span>{point}</span>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

function Workflow() {
  return (
    <section className="section section--dark" id="alur">
      <div className="section__head">
        <p className="section__kicker">Alur kerja</p>
        <h2 id="alur-title">Dari tenant baru sampai lagu diputar.</h2>
        <p className="section__lede">
          Urutan ini mengikuti cara sistem dipasang dan dipakai sehari-hari, bukan sekadar
          daftar fitur.
        </p>
      </div>
      <ol className="workflow" role="list">
        {WORKFLOW.map((step, index) => (
          <li key={step.title}>
            <span className="workflow__number">{String(index + 1).padStart(2, '0')}</span>
            <div>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}


const DEMO_TABS = [
  {
    id: 'kasir',
    label: 'Portal kasir',
    summary:
      'Dashboard kasir menampilkan ruangan yang terisi, sesi berjalan, dan pemasukan hari ini. Buka sesi, transaksi, dan laporan ada di satu portal browser.',
  },
  {
    id: 'tablet',
    label: 'Tablet ruangan',
    summary:
      'Tamu mencari lagu lewat judul, penyanyi, atau kata kunci YouTube dari tablet ruangan, lalu menambahkannya ke antrean dan memanggil waitress.',
  },
  {
    id: 'tv',
    label: 'Layar TV',
    summary:
      'Room Client menampilkan sisa waktu sesi, lagu yang sedang diputar, antrean berikutnya, dan status koneksi di layar ruangan.',
  },
  {
    id: 'waitress',
    label: 'Panggilan waitress',
    summary:
      'Satu tombol di tablet mengirim panggilan waitress ke perangkat kasir. Lonceng berbunyi berulang sampai panggilan ditandai selesai.',
  },
] as const;

type DemoGlyphName = 'grid' | 'play' | 'receipt' | 'bell' | 'search' | 'note';

function DemoGlyph({ name }: { name: DemoGlyphName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {name === 'grid' && (
        <>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </>
      )}
      {name === 'play' && <path d="m9 18 12-6L9 6v12Z" />}
      {name === 'receipt' && (
        <>
          <path d="M6 3h12v18l-3-1.3-3 1.3-3-1.3-3 1.3V3z" />
          <path d="M9 8h6M9 12h6M9 16h3" />
        </>
      )}
      {name === 'bell' && (
        <>
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.7 21a2 2 0 0 1-3.4 0" />
        </>
      )}
      {name === 'search' && (
        <>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </>
      )}
      {name === 'note' && (
        <>
          <path d="M9 18V5l12-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="18" cy="16" r="3" />
        </>
      )}
    </svg>
  );
}

function KasirMockup() {
  return (
    <div className="demo-browser">
      <div className="demo-browser__bar">
        <span className="demo-dot" />
        <span className="demo-dot" />
        <span className="demo-dot" />
        <span className="demo-url">kasir.void.local</span>
      </div>
      <div className="demo-kasir">
        <div className="demo-kasir__rail">
          <span className="demo-brandmark">Void</span>
          <span className="demo-nav is-on">
            <DemoGlyph name="grid" />
            Dashboard
          </span>
          <span className="demo-nav">
            <DemoGlyph name="play" />
            Buka Sesi
          </span>
          <span className="demo-nav">
            <DemoGlyph name="receipt" />
            Laporan
          </span>
        </div>
        <div className="demo-kasir__main">
          <div className="demo-head">
            <div>
              <p className="demo-head__title">Dashboard</p>
              <p className="demo-head__sub">Void Karaoke Harmoni</p>
            </div>
            <span className="demo-chip demo-chip--online">
              <i />
              Online
            </span>
          </div>
          <div className="demo-kpis">
            <div className="demo-kpi demo-kpi--accent">
              <span>Pendapatan hari ini</span>
              <strong>Rp 1.240.000</strong>
              <em>14 transaksi</em>
            </div>
            <div className="demo-kpi">
              <span>Sesi aktif</span>
              <strong>3</strong>
              <em>berjalan saat ini</em>
            </div>
            <div className="demo-kpi">
              <span>Ruangan tersedia</span>
              <strong>4</strong>
              <em>dari 8 ruangan</em>
            </div>
          </div>
          <div className="demo-status">
            <div className="demo-status__head">
              <span>Status ruangan</span>
              <span>Tersedia 4 · Terisi 3 · Perawatan 1</span>
            </div>
            <div className="demo-status__bars">
              <span className="demo-bar demo-bar--avail" />
              <span className="demo-bar demo-bar--busy" />
              <span className="demo-bar demo-bar--maint" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TabletMockup() {
  return (
    <div className="demo-tablet">
      <div className="demo-tablet__rail">
        <span className="demo-brandmark">Void</span>
        <span className="demo-railbtn is-on">
          <DemoGlyph name="grid" />
        </span>
        <span className="demo-railbtn">
          <DemoGlyph name="note" />
        </span>
        <span className="demo-railbtn">
          <DemoGlyph name="search" />
        </span>
      </div>
      <div className="demo-tablet__main">
        <div className="demo-head">
          <div>
            <p className="demo-head__title">Room 03 · VIP</p>
            <p className="demo-head__sub">Void Karaoke Harmoni</p>
          </div>
          <div className="demo-tablet__meta">
            <span className="demo-pill">
              <DemoGlyph name="bell" />
              Panggil Waitress
            </span>
            <span className="demo-timer-inline">01:12:40</span>
          </div>
        </div>
        <div className="demo-search">
          <span className="demo-search__field">
            <DemoGlyph name="search" />
            <span>Cari lagu, penyanyi, atau kata kunci</span>
          </span>
          <span className="demo-search__go">Cari</span>
        </div>
        <div className="demo-tablet__grid">
          <div className="demo-box">
            <p className="demo-box__head">
              <span>Hasil untuk &quot;melukis&quot;</span>
              <span>YouTube</span>
            </p>
            {[
              ['Melukis Senja - Budi Doremi', '4:12'],
              ['Melukis Senja (Akustik) - Budi Doremi', '3:55'],
              ['Melukis Senja (Live) - Budi Doremi', '4:38'],
            ].map(([title, duration], index) => (
              <div className="demo-result" key={title}>
                <span className="demo-result__thumb">
                  <DemoGlyph name="play" />
                </span>
                <span className="demo-result__meta">
                  <strong>{title}</strong>
                  <em>YouTube · {duration}</em>
                </span>
                <span className={index === 0 ? 'demo-result__add is-on' : 'demo-result__add'}>
                  + Antre
                </span>
              </div>
            ))}
          </div>
          <div className="demo-box">
            <p className="demo-box__head">
              <span>Antrean</span>
              <span>3 lagu</span>
            </p>
            {['Runtuh - Feby Putri', 'Hati-Hati di Jalan - Tulus', 'Sial - Mahalini'].map(
              (song, index) => (
                <p className="demo-queue" key={song}>
                  <b>{index + 1}</b>
                  <span>{song}</span>
                </p>
              ),
            )}
          </div>
        </div>
        <div className="demo-player">
          <span className="demo-player__cover">
            <DemoGlyph name="note" />
          </span>
          <span className="demo-player__meta">
            <strong>Melukis Senja - Budi Doremi</strong>
            <em>Diputar · Volume 100%</em>
          </span>
          <span className="demo-player__btns">
            <span>Jeda</span>
            <span>Lewati</span>
          </span>
        </div>
      </div>
    </div>
  );
}

function TvMockup() {
  return (
    <div className="demo-tv">
      <div className="demo-tv__top">
        <div className="demo-tv__id">
          <span className="demo-brandmark">Void</span>
          <span className="demo-tv__sep" />
          <span className="demo-tv__site">
            <strong>Void Karaoke Harmoni</strong>
            <em>Room 03 · VIP</em>
          </span>
        </div>
        <div className="demo-tv__right">
          <span className="demo-chip demo-chip--online">
            <i />
            Online
          </span>
          <span>20:14</span>
        </div>
      </div>
      <div className="demo-tv__grid">
        <div>
          <p className="demo-tv__label">Sisa waktu</p>
          <p className="demo-tv__timer">01:12:40</p>
          <div className="demo-tv__bar">
            <span />
          </div>
          <p className="demo-tv__label demo-tv__label--now">Sedang diputar</p>
          <p className="demo-tv__song">Melukis Senja</p>
          <p className="demo-tv__meta">
            <b>Budi Doremi</b> · Volume 100%
          </p>
        </div>
        <div className="demo-tv__queue">
          <p className="demo-tv__qhead">
            Antrean <span>3 lagu</span>
          </p>
          {['Runtuh - Feby Putri', 'Hati-Hati di Jalan - Tulus', 'Sial - Mahalini'].map(
            (song, index) => (
              <p className="demo-tv__qrow" key={song}>
                <b>{String(index + 1).padStart(2, '0')}</b>
                <span>{song}</span>
              </p>
            ),
          )}
        </div>
      </div>
      <div className="demo-tv__foot">
        <span>Room 03 · VIP</span>
        <span>Pilih lagu dari tablet ruangan</span>
      </div>
    </div>
  );
}

function WaitressMockup() {
  return (
    <div className="demo-waitress">
      <div className="demo-waitress__left">
        <div className="demo-dialog">
          <div className="demo-dialog__head">
            <p className="demo-head__title">Panggil Waitress?</p>
            <span className="demo-close">×</span>
          </div>
          <p className="demo-dialog__body">
            Panggil waitress ke <strong>Room 03</strong>?
          </p>
          <div className="demo-dialog__foot">
            <span className="demo-btn">Batal</span>
            <span className="demo-btn demo-btn--dark">Panggil</span>
          </div>
        </div>
        <p className="demo-toast">
          <DemoGlyph name="bell" />
          Waitress dipanggil.
        </p>
      </div>
      <div className="demo-callpanel">
        <div className="demo-callpanel__head">
          <p className="demo-head__title">Panggilan Waitress</p>
          <span className="demo-count">1 menunggu</span>
        </div>
        <div className="demo-call">
          <span className="demo-call__bell">
            <DemoGlyph name="bell" />
          </span>
          <span className="demo-call__who">
            <strong>Room 03 · VIP</strong>
            <em>Dipanggil 20:16 · lonceng tiap 30 detik</em>
          </span>
          <span className="demo-btn demo-btn--accent">Selesai</span>
        </div>
      </div>
    </div>
  );
}

function DemoProduk() {
  const [activeIndex, setActiveIndex] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activate = (index: number, moveFocus: boolean) => {
    const next = (index + DEMO_TABS.length) % DEMO_TABS.length;
    setActiveIndex(next);
    if (moveFocus) tabRefs.current[next]?.focus();
  };

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      activate(index + 1, true);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      activate(index - 1, true);
    } else if (event.key === 'Home') {
      event.preventDefault();
      activate(0, true);
    } else if (event.key === 'End') {
      event.preventDefault();
      activate(DEMO_TABS.length - 1, true);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      activate(index, false);
    }
  };

  return (
    <section className="section demo" id="demo" aria-labelledby="demo-title">
      <div className="section__head">
        <p className="section__kicker">Demo produk</p>
        <h2 id="demo-title">Lihat alurnya sebelum menata venue.</h2>
        <p className="section__lede">
          Empat tampilan utama Void dalam ilustrasi HTML: portal kasir, tablet ruangan, layar TV,
          dan panggilan waitress. Halaman demo lengkap memuat seluruh 15 bagian produk.
        </p>
      </div>

      <div className="demo-tabs" role="tablist" aria-label="Tampilan demo produk">
        {DEMO_TABS.map((tab, index) => {
          const selected = index === activeIndex;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={`demo-tab-${tab.id}`}
              className="demo-tab"
              aria-selected={selected}
              aria-controls={`demo-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveIndex(index)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {DEMO_TABS.map((tab, index) => (
        <div
          key={tab.id}
          id={`demo-panel-${tab.id}`}
          role="tabpanel"
          aria-labelledby={`demo-tab-${tab.id}`}
          className="demo-panel"
          hidden={index !== activeIndex}
          tabIndex={0}
        >
          <p className="demo-panel__summary">{tab.summary}</p>
          <figure className="demo-figure">
            <div className="demo-stage" aria-hidden="true">
              {tab.id === 'kasir' && <KasirMockup />}
              {tab.id === 'tablet' && <TabletMockup />}
              {tab.id === 'tv' && <TvMockup />}
              {tab.id === 'waitress' && <WaitressMockup />}
            </div>
            <figcaption className="demo-caption">
              Ilustrasi tampilan - nominal hanya contoh.
            </figcaption>
          </figure>
        </div>
      ))}

      <div className="demo-cta">
        <a className="button button--primary" href="/demo/">
          Buka demo lengkap
        </a>
      </div>
    </section>
  );
}

function Venues() {
  return (
    <section className="section" id="venue">
      <div className="section__head">
        <p className="section__kicker">Venue</p>
        <h2 id="venue-title">Dibangun untuk ruang yang ramai dan tenang.</h2>
        <p className="section__lede">
          Void memakai alur yang sama untuk setiap venue. Yang berbeda adalah jumlah ruangan,
          tata letak, dan cara kasir bekerja.
        </p>
      </div>
      <div className="venue-grid">
        {VENUES.map((venue) => (
          <article key={venue.name}>
            <h3>{venue.name}</h3>
            <p>{venue.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

type PlansState =
  | { status: 'loading' }
  | { status: 'ready'; plans: PublicPlan[] }
  | { status: 'error' };

function Plans() {
  const [state, setState] = useState<PlansState>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();

    fetchPublicPlans(controller.signal)
      .then((plans) => {
        if (!controller.signal.aborted) {
          setState({ status: 'ready', plans });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setState({ status: 'error' });
        }
      });

    return () => controller.abort();
  }, []);

  return (
    <section className="section" id="paket">
      <div className="section__head">
        <p className="section__kicker">Pilihan paket</p>
        <h2 id="paket-title">Paket langganan yang dikelola Superadmin.</h2>
        <p className="section__lede">
          Daftar ini dibaca langsung dari katalog paket publik. Harga bulanan, batas ruangan,
          dan fitur mengikuti data yang diisi Superadmin.
        </p>
      </div>
      {state.status === 'loading' && (
        <div
          className="plans-feedback"
          role="progressbar"
          aria-label="Memuat paket langganan"
          aria-valuetext="Memuat paket langganan..."
        >
          Memuat paket langganan...
        </div>
      )}
      {state.status === 'error' && (
        <div className="plans-feedback plans-feedback--error" role="alert">
          <p>Daftar paket belum dapat dimuat.</p>
          <a className="button button--outline" href="#kontak">
            Hubungi kami
          </a>
        </div>
      )}
      {state.status === 'ready' && state.plans.length === 0 && (
        <div className="plans-feedback" role="status">
          <p>Belum ada paket langganan yang tersedia saat ini.</p>
          <a className="button button--outline" href="#kontak">
            Hubungi kami
          </a>
        </div>
      )}
      {state.status === 'ready' && state.plans.length > 0 && (
        <div className="plan-grid">
          {state.plans.map((plan, index) => (
            <article
              key={plan.id}
              className="plan-card"
              aria-labelledby={`plan-${index}-title`}
            >
              <h3 id={`plan-${index}-title`}>{plan.name}</h3>
              <p className="plan-card__price">
                <span className="plan-card__amount">{formatRupiah(plan.price_monthly)}</span>
                <span className="plan-card__period">per bulan</span>
              </p>
              <p className="plan-card__rooms">Maksimal {plan.max_rooms} ruangan</p>
              {plan.features.length > 0 && (
                <ul className="plan-card__features" role="list">
                  {plan.features.map((feature, featureIndex) => (
                    <li key={`${feature}-${featureIndex}`}>
                      <CheckIcon className="plan-card__check" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              )}
              <footer className="plan-card__footer">
                <a className="button button--primary plan-card__cta" href="#kontak">
                  Pesan
                </a>
              </footer>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function Faq() {
  return (
    <section className="section section--faq" id="faq">
      <div className="section__head">
        <p className="section__kicker">FAQ</p>
        <h2 id="faq-title">Pertanyaan yang sering muncul.</h2>
        <p className="section__lede">
          Jawaban di bawah mengikuti perilaku sistem pada MVP, termasuk batasannya.
        </p>
      </div>
      <div className="faq-list">
        {FAQ_ITEMS.map((item) => (
          <details key={item.question} className="faq-item">
            <summary>
              <span>{item.question}</span>
              <span className="faq-item__marker" aria-hidden="true" />
            </summary>
            <p>{item.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="closing" id="mulai">
      <div className="closing__inner">
        <p className="closing__kicker">Void</p>
        <h2 id="closing-title">Siap menata operasional karaoke di venue Anda?</h2>
        <p>
          Mulai dari ruangan, sesi, dan pembayaran yang tercatat rapi. Tinjau komponen dan
          alur kerja untuk melihat apakah Void cocok dengan venue Anda.
        </p>
        <div className="closing__actions">
          <a className="button button--primary" href="#fitur">
            Lihat fitur
          </a>
          <a className="button button--ghost" href="#alur">
            Baca alur kerja
          </a>
        </div>
      </div>
    </section>
  );
}

function Contact() {
  return (
    <section className="section contact" id="kontak">
      <div className="contact__inner">
        <div>
          <p className="section__kicker">Kontak</p>
          <h2 id="kontak-title">Kanal kontak resmi Void belum tersedia di halaman ini.</h2>
        </div>
        <div className="contact__note">
          <p>
            Blok ini disiapkan untuk alamat email, nomor telepon, atau tautan formulir resmi
            saat tersedia. Halaman promosi ini hanya membaca katalog paket publik dan tidak
            mengirim data formulir ke mana pun.
          </p>
          <p>
            Sementara itu, tinjau <a href="#fitur">fitur</a> dan <a href="#alur">alur kerja</a>{' '}
            di atas.
          </p>
        </div>
      </div>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__brand">
          <img
            className="wordmark wordmark--footer"
            src={voidWordmark}
            alt="Void"
            width={109}
            height={34}
          />
          <p>Platform karaoke SaaS multi-tenant untuk venue karaoke.</p>
        </div>
        <nav className="site-footer__nav" aria-label="Menu footer">
          <ul>
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <p className="site-footer__note">
          Halaman promosi publik. 2026 Void.
        </p>
      </div>
    </footer>
  );
}
