import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

const changedLoginFiles = [
  './styles.css',
  './AuthLayout.tsx',
  './KaraokeIcons.tsx',
  './index.ts',
  '../../../apps/superadmin/src/pages/LoginPage.tsx',
  '../../../apps/cashier/src/pages/LoginPage.tsx',
  '../../../apps/tablet/src/pages/PairingPage.tsx',
  '../../../apps/superadmin/index.html',
  '../../../apps/cashier/index.html',
  '../../../apps/tablet/index.html',
  '../../../../DESIGN.md',
];

describe('lounge classic theme', () => {
  it('has no values from the old dark palette in styles.css', () => {
    const css = read('./styles.css').toLowerCase();
    for (const value of ['#7c5cff', '#22d3ee', '#0b1020', '#151d3b', 'linear-gradient']) {
      expect(css).not.toContain(value);
    }
  });

  it('has no em dash in the changed design and login files', () => {
    for (const file of changedLoginFiles) {
      expect(read(file)).not.toContain('\u2014');
    }
  });
});
