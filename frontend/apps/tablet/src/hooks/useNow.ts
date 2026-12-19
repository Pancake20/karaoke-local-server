import { useState } from 'react';
import { useInterval } from '@karaoke/ui';

/**
 * Local 1-second clock for leaf components only, so the page shell does not
 * re-render every second.
 */
export function useNow(intervalMs = 1000): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useInterval(() => setNowMs(Date.now()), intervalMs);
  return nowMs;
}
