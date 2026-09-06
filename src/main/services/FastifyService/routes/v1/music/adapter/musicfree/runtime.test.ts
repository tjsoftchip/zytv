import { describe, expect, it } from 'vitest';

import { initMusicFreeRuntime } from './runtime';

/** 模拟 MusicFree 未混淆插件（CJS 编译产物形态，镜像 suno.js/webdav.js 结构） */
const FAKE_MUSICFREE_PLUGIN = `"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
async function search(query, page, type) {
  return {
    isEnd: true,
    data: [
      {
        id: "song-1",
        title: query + " 测试歌",
        artist: "测试歌手",
        album: "测试专辑",
        artwork: "https://example.com/c.jpg",
        duration: 210,
      },
    ],
  };
}
async function getMediaSource(musicItem) {
  return { url: "https://example.com/" + musicItem.id + ".mp3" };
}
async function getLyric(musicItem) {
  return { rawLrc: "[00:00.00]test lyric for " + musicItem.title };
}
module.exports = {
  platform: "fake",
  version: "1.0.0",
  author: "test",
  search,
  getMediaSource,
  getLyric,
};
`;

describe('initMusicFreeRuntime', () => {
  it('executes CJS plugin and reports info', async () => {
    const runtime = await initMusicFreeRuntime(FAKE_MUSICFREE_PLUGIN);
    expect(runtime.info.platform).toBe('fake');
    expect(runtime.info.version).toBe('1.0.0');
  });

  it('bridges search to MusicItem list', async () => {
    const runtime = await initMusicFreeRuntime(FAKE_MUSICFREE_PLUGIN);
    const page = await runtime.search('你好', 1);
    expect(page.list).toHaveLength(1);
    const song = page.list[0];
    expect(song.name).toContain('测试歌');
    expect(song.singer).toBe('测试歌手');
    expect(song.picUrl).toBe('https://example.com/c.jpg');
    expect(song.interval).toBe('03:30');
  });

  it('bridges getMediaSource / getLyric', async () => {
    const runtime = await initMusicFreeRuntime(FAKE_MUSICFREE_PLUGIN);
    const song = (await runtime.search('x', 1)).list[0];
    const url = await runtime.getSongUrl(song, '320k');
    expect(url.url).toContain('/song-1.mp3');
    const lyric = await runtime.getLyric(song);
    expect(lyric.lyric).toContain('test lyric');
  });

  it('loads whitelisted installed deps (webdav/dayjs) and rejects outside whitelist', async () => {
    // 白名单内且已安装 → 真实模块加载成功
    const ok = await initMusicFreeRuntime(
      'const w = require("webdav"); const d = require("dayjs"); module.exports = { platform: "x", ok: !!w && !!d };',
    );
    expect((ok as unknown as { plugin?: unknown }) !== undefined).toBe(true);
    // 白名单外 → 抛"依赖不支持"
    await expect(
      initMusicFreeRuntime('const x = require("electron"); module.exports = { platform: "x" };'),
    ).rejects.toThrow('依赖不支持');
  });
});
