<template>
  <div class="tv-detail">
    <div class="tv-detail__poster">
      <img v-if="info.vod_pic" :src="info.vod_pic" :alt="info.vod_name" />
      <t-icon v-else name="image" style="font-size: 72px; color: var(--tv-text-secondary)" />
    </div>

    <div class="tv-detail__info">
      <div class="tv-detail__name">
        {{ info.vod_name }}
        <span v-if="score" class="tv-detail__score">{{ score }}</span>
      </div>

      <div class="tv-detail__meta">
        <div>
          <t-icon name="calendar" />{{ year }}
          <template v-if="info.vod_area"> · {{ info.vod_area }}</template>
          <template v-if="info.vod_class"> · {{ info.vod_class }}</template>
        </div>
        <div v-if="info.vod_state || info.vod_lang || info.vod_remarks">
          <t-icon name="info-circle" />{{
            [info.vod_state, info.vod_lang, info.vod_remarks].filter(Boolean).join(' · ')
          }}
        </div>
        <div v-if="info.vod_director">
          <t-icon name="user" />{{ t('player.film.info.director') }}：{{ info.vod_director }}
        </div>
        <div v-if="info.vod_actor"><t-icon name="user-1" />{{ t('player.film.info.actor') }}：{{ info.vod_actor }}</div>
      </div>

      <div v-if="info.vod_content" class="tv-detail__brief">{{ info.vod_content }}</div>

      <div class="tv-detail__actions">
        <div v-focusable="{ id: 'btn-play' }" class="tv-btn-play" @click="playPrimary">
          <t-icon name="play" />
          <span>{{ primaryLabel }}</span>
        </div>
        <div v-focusable="{ id: 'btn-reverse' }" class="tv-chip" @click="reverseOrder = !reverseOrder">
          <t-icon name="sort" />
          <span>{{ reverseOrder ? t('common.reverseOn') : t('common.reverseOff') }}</span>
        </div>
        <!-- 追剧订阅：CMS 剧集才可订阅（媒体库本地条目无 siteSource 不订阅） -->
        <div
          v-if="!libraryEntry && info.vod_id"
          v-focusable="{ id: 'btn-subscribe' }"
          class="tv-chip"
          :class="[{ 'is-active': subscribed }]"
          @click="toggleSubscribe"
        >
          <t-icon :name="subscribed ? 'check-circle' : 'plus'" />
          <span>{{ subscribed ? t('common.subscribed') : t('common.subscribe') }}</span>
        </div>
        <div v-focusable="{ id: 'btn-back' }" class="tv-chip" @click="goBack">
          <t-icon name="chevron-left" />
          <span>{{ t('common.back') }}</span>
        </div>
      </div>

      <div class="tv-chipbar">
        <div
          v-for="(flag, fIdx) in flagList"
          :key="flag"
          v-focusable="{ id: `flag-${fIdx}` }"
          class="tv-chip"
          :class="[{ 'is-active': flag === activeFlag }]"
          @click="switchFlag(flag)"
        >
          {{ flag }}
        </div>
      </div>

      <div v-if="groupList.length > 1" class="tv-chipbar">
        <div
          v-for="(g, gIdx) in groupList"
          :key="g.start"
          v-focusable="{ id: `grp-${gIdx}` }"
          class="tv-chip"
          :class="[{ 'is-active': gIdx === activeGroup }]"
          @click="activeGroup = gIdx"
        >
          {{ g.label }}
        </div>
      </div>

      <div class="tv-episodes">
        <div
          v-for="(ep, eIdx) in currentGroupEpisodes"
          :key="epKey(ep)"
          v-focusable="{ id: `ep-${eIdx}` }"
          class="tv-ep"
          :class="[{ 'is-current': epKey(ep) === currentKey }]"
          @click="playEpisode(ep)"
        >
          {{ ep.text }}
        </div>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { PREFIX_API } from '@shared/config/env';
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import { fetchCmsDetail, fetchMediaDetail } from '@/api/film';
import { addSubscribe, findSubscribe, removeSubscribe } from '@/api/moment';
import { getTvStore } from '@/store';
import { focusTo } from '@/tv/keymap';
import type { PlaySessionEpisode } from '@/tv/play';
import { buildPlayQuery } from '@/tv/play';

