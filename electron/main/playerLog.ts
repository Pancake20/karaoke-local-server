// Log diagnostik pemutar ke berkas harian di <userData>/logs.
// Tujuan: bukti lapangan saat error YouTube tidak dapat direproduksi di kantor.
import fs from 'node:fs';
import path from 'node:path';

export interface PlayerLogOptions {
  /** Direktori log, biasanya `<userData>/logs`. */
  directory: string;
  now?: () => number;
}

export interface PlayerLog {
  /** Path berkas log untuk tanggal `now` saat ini. */
  filePath(): string;
  write(message: string): void;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Nama berkas log harian (tanggal lokal), mis. `player-20261218.log`. */
export function playerLogFileName(at: Date): string {
  return `player-${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}.log`;
}

export function createPlayerLog(options: PlayerLogOptions): PlayerLog {
  const now = options.now ?? Date.now;
  let directoryReady = false;
  let disabled = false;
  const filePath = (): string =>
    path.join(options.directory, playerLogFileName(new Date(now())));

  return {
    filePath,
    write(message: string): void {
      if (disabled) return;
      try {
        if (!directoryReady) {
          fs.mkdirSync(options.directory, { recursive: true });
          directoryReady = true;
        }
        const line = message.replace(/\r?\n/g, ' ');
        fs.appendFileSync(filePath(), `${new Date(now()).toISOString()} ${line}\n`);
      } catch (error) {
        // Log tidak boleh menjatuhkan aplikasi; cukup laporkan sekali ke console.
        disabled = true;
        console.error(
          `[player-log] gagal menulis log: ${error instanceof Error ? error.message : 'unknown'}`,
        );
      }
    },
  };
}
