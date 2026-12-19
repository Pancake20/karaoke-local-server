/** Formats seconds as a countdown clock: 3120 → "52:00", 3725 → "1:02:05". */
export function formatCountdown(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

/** Human readable duration in Indonesian: 3900 → "1 jam 5 menit". */
export function formatDuration(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  if (safe < 60) return `${safe} detik`;
  const minutes = Math.floor(safe / 60);
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  if (hours === 0) return `${minutes} menit`;
  if (restMinutes === 0) return `${hours} jam`;
  return `${hours} jam ${restMinutes} menit`;
}

/** Formats a minute amount: 90 → "1 jam 30 menit". */
export function formatMinutes(totalMinutes: number): string {
  return formatDuration(Math.max(0, Math.round(totalMinutes)) * 60);
}

export function formatDurationBetween(start: string | null | undefined, end: string | Date | null | undefined): string {
  const startTime = start ? new Date(start).getTime() : Number.NaN;
  const endTime = end instanceof Date ? end.getTime() : end ? new Date(end).getTime() : Date.now();
  if (Number.isNaN(startTime) || Number.isNaN(endTime)) return '—';
  return formatDuration(Math.max(0, Math.round((endTime - startTime) / 1000)));
}

/** Elapsed whole minutes between two ISO timestamps, minimum 1 (backend billing rule). */
export function elapsedMinutes(start: string, end: string | Date = new Date()): number {
  const startTime = new Date(start).getTime();
  const endTime = end instanceof Date ? end.getTime() : new Date(end).getTime();
  if (Number.isNaN(startTime) || Number.isNaN(endTime)) return 1;
  return Math.max(1, Math.floor((endTime - startTime) / 60000));
}
