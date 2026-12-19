import { describe, expect, it } from 'vitest';
import {
  buildCommandScript,
  buildSnapshotScript,
  mapMediaError,
  parsePlayerSnapshot,
  PLAYER_STATE,
  type PlayerSnapshot,
} from '../main/playerBridge';

const URL = 'http://192.168.1.10:8080/api/local/room/playback/stream/dQw4w9WgXcQ?expires=1&signature=abc';

describe('skrip jembatan pemutar lokal', () => {
  it('snapshot membaca elemen <video id="player">, state, waktu, volume, video, dan error media', () => {
    const script = buildSnapshotScript();
    expect(script).toContain("document.getElementById('player')");
    expect(script).toContain('video.currentSrc');
    expect(script).toContain('video.readyState');
    expect(script).toContain('video.dataset.videoId');
    expect(script).toContain('video.error');
    expect(script).toContain('video.ended');
    expect(script).not.toContain('movie_player');
  });

  it('load mengatur src elemen video, dataset, seek saat loadedmetadata, dan autoplay', () => {
    const autoplay = buildCommandScript({
      type: 'load',
      videoId: 'dQw4w9WgXcQ',
      url: URL,
      positionSeconds: 12.9,
      autoplay: true,
    });
    expect(autoplay).toContain("document.getElementById('player')");
    expect(autoplay).toContain(`video.src = ${JSON.stringify(URL)}`);
    expect(autoplay).toContain('video.dataset.videoId = "dQw4w9WgXcQ"');
    expect(autoplay).toContain("addEventListener('loadedmetadata'");
    expect(autoplay).toContain('const start = 12;');
    expect(autoplay).toContain('video.play()');
    expect(autoplay).toContain('video.load()');

    const noAutoplay = buildCommandScript({
      type: 'load',
      videoId: 'dQw4w9WgXcQ',
      url: URL,
      positionSeconds: 0,
      autoplay: false,
    });
    expect(noAutoplay).toContain('if (false)');
    expect(noAutoplay).not.toContain('if (true)');
  });

  it('load menyaring payload berbahaya lewat JSON.stringify', () => {
    const script = buildCommandScript({
      type: 'load',
      videoId: 'dQw4w9WgXcQ',
      url: 'http://host/x"; window.evil=1; //',
      positionSeconds: -5,
      autoplay: false,
    });
    expect(script).toContain('video.src = "http://host/x\\"; window.evil=1; //"');
    expect(script).toContain('const start = 0;');
    expect(script).not.toContain('window.evil=1; //\n');
  });

  it('play/pause/seek/volume/clear memetakan ke operasi elemen video', () => {
    expect(buildCommandScript({ type: 'play' })).toContain('video.play()');
    expect(buildCommandScript({ type: 'pause' })).toContain('video.pause()');

    const seek = buildCommandScript({ type: 'seek', positionSeconds: 90.7 });
    expect(seek).toContain('video.currentTime = 90;');
    const negativeSeek = buildCommandScript({ type: 'seek', positionSeconds: -3 });
    expect(negativeSeek).toContain('video.currentTime = 0;');

    const volume = buildCommandScript({ type: 'volume', volume: 150 });
    expect(volume).toContain('video.volume = 1;');
    expect(volume).toContain('video.muted = false;');
    expect(buildCommandScript({ type: 'volume', volume: 70 })).toContain('video.volume = 0.7;');
    expect(buildCommandScript({ type: 'volume', volume: -10 })).toContain('video.volume = 0;');

    const clear = buildCommandScript({ type: 'clear' });
    expect(clear).toContain('video.pause()');
    expect(clear).toContain("video.removeAttribute('src')");
    expect(clear).toContain('delete video.dataset.videoId');
    expect(clear).toContain('video.load()');
  });
});

describe('parsePlayerSnapshot', () => {
  it('mengurai snapshot siap dan tidak siap', () => {
    expect(
      parsePlayerSnapshot({
        ready: true,
        state: PLAYER_STATE.PLAYING,
        currentTime: 42.5,
        duration: 200,
        volume: 0.7,
        videoId: 'dQw4w9WgXcQ',
        errorCode: null,
        errorMessage: null,
      }),
    ).toEqual({
      ready: true,
      state: 1,
      currentTime: 42.5,
      duration: 200,
      volume: 0.7,
      videoId: 'dQw4w9WgXcQ',
      errorCode: null,
      errorMessage: null,
    });

    expect(
      parsePlayerSnapshot({
        ready: false,
        videoId: 'dQw4w9WgXcQ',
        errorCode: 4,
        errorMessage: '  format ditolak ',
      }),
    ).toEqual({
      ready: false,
      state: null,
      currentTime: 0,
      duration: 0,
      volume: 1,
      videoId: 'dQw4w9WgXcQ',
      errorCode: 4,
      errorMessage: 'format ditolak',
    });
  });

  it('menolak input bukan objek dan menjepit nilai aneh', () => {
    expect(parsePlayerSnapshot(null)).toBeNull();
    expect(parsePlayerSnapshot('x')).toBeNull();
    expect(
      parsePlayerSnapshot({
        ready: true,
        state: 'ya',
        currentTime: -5,
        duration: Number.NaN,
        volume: 9,
        videoId: '',
        errorCode: '2',
        errorMessage: 7,
      }),
    ).toEqual({
      ready: true,
      state: null,
      currentTime: 0,
      duration: 0,
      volume: 1,
      videoId: null,
      errorCode: null,
      errorMessage: null,
    });
    const snap: Partial<PlayerSnapshot> = { ready: false };
    expect(parsePlayerSnapshot(snap)?.ready).toBe(false);
  });
});

describe('mapMediaError', () => {
  it('mengabaikan kode 1 dan memetakan 2/3/4 ke pesan jelas', () => {
    expect(mapMediaError(1)).toBeNull();
    expect(mapMediaError(null)).toBeNull();
    expect(mapMediaError(2)).toEqual({
      code: 2,
      message: 'Koneksi ke sumber video terputus saat memutar.',
    });
    expect(mapMediaError(3)).toEqual({
      code: 3,
      message: 'Video gagal didekode oleh pemutar (berkas rusak atau tidak didukung).',
    });
    expect(mapMediaError(4)).toEqual({
      code: 4,
      message: 'Format video tidak didukung oleh pemutar.',
    });
    expect(mapMediaError(99)).toBeNull();
  });
});
