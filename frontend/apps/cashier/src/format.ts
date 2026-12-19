export function elapsedMinutesSince(iso: string, nowMs: number): number {
  const start = new Date(iso).getTime();
  if (Number.isNaN(start)) return 1;
  return Math.max(1, Math.floor((nowMs - start) / 60000));
}

export function newIdempotencyKey(action: 'start' | 'extend' | 'end' = 'end'): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return `${action}-${cryptoApi.randomUUID()}`;
  }
  return `${action}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
