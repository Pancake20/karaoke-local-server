import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { searchVideos } from '../src/search.mjs';

function video(videoId, overrides = {}) {
  return {
    video_id: videoId,
    title: { toString: () => `Lagu ${videoId}` },
    author: { name: `Channel ${videoId}` },
    thumbnails: [{ url: `https://i.ytimg.com/vi/${videoId}/hq720.jpg` }],
    ...overrides,
  };
}

function innertube(videos, getBasicInfo) {
  return {
    search: async () => ({ videos }),
    getBasicInfo: getBasicInfo ?? (async () => ({ playability_status: { status: 'OK', reason: '' } })),
  };
}

describe('searchVideos', () => {
  it('maps YouTube.js videos to the contract shape and skips invalid or duplicate ids', async () => {
    const yt = innertube([
      video('dQw4w9WgXcQ'),
      video('bad'),
      video('abcdefghijk', { thumbnails: [] }),
      video('dQw4w9WgXcQ'),
    ]);

    const results = await searchVideos(yt, 'lagu', 5);

    assert.equal(results.length, 2);
    assert.deepEqual(results[0], {
      video_id: 'dQw4w9WgXcQ',
      title: 'Lagu dQw4w9WgXcQ',
      channel_title: 'Channel dQw4w9WgXcQ',
      thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg',
      youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    assert.equal(results[1].video_id, 'abcdefghijk');
    assert.equal(results[1].thumbnail_url, 'https://img.youtube.com/vi/abcdefghijk/hqdefault.jpg');
  });

  it('drops only explicitly unavailable videos and keeps playability unknown on check failures', async () => {
    const ids = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd', 'eeeeeeeeeee'];
    const yt = innertube(
      ids.map((id) => video(id)),
      async (videoId) => {
        if (videoId === 'aaaaaaaaaaa') throw new Error('This video is unavailable');
        if (videoId === 'bbbbbbbbbbb') return { playability_status: { status: 'ERROR', reason: 'Video unavailable' } };
        if (videoId === 'ccccccccccc') return { playability_status: { status: 'UNPLAYABLE', reason: 'This video is private' } };
        if (videoId === 'ddddddddddd') throw new Error('fetch failed');
        return { playability_status: { status: 'LOGIN_REQUIRED', reason: 'Sign in to confirm your age' } };
      },
    );

    const results = await searchVideos(yt, 'lagu', 5);

    assert.deepEqual(
      results.map((result) => result.video_id),
      ['ddddddddddd', 'eeeeeeeeeee'],
    );
  });

  it('limits the result count and checks a small extra candidate buffer', async () => {
    const ids = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd', 'eeeeeeeeeee', 'fffffffffff', 'ggggggggggg', 'hhhhhhhhhhh'];
    const checked = [];
    const yt = innertube(ids.map((id) => video(id)), async (videoId) => {
      checked.push(videoId);
      return { playability_status: { status: 'OK', reason: '' } };
    });

    const results = await searchVideos(yt, 'lagu', 3);

    assert.equal(results.length, 3);
    assert.equal(checked.length, 8);
  });

  it('keeps results when the client has no playability helper', async () => {
    const yt = { search: async () => ({ videos: [video('dQw4w9WgXcQ')] }) };

    const results = await searchVideos(yt, 'lagu', 5);

    assert.equal(results.length, 1);
    assert.equal(results[0].video_id, 'dQw4w9WgXcQ');
  });
});
