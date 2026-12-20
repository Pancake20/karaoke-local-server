import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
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
