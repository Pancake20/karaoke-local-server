const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_MAX_ENTRIES = 500;

export class PlayabilityCache {
  constructor({
    ttlMs = DEFAULT_TTL_MS,
    maxEntries = DEFAULT_MAX_ENTRIES,
    now = () => Date.now(),
  } = {}) {
    this.ttlMs = Number.isFinite(ttlMs) ? Math.max(0, ttlMs) : DEFAULT_TTL_MS;
    this.maxEntries = Number.isFinite(maxEntries) && maxEntries >= 0 ? Math.floor(maxEntries) : DEFAULT_MAX_ENTRIES;
    this.now = now;
    this.entries = new Map();
  }

  get size() {
    return this.entries.size;
  }

  get(videoId) {
    if (this.ttlMs <= 0 || this.maxEntries === 0) return undefined;
    const entry = this.entries.get(videoId);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(videoId);
      return undefined;
    }
    this.entries.delete(videoId);
    this.entries.set(videoId, entry);
    return entry;
  }

  set(videoId, blocked) {
    if (this.ttlMs <= 0 || this.maxEntries === 0) return;
    this.entries.delete(videoId);
    this.entries.set(videoId, {
      blocked: Boolean(blocked),
      expiresAt: this.now() + this.ttlMs,
    });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      this.entries.delete(oldest);
    }
  }

  clear() {
    this.entries.clear();
  }
}
