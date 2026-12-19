const DEFAULT_PER_MINUTE = 60;
const DEFAULT_BURST = 5;
const DEFAULT_QUEUE_MAX_WAIT_MS = 2000;

export class RateLimitError extends Error {
  constructor(retryAfterSeconds, reason = 'queue_timeout') {
    const seconds = Math.max(1, Math.ceil(Number(retryAfterSeconds) || 1));
    super('rate_limited');
    this.name = 'RateLimitError';
    this.retryAfterSeconds = seconds;
    this.reason = reason;
  }
}

export class TokenBucket {
  constructor({
    perMinute = DEFAULT_PER_MINUTE,
    burst = DEFAULT_BURST,
    now = () => Date.now(),
  } = {}) {
    const rate = Number(perMinute);
    const cap = Number(burst);
    this.perMinute = Number.isFinite(rate) && rate > 0 ? rate : DEFAULT_PER_MINUTE;
    this.refillPerSecond = this.perMinute / 60;
    this.capacity = Number.isFinite(cap) && cap >= 1 ? Math.floor(cap) : DEFAULT_BURST;
    this.now = now;
    this.tokens = this.capacity;
    this.lastRefillAt = this.now();
  }

  refill(at = this.now()) {
    const elapsedMs = Math.max(0, at - this.lastRefillAt);
    if (elapsedMs > 0) {
      this.tokens = Math.min(
        this.capacity,
        this.tokens + (elapsedMs / 1000) * this.refillPerSecond,
      );
      this.lastRefillAt = at;
    }
    return this.tokens;
  }

  available(at = this.now()) {
    return this.refill(at);
  }

  tryConsume(count = 1, at = this.now()) {
    const needed = Math.max(1, Math.floor(count));
    const tokens = this.refill(at);
    if (tokens < needed) return false;
    this.tokens = tokens - needed;
    return true;
  }

  msUntilTokens(count = 1, at = this.now()) {
    const needed = Math.max(1, count);
    const tokens = this.refill(at);
    if (tokens >= needed) return 0;
    if (this.refillPerSecond <= 0) return Infinity;
    return Math.ceil(((needed - tokens) / this.refillPerSecond) * 1000);
  }

  msUntilToken(at = this.now()) {
    return this.msUntilTokens(1, at);
  }
}

export class UpstreamGate {
  constructor({
    bucket = new TokenBucket(),
    maxWaitMs = DEFAULT_QUEUE_MAX_WAIT_MS,
    now = () => Date.now(),
    setTimer = setTimeout,
    clearTimer = clearTimeout,
  } = {}) {
    this.bucket = bucket;
    this.maxWaitMs = Number.isFinite(maxWaitMs) && maxWaitMs >= 0 ? maxWaitMs : DEFAULT_QUEUE_MAX_WAIT_MS;
    this.now = now;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.queue = [];
    this.waitersByDevice = new Map();
    this.wakeTimer = null;
  }

  async acquire(deviceKey, deadline = this.now() + this.maxWaitMs) {
    const key = String(deviceKey ?? '').trim() || '__default__';
    const at = this.now();
    this.pump(at);

    if (this.waitersByDevice.has(key)) {
      const retryAfter = Math.ceil(this.bucket.msUntilTokens(this.queue.length + 1, at) / 1000);
      throw new RateLimitError(Math.max(1, retryAfter), 'device_busy');
    }

    if (this.queue.length === 0 && this.bucket.tryConsume(1, at)) {
      return;
    }

    return new Promise((resolve, reject) => {
      const entry = { deviceKey: key, deadline, resolve, reject };
      this.queue.push(entry);
      this.waitersByDevice.set(key, entry);
      this.scheduleWake(at);
    });
  }

  pump(at = this.now()) {
    while (this.queue.length > 0) {
      const entry = this.queue[0];
      if (this.bucket.tryConsume(1, at)) {
        this.queue.shift();
        this.waitersByDevice.delete(entry.deviceKey);
        entry.resolve();
        continue;
      }

      if (entry.deadline <= at) {
        this.queue.shift();
        this.waitersByDevice.delete(entry.deviceKey);
        const retryAfter = Math.max(1, Math.ceil(this.bucket.msUntilTokens(1, at) / 1000));
        entry.reject(new RateLimitError(retryAfter, 'queue_timeout'));
        continue;
      }

      break;
    }

    this.scheduleWake(at);
  }

  scheduleWake(at) {
    if (this.wakeTimer !== null) {
      this.clearTimer(this.wakeTimer);
      this.wakeTimer = null;
    }
    if (this.queue.length === 0) return;

    const head = this.queue[0];
    const nextTokenAt = at + this.bucket.msUntilToken(at);
    const wakeAt = Math.min(nextTokenAt, head.deadline);
    const delay = Math.max(0, wakeAt - at);
    this.wakeTimer = this.setTimer(() => {
      this.wakeTimer = null;
      this.pump(this.now());
    }, delay);
  }
}
