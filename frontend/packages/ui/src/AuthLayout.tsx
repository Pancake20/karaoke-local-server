import { useState } from 'react';
import type { ReactNode } from 'react';
import voidWordmarkLight from './assets/void-wordmark-light.png';
import { KaraokeVignette } from './KaraokeIcons';
import { ThemeToggle } from './ThemeToggle';

export interface AuthFact {
  label: string;
  icon: ReactNode;
}

export interface AuthLogo {
  url: string;
  alt: string;
}

export interface AuthLayoutProps {
  wordmark: string;
  logo?: AuthLogo | null;
  summary: string;
  facts: AuthFact[];
  children: ReactNode;
}

export function AuthLayout({ wordmark, logo, summary, facts, children }: AuthLayoutProps) {
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  const logoSrc = logo?.url.trim() ?? '';
  const showLogo = logoSrc !== '' && failedLogoUrl !== logoSrc;

  return (
    <main className="kk-auth">
      <div className="kk-auth-brand">
        {showLogo ? (
          <img
            className="kk-auth-logo"
            src={logoSrc}
            alt={logo?.alt ?? ''}
            width={280}
            height={96}
            onError={() => setFailedLogoUrl(logoSrc)}
          />
        ) : (
          <img
            className="kk-auth-wordmark"
            src={voidWordmarkLight}
            alt={wordmark}
            width={813}
            height={253}
          />
        )}
        <KaraokeVignette />
        <div className="kk-auth-brand-body">
          <p className="kk-auth-summary">{summary}</p>
          <ul className="kk-auth-facts">
            {facts.map((fact) => (
              <li key={fact.label} className="kk-auth-fact">
                {fact.icon}
                <span>{fact.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="kk-auth-main">
        <div className="kk-auth-topbar">
          <ThemeToggle />
        </div>
        <div className="kk-auth-form">{children}</div>
      </div>
    </main>
  );
}