/** 豆瓣等图床带 Referer 反盗链，海报统一经主进程图片代理转发 */
const proxyPoster = (url?: string | null): string => {
  if (!url || !/^https?:\/\//.test(url)) return url || '';
  return `${PREFIX_API}/v1/file/image?url=${encodeURIComponent(url)}`;
};

/** 取路径最后一段（含扩展名）作为标题兜底 */
const basenameOf = (filePath: string): string => filePath.split(/[\\/]/).pop() || filePath;

const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const tvStore = getTvStore();

const info = ref<Record<string, string>>({});
const flagList = ref<string[]>([]);
const episodesByFlag = ref<Record<string, PlaySessionEpisode[]>>({});
const activeFlag = ref('');
const reverseOrder = ref(false);
const activeGroup = ref(0);
/** 续播目标集（text$link，来自历史记录或本机上次播放），空串表示无记忆 */
const resumeKey = ref('');

const vodId = ref('');

/** 追剧订阅态（仅 CMS 剧集；媒体库本地条目不订阅） */
const subscribed = ref(false);

const refreshSubscribed = async (): Promise<void> => {
  if (libraryEntry.value || !vodId.value || !detailUuid.value) return;
  try {
    const resp = await findSubscribe({ siteSource: detailUuid.value, videoId: vodId.value });
    subscribed.value = !!(resp?.data?.id ?? resp?.id);
  } catch {
    subscribed.value = false;
  }
};

const toggleSubscribe = async (): Promise<void> => {
  if (!vodId.value || !detailUuid.value) return;
  try {
    if (subscribed.value) {
      await removeSubscribe({ siteSource: detailUuid.value, videoId: vodId.value });
      subscribed.value = false;
    } else {
      await addSubscribe({
        videoId: vodId.value,
        siteSource: detailUuid.value,
        videoName: info.value.vod_name || null,
        videoImage: info.value.vod_pic || null,
        totalIndex: currentEpisodes.value.length || 0,
      });
      subscribed.value = true;
    }
  } catch {
    // 订阅操作失败静默
  }
};
/** 加载详情所用的站点 uuid（与播放会话保持一致；历史进入时站点可能不是当前活跃站点） */
const detailUuid = ref('');
/** 媒体库（from=library）本地直链条目：播放会话必须 uuid=''（本地文件不经 CMS play 解析） */
const libraryEntry = ref(false);
const score = computed(() => {
  const s = Number(info.value.vod_score || '0');
  return s > 0 ? s.toFixed(1) : '';
});
const year = computed(() => info.value.vod_year || '-');

const currentEpisodes = computed<PlaySessionEpisode[]>(() => {
  const list = episodesByFlag.value[activeFlag.value] || [];
  return reverseOrder.value ? [...list].reverse() : list;
});

const groupSize = computed(() => {
  const total = currentEpisodes.value.length;
  if (total > 2500) return 300;
  if (total > 1500) return 200;
  if (total > 1000) return 150;
  if (total > 500) return 100;
  if (total > 300) return 50;
  if (total > 100) return 30;
  return 20;
});

const groupList = computed(() => {
  const total = currentEpisodes.value.length;
  const size = groupSize.value;
  const groups: Array<{ start: number; end: number; label: string }> = [];
  for (let i = 0; i < total; i += size) {
    // end 为切片右边界（不含）；倒序时 label 标注原始集号区间，末组不足 size 从 1 起算
    const end = Math.min(i + size, total);
    const label = reverseOrder.value ? `${Math.max(total - end + 1, 1)}-${Math.max(total - i, 1)}` : `${i + 1}-${end}`;
    groups.push({ start: i, end, label });
  }
  return groups;
});

const currentGroupEpisodes = computed<PlaySessionEpisode[]>(() => {
  const g = groupList.value[activeGroup.value];
  if (!g) return currentEpisodes.value;
  return currentEpisodes.value.slice(g.start, g.end);
});

const currentKey = computed(() => {
  const key = resumeKey.value || tvStore.lastPlayed[vodId.value];
  if (!key) return '';
  const index = currentEpisodes.value.findIndex((ep) => epKey(ep) === key);
  return index >= 0 ? key : '';
});

/** 主按钮：有记忆选集时为继续播放，否则播放全部 */
const primaryLabel = computed(() => (currentKey.value ? t('common.continuePlay') : t('common.playAll')));

const epKey = (ep: PlaySessionEpisode): string => `${ep.text}$${ep.link}`;

const goBack = (): void => {
  router.back();
};

const switchFlag = (flag: string): void => {
  activeFlag.value = flag;
  activeGroup.value = 0;
};

const play = (episode: PlaySessionEpisode): void => {
  const index = currentEpisodes.value.findIndex((ep) => epKey(ep) === epKey(episode));
  tvStore.markPlayed(vodId.value, epKey(episode));
  const session = {
    // 媒体库本地直链：uuid 置空，TV 播放器把 link 当直连 URL 播放（不走站点 CMS play）
    uuid: libraryEntry.value ? '' : detailUuid.value || tvStore.uuid,
    flag: activeFlag.value,
    flagList: flagList.value,
    episodesByFlag: episodesByFlag.value,
    index: Math.max(index, 0),
    name: info.value.vod_name || '',
    type: 'film' as const,
    reverse: reverseOrder.value,
    vodId: vodId.value,
    pic: info.value.vod_pic || '',
    // 本地媒体库直链会话标记（Player 据此放行历史写入/时间点断点续播）
    local: libraryEntry.value,
  };
  router.push(`/tv/player?data=${buildPlayQuery(session)}`);
};

/** 主按钮：有记忆选集则续播该集，否则从第一集播起 */
const playPrimary = (): void => {
  const key = currentKey.value;
  if (key) {
    const target = currentEpisodes.value.find((ep) => epKey(ep) === key);
    if (target) {
      play(target);
      return;
    }
  }
  playFirst();
};

const playFirst = (): void => {
  const first = currentEpisodes.value[0];
  if (first) play(first);
};

const playEpisode = (ep: PlaySessionEpisode): void => {
  play(ep);
};

/**
 * 解析续播目标：优先历史记录携带的选集（index/site 参数），其次本机上次播放记忆。
 * 命中时把线路切换到目标集所在 flag 并记录 resumeKey（供主按钮"继续播放"），
 * 仅负责定位；是否自动跳转由调用方决定（仅历史入口自动续播）。
 */
const resolveResumeTarget = (): boolean => {
  const candidate = (route.query.index as string) || tvStore.lastPlayed[vodId.value] || '';
  if (!candidate) return false;

  const site = route.query.site as string;
  // 线路优先级：参数指定且命中 > 遍历所有线路定位目标集
  const candidates = site && episodesByFlag.value[site] ? [site, ...flagList.value] : flagList.value;
  for (const flag of candidates) {
    if (episodesByFlag.value[flag]?.some((ep) => epKey(ep) === candidate)) {
      activeFlag.value = flag;
      activeGroup.value = 0;
      resumeKey.value = candidate;
      return true;
    }
  }
  return false;
};

onMounted(async () => {
  const id = route.query.id as string;
  vodId.value = id;
  await tvStore.ensureSites();
  const uuid = (route.query.uuid as string) || tvStore.uuid;
  detailUuid.value = uuid;
  if (!id) {
    // 无效入口（缺 id）：聚焦返回键，保证遥控器仍可操作
    requestAnimationFrame(() => {
      focusTo('btn-back');
    });
    return;
  }

  try {
    // 媒体库（from=library）：id 是 tbl_media 的 DB 主键，不是文件路径，
    // 不能直接当 CMS vod_id 请求；先取 DB 记录（含真实文件路径），
    // 用本地文件直链构造可播集，避免 T5Local 对 DB id stat 失败返回空。
    if (route.query.from === 'library') {
      // 媒体库条目：会话 uuid 置空（本地直链不经 CMS play 解析）
      libraryEntry.value = true;
      detailUuid.value = '';
      const media: any = await fetchMediaDetail(id);
      const filePath = String(media?.path ?? '');
      if (!filePath) {
        throw new Error('media path not found');
      }
      const fallbackFlag = '本地文件';
      info.value = {
        vod_id: id,
        vod_name: media?.name || basenameOf(filePath),
        vod_pic: proxyPoster(media?.poster),
        vod_year: String(media?.year ?? ''),
        vod_score: media?.score ? String(media.score) : '0.0',
        vod_actor: media?.actor ?? '',
        vod_director: media?.director ?? '',
        vod_content: media?.content ?? '',
        vod_remarks: media?.type ?? '',
        vod_play_from: fallbackFlag,
      };

      // 剧集（tv）：detail 已携带按 epIndex 排序的 episodes，每集 = 一个本地文件直链
      if (media?.kind === 'tv' && Array.isArray(media.episodes) && media.episodes.length > 0) {
        episodesByFlag.value = {
          [fallbackFlag]: media.episodes.map((ep: { path: string; name?: string }) => ({
            text: ep?.name || t('common.featureFilm') || '正片',
            link: `${PREFIX_API}/v1/file/stream?path=${encodeURIComponent(ep.path)}`,
          })),
        };
      } else {
        // 电影（movie）：单文件直链播放
        episodesByFlag.value = {
          [fallbackFlag]: [
            {
              text: t('common.featureFilm') || '正片',
              link: `${PREFIX_API}/v1/file/stream?path=${encodeURIComponent(filePath)}`,
            },
          ],
        };
      }
      flagList.value = [fallbackFlag];
      activeFlag.value = fallbackFlag;
      requestAnimationFrame(() => focusTo('btn-play'));
      return;
    }

    const resp = await fetchCmsDetail({ uuid, ids: id });
    const data = resp?.list?.[0] ?? resp?.data ?? {};
    info.value = data;
    const episodes = (data.vod_episode ?? {}) as Record<string, PlaySessionEpisode[]>;
    const flags = Object.keys(episodes);
    if (!flags.length) {
      // 兼容无 vod_episode 的源：回退解析 vod_play_url
      const raw = data.vod_play_url ?? '';
      const fallback = raw
        .split('#')
        .filter(Boolean)
        .map((item: string) => {
          const [text, link] = item.split('$');
          return { text: text || t('common.featureFilm'), link: link || '' };
        });
      const fallbackFlag = data.vod_play_from?.split('$$$')[0] || `${t('common.line')}1`;
      episodesByFlag.value = { [fallbackFlag]: fallback };
      flagList.value = [fallbackFlag];
    } else {
      episodesByFlag.value = episodes;
      flagList.value = flags;
    }
    activeFlag.value = flagList.value[0] ?? '';
    // 仅历史入口（from=history）自动续播并直接进播放器；
    // 普通进入只定位记忆选集（主按钮显示"继续播放"由用户手动触发），
    // 避免播放器返回详情页时被再次自动弹进播放器形成死循环。
    if (resolveResumeTarget() && route.query.from === 'history') {
      // 先用 replace 摘掉续播参数：从播放器返回详情页时不会再次自动跳转。
      // 必须 await：vue-router 中新导航会取消进行中的旧导航，
      // 不等 replace 完成就 push 播放页会把 replace 取消掉，
      // 历史栈里残留 from=history 导致返回时再次自动续播。
      const rest = { ...route.query };
      delete rest.from;
      delete rest.index;
      delete rest.site;
      await router.replace({ query: rest });
      const target = currentEpisodes.value.find((ep) => epKey(ep) === resumeKey.value);
      if (target) {
        play(target);
        return;
      }
    }
  } catch {
    info.value = {};
  }

  void refreshSubscribed();
  requestAnimationFrame(() => {
    focusTo('btn-play');
  });
});
</script>
