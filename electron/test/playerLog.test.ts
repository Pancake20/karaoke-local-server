import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPlayerLog, playerLogFileName } from '../main/playerLog';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-player-log-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('log diagnostik pemutar', () => {
  it('menulis baris berstempel waktu ke berkas harian dan membuat direktori log', () => {
    const dir = path.join(makeTempDir(), 'logs');
    const at = new Date(2026, 11, 18, 3, 4, 5);
    const log = createPlayerLog({ directory: dir, now: () => at.getTime() });

    log.write('snapshot state=1');
    log.write('heartbeat status=playing');

    expect(playerLogFileName(at)).toBe('player-20261218.log');
    expect(log.filePath()).toBe(path.join(dir, 'player-20261218.log'));
    const content = fs.readFileSync(log.filePath(), 'utf8');
    expect(content).toBe(
      `${at.toISOString()} snapshot state=1\n${at.toISOString()} heartbeat status=playing\n`,
    );
  });

  it('berganti berkas saat tanggal berganti dan meratakan baris baru', () => {
    const dir = makeTempDir();
    let now = new Date(2026, 11, 18, 23, 59, 59).getTime();
    const log = createPlayerLog({ directory: dir, now: () => now });

    log.write('baris satu\nbaris dua');
    now = new Date(2026, 11, 19, 0, 0, 1).getTime();
    log.write('hari berikutnya');

    const day1 = fs.readFileSync(path.join(dir, 'player-20261218.log'), 'utf8');
    const day2 = fs.readFileSync(path.join(dir, 'player-20261219.log'), 'utf8');
    expect(day1).toContain('baris satu baris dua\n');
    expect(day1).not.toContain('hari berikutnya');
    expect(day2).toContain('hari berikutnya');
    expect(log.filePath()).toBe(path.join(dir, 'player-20261219.log'));
  });

  it('tidak melempar dan melapor sekali bila direktori log tidak dapat ditulis', () => {
    const dir = makeTempDir();
    const blocker = path.join(dir, 'logs');
    fs.writeFileSync(blocker, 'bukan direktori');
    const log = createPlayerLog({ directory: blocker });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() => log.write('tes satu')).not.toThrow();
    expect(() => log.write('tes dua')).not.toThrow();
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});
