<template>
  <!-- 侧边栏导航项形态：麦克风按钮（录音中呼吸高亮） -->
  <div v-focusable="{ id: 'nav-voice' }" class="tv-nav-item" :class="[{ 'is-listening': listening }]" @click="toggle">
    <t-icon :name="listening ? 'pause-circle' : 'audio'" />
    <span>{{ listening ? t('pages.ktv.voice.listening') : t('pages.ktv.voice.title') }}</span>
  </div>

  <!-- 语音结果浮层：意图命中 → 直接执行提示；unknown → 确认列表兜底 -->
  <div v-if="showPanel" class="tv-overlay">
    <div class="tv-overlay__panel tv-import-panel">
      <div class="tv-subtitle">{{ t('pages.ktv.voice.title') }}</div>

      <template v-if="intent && intent.kind !== 'unknown'">
        <div class="tv-voice-result">
          <t-icon name="check-circle" />
          <span>{{ intentLabel(intent, t) }}</span>
        </div>
        <div v-if="intent.raw" class="tv-voice-raw">"{{ intent.raw }}"</div>
      </template>

      <template v-else>
        <div class="tv-voice-raw">"{{ transcript }}"</div>
        <div v-if="candidates.length" class="tv-import-list">
          <div
            v-for="(c, idx) in candidates"
            :key="c.id"
            v-focusable="{ id: `voice-c-${idx}` }"
            class="tv-source-item"
            @click="playCandidate(c)"
          >
            <t-icon name="play-circle" />
            <span>{{ c.title }} - {{ c.artist }}</span>
          </div>
        </div>
        <div v-else class="tv-empty">{{ t('pages.ktv.voice.noMatch') }}</div>
      </template>

      <div class="tv-dir-actions">
        <div v-focusable="{ id: 'voice-close' }" class="tv-chip is-primary" @click="closePanel">
          <t-icon name="close" />
          <span>{{ t('common.close') }}</span>
        </div>
      </div>
    </div>
  </div>

  <!-- 错误/状态提示 -->
  <div v-if="voiceMsg" class="tv-voice-toast">{{ voiceMsg }}</div>
</template>
<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { fetchKtvSongs } from '@/api/ktv';
import { bridge } from '@/utils/bridge';
import type { IVoiceIntent } from '@/utils/voiceIntent';
import { intentLabel, parseVoiceIntent } from '@/utils/voiceIntent';

/**
 * TV 语音遥控：工具栏麦克风按钮 → 按住说话（MediaRecorder 16k wav）→
 * whisper 本地转写 → 意图解析（播放/暂停/音量/搜索…）→ 直接执行；
 * unknown 时用识别文本搜曲库出确认列表（焦点兜底手选播放）。
 */
const router = useRouter();
const { t } = useI18n();

const listening = ref(false);
const showPanel = ref(false);
const intent = ref<IVoiceIntent | null>(null);
const transcript = ref('');
const voiceMsg = ref('');
/** unknown 兜底：曲库候选列表 */
const candidates = ref<Array<{ id: string; title: string; artist: string }>>([]);

let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let stream: MediaStream | null = null;

const startListening = async (): Promise<void> => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, sampleRate: 16000, echoCancellation: true, noiseSuppression: true },
    });
    chunks = [];
    recorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => void finishRecording();
    recorder.start();
    listening.value = true;
  } catch (error) {
    voiceMsg.value = `${t('pages.ktv.voice.micError')}: ${(error as Error).message}`;
    window.setTimeout(() => (voiceMsg.value = ''), 3000);
  }
};

const stopListening = (): void => {
  recorder?.stop();
  listening.value = false;
};

const toggle = (): void => {
  if (listening.value) {
    stopListening();
  } else {
    void startListening();
  }
};

/** 录音结束：webm → 解码重采样 16k wav → IPC 转写 → 意图分发 */
const finishRecording = async (): Promise<void> => {
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  if (!chunks.length) return;

  try {
    const blob = new Blob(chunks, { type: 'audio/webm' });
    const wav = await toWav16k(blob);
    const wavBuffer = await wav.arrayBuffer();
    transcript.value = String((await bridge.voiceTranscribe(wavBuffer)) ?? '').trim();
    if (!transcript.value) {
      voiceMsg.value = t('pages.ktv.voice.noSpeech');
      window.setTimeout(() => (voiceMsg.value = ''), 3000);
      return;
    }
    const parsed = parseVoiceIntent(transcript.value);
    intent.value = parsed;

    if (parsed.kind === 'unknown') {
      // 兜底：识别文本搜本地曲库（经既有 KTV 搜索接口），出确认列表
      candidates.value = await searchLibrary(parsed.raw);
      showPanel.value = true;
      return;
    }
    await executeIntent(parsed);
    showPanel.value = parsed.kind === 'play' && !!parsed.query; // 播放有确认列表，其余直接执行后自动关
    if (!showPanel.value) {
      voiceMsg.value = intentLabel(parsed, t);
      window.setTimeout(() => (voiceMsg.value = ''), 2000);
    }
  } catch (error) {
    voiceMsg.value = `${t('common.error')}: ${(error as Error).message}`;
    window.setTimeout(() => (voiceMsg.value = ''), 3000);
  }
};

/** 意图执行：播放/搜索走曲库跳转，播放控制走自定义事件（Player 页监听） */
const executeIntent = async (parsed: IVoiceIntent): Promise<void> => {
  switch (parsed.kind) {
    case 'play': {
      const list = await searchLibrary(parsed.query ?? '');
      candidates.value = list;
      if (list.length === 1) {
        void playCandidate(list[0]!);
      }
      break;
    }
    case 'search': {
      if (parsed.query) router.push({ path: '/tv/film/list', query: { kw: parsed.query } });
      break;
    }
    case 'home':
      router.push('/tv');
      break;
    default:
      // pause/resume/volume/mute/fullscreen/back：派发给全局（Player 页/TvLayout 监听）
      window.dispatchEvent(new CustomEvent('tv-voice-intent', { detail: parsed }));
      break;
  }
};

const playCandidate = (song: { id: string; title: string; artist: string }): void => {
  window.dispatchEvent(new CustomEvent('tv-voice-play-song', { detail: song }));
  closePanel();
};

const closePanel = (): void => {
  showPanel.value = false;
  intent.value = null;
  candidates.value = [];
};

/** 本地曲库搜索（KTV songs 接口），供播放意图与 unknown 兜底 */
const searchLibrary = async (kw: string): Promise<Array<{ id: string; title: string; artist: string }>> => {
  if (!kw) return [];
  try {
    const resp = await fetchKtvSongs({ kw, pageSize: 8 });
    return (resp?.data?.list ?? []).map((s: { id: string; title?: string; artist?: string }) => ({
      id: s.id,
      title: s.title ?? '',
      artist: s.artist ?? '',
    }));
  } catch {
    return [];
  }
};

/** webm → 16k 单声道 PCM wav（AudioContext 解码 + OfflineAudioContext 重采样） */
const toWav16k = async (blob: Blob): Promise<Blob> => {
  const arrayBuffer = await blob.arrayBuffer();
  const ctx = new AudioContext();
  const decoded = await ctx.decodeAudioData(arrayBuffer);
  await ctx.close();

  const TARGET = 16000;
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * TARGET), TARGET);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  const rendered = await offline.startRendering();

  // PCM16 wav 打包
  const pcm = rendered.getChannelData(0);
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, TARGET, true);
  view.setUint32(28, TARGET * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]!));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([view], { type: 'audio/wav' });
};

onBeforeUnmount(() => {
  stopListening();
});
</script>
