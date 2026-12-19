import type { PlaybackState, QueueItem } from './types';

export function sortQueue(items: readonly QueueItem[]): QueueItem[] {
  return [...items].sort((a, b) => {
    if (a.position !== b.position) return a.position - b.position;
    return new Date(a.added_at).getTime() - new Date(b.added_at).getTime();
  });
}

/** Queue rows shown to customers: queued + currently playing, ordered by position. */
export function activeQueue(items: readonly QueueItem[]): QueueItem[] {
  return sortQueue(items.filter((item) => item.status !== 'played' && item.status !== 'skipped' && item.status !== 'removed'));
}

export function isCurrentItem(item: QueueItem, playback: PlaybackState | null | undefined): boolean {
  return Boolean(playback?.current_item && playback.current_item.id === item.id);
}

export function nextQueueItem(items: readonly QueueItem[]): QueueItem | null {
  const upcoming = sortQueue(items).filter((item) => item.status === 'queued');
  return upcoming[0] ?? null;
}

export function canRemoveQueueItem(item: QueueItem, playback: PlaybackState | null | undefined): boolean {
  return !isCurrentItem(item, playback);
}

/** Catalog \"Putar\" plays right away unless a song is already running/loaded. */
export function catalogPlayNow(playback: PlaybackState | null | undefined): boolean {
  if (!playback || !playback.current_item) return true;
  return playback.status === 'idle' || playback.status === 'ended';
}
