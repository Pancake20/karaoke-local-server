import type { RoomState } from '../shared/types';

export type EndedAction =
  | { kind: 'skip' }
  | { kind: 'report-ended'; videoId: string; positionSeconds: number }
  | { kind: 'ignore' };

/**
 * Menentukan aksi saat pemutar mencapai ENDED. Auto-next tetap milik server:
 * bila masih ada item `queued`, kirim aksi `skip`; bila antrean kosong, laporkan
 * status `ended` agar tablet menampilkan lagu selesai.
 */
export function decideEndedAction(
  state: RoomState | null,
  endedVideoId: string | null,
  positionSeconds: number,
): EndedAction {
  const playback = state?.playback ?? null;
  const current = playback?.current_item ?? null;
  if (!playback || !current || !current.youtube_video_id) {
    return { kind: 'ignore' };
  }
  if (endedVideoId && endedVideoId !== current.youtube_video_id) {
    return { kind: 'ignore' };
  }
  const hasQueued = (state?.queue ?? []).some((item) => item.status === 'queued');
  if (hasQueued) {
    return { kind: 'skip' };
  }
  return {
    kind: 'report-ended',
    videoId: current.youtube_video_id,
    positionSeconds: Math.max(0, Math.floor(positionSeconds)),
  };
}
