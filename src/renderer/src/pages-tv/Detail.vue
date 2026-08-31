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
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import { fetchCmsDetail } from '@/api/film';
import { getTvStore } from '@/store';
import { focusTo } from '@/tv/keymap';
import type { PlaySessionEpisode } from '@/tv/play';
import { buildPlayQuery } from '@/tv/play';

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
/** 加载详情所用的站点 uuid（与播放会话保持一致；历史进入时站点可能不是当前活跃站点） */
const detailUuid = ref('');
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
    uuid: detailUuid.value || tvStore.uuid,
    flag: activeFlag.value,
    flagList: flagList.value,
    episodesByFlag: episodesByFlag.value,
    index: Math.max(index, 0),
    name: info.value.vod_name || '',
    type: 'film' as const,
    reverse: reverseOrder.value,
    vodId: vodId.value,
    pic: info.value.vod_pic || '',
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

  requestAnimationFrame(() => {
    focusTo('btn-play');
  });
});
</script>
