import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const readIfExists = (path: string): string | null => {
  const url = new URL(path, import.meta.url);
  return existsSync(url) ? readFileSync(url, 'utf8') : null;
};

const changedDesignFiles = [
  './styles.css',
  './AuthLayout.tsx',
  './KaraokeIcons.tsx',
  './theme.ts',
  './ThemeToggle.tsx',
  './ThemeToggle.test.tsx',
  './index.ts',
  './design.test.ts',
  '../../../apps/superadmin/src/pages/LoginPage.tsx',
  '../../../apps/cashier/src/pages/LoginPage.tsx',
  '../../../apps/tablet/src/pages/PairingPage.tsx',
  '../../../apps/superadmin/index.html',
  '../../../apps/cashier/index.html',
  '../../../apps/tablet/index.html',
  '../../../apps/landing/src/styles.css',
  '../../../apps/landing/src/main.tsx',
  '../../../apps/landing/src/App.tsx',
  '../../../../DESIGN.md',
  '../../../../docs/karaoke-saas/PRD.md',
  '../../../../docs/karaoke-saas/ACCEPTANCE_CRITERIA.md',
  '../../../../docs/karaoke-saas/TABLET_REDESIGN.md',
];

const legacyPalette = [
  '#f5eee1',
  '#fcf8ef',
  '#ede3d0',
  '#d8cab2',
  '#b5a282',
  '#7a1f2b',
  '#5f1621',
  '#8c5e12',
  '#d9a441',
  '#6e1b26',
  '#3a151b',
  '#241a16',
  '#231c18',
  '#65584a',
  '#f7eedf',
  '#c9b7a2',
];

const oldDarkPalette = ['#7c5cff', '#22d3ee', '#0b1020', '#151d3b'];

describe('dashboard operasional modern theme', () => {
  it('has no values from the old palettes in ui styles.css', () => {
    const css = read('./styles.css').toLowerCase();
    for (const value of [...oldDarkPalette, ...legacyPalette, 'linear-gradient', '--kk-brass']) {
      expect(css).not.toContain(value);
    }
  });

  it('has no values from the old palettes in landing styles.css', () => {
    const css = read('../../../apps/landing/src/styles.css').toLowerCase();
    for (const value of [...oldDarkPalette, ...legacyPalette, 'linear-gradient']) {
      expect(css).not.toContain(value);
    }
  });

  it('defines both Dark Mode default and Light Mode tokens', () => {
    const css = read('./styles.css').toLowerCase();
    for (const token of [
      "color-scheme: dark",
      "[data-theme='dark']",
      '--kk-bg: #0b1120',
      '--kk-surface: #111827',
      '--kk-text: #f9fafb',
      '--kk-accent-strong: #fb923c',
      "[data-theme='light']",
      "color-scheme: light",
      '--kk-bg: #f3f4f6',
      '--kk-bg-soft: #f9fafb',
      '--kk-surface: #ffffff',
      '--kk-border: #e5e7eb',
      '--kk-text: #111827',
      '--kk-muted: #6b7280',
      '--kk-primary: #111827',
      '--kk-accent: #ff5a1f',
      '--kk-accent-strong: #c2410c',
      '--kk-panel: #111827',
      '--kk-panel-deep: #0b1220',
      '--kk-radius: 16px',
      '--kk-radius-sm: 12px',
      '--kk-radius-lg: 24px',
      '--kk-radius-badge: 999px',
      '--kk-shadow-card:',
      '--kk-shadow-shell:',
      "--kk-font: 'inter variable'",
      "--kk-font-display: 'inter variable'",
    ]) {
      expect(css).toContain(token);
    }
  });

  it('initializes dark mode before React mount in cashier, tablet, and superadmin html', () => {
    for (const htmlPath of [
      '../../../apps/cashier/index.html',
      '../../../apps/tablet/index.html',
      '../../../apps/superadmin/index.html',
    ]) {
      const html = read(htmlPath);
      expect(html).toContain('data-theme="dark"');
      expect(html).toContain('void.theme');
    }
  });

  it('bundles Inter locally instead of remote or old fonts', () => {
    expect(read('./index.ts')).toContain("import '@fontsource-variable/inter'");
    expect(read('./index.ts')).not.toMatch(/fraunces|public-sans/);
    expect(read('../../../apps/landing/src/main.tsx')).toContain('@fontsource-variable/inter');
    expect(read('../../../apps/landing/src/main.tsx')).not.toMatch(/fraunces|public-sans/);
    expect(read('../package.json')).toContain('@fontsource-variable/inter');
    expect(read('../../../apps/landing/package.json')).toContain('@fontsource-variable/inter');
  });

  it('keeps the tablet layout invariants', () => {
    const css = read('./styles.css');
    for (const snippet of [
      '--kk-tablet-sidebar: 240px',
      '--kk-tablet-topbar-h: 64px',
      '--kk-tablet-search-h: 60px',
      '.kk-tablet-app-collapsed',
      "'sidebar main'",
      "'player player'",
      "'. timer actions'",
    ]) {
      expect(css).toContain(snippet);
    }
    expect(css).not.toContain("'search timer actions'");
  });

  it('has no em dash in the changed design files', () => {
    for (const file of changedDesignFiles) {
      const content = readIfExists(file);
      if (content === null) continue;
      expect(content).not.toContain('\u2014');
    }
  });
});
