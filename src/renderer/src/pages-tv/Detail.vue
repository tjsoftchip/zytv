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
        <div v-focusable="{ id: 'btn-play' }" class="tv-btn-play" @click="playFirst">
          <t-icon name="play" />
          <span>{{ t('common.playAll') }}</span>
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
import { buildPlayQuery } from '@/tv/play';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const tvStore = getTvStore();

interface Episode {
  text: string;
  link: string;
}

const info = ref<Record<string, string>>({});
const flagList = ref<string[]>([]);
const episodesByFlag = ref<Record<string, Episode[]>>({});
const activeFlag = ref('');
const reverseOrder = ref(false);
const activeGroup = ref(0);

const vodId = ref('');
const score = computed(() => {
  const s = Number(info.value.vod_score || '0');
  return s > 0 ? s.toFixed(1) : '';
});
const year = computed(() => info.value.vod_year || '-');

const currentEpisodes = computed<Episode[]>(() => {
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
    const start = reverseOrder.value ? total - i - size + 1 : i + 1;
    const end = reverseOrder.value ? Math.max(total - i, 1) : Math.min(i + size, total);
    const label = reverseOrder.value ? `${start}-${end}` : `${i + 1}-${Math.min(i + size, total)}`;
    groups.push({ start: i, end: Math.min(i + size, total), label });
  }
  return groups;
});

const currentGroupEpisodes = computed<Episode[]>(() => {
  const g = groupList.value[activeGroup.value];
  if (!g) return currentEpisodes.value;
  return currentEpisodes.value.slice(g.start, g.end);
});

const currentKey = computed(() => {
  const key = tvStore.lastPlayed[vodId.value];
  if (!key) return '';
  const index = currentEpisodes.value.findIndex((ep) => epKey(ep) === key);
  return index >= 0 ? key : '';
});

const epKey = (ep: Episode): string => `${ep.text}$${ep.link}`;

const goBack = (): void => {
  router.back();
};

const switchFlag = (flag: string): void => {
  activeFlag.value = flag;
  activeGroup.value = 0;
};

const play = (episode: Episode): void => {
  const index = currentEpisodes.value.findIndex((ep) => epKey(ep) === epKey(episode));
  tvStore.markPlayed(vodId.value, epKey(episode));
  const session = {
    uuid: tvStore.uuid,
    flag: activeFlag.value,
    flagList: flagList.value,
    episodesByFlag: episodesByFlag.value,
    index: Math.max(index, 0),
    name: info.value.vod_name || '',
    type: 'film' as const,
    reverse: reverseOrder.value,
    vodId: vodId.value,
  };
  router.push(`/tv/player?data=${buildPlayQuery(session)}`);
};

const playFirst = (): void => {
  const first = currentEpisodes.value[0];
  if (first) play(first);
};

const playEpisode = (ep: Episode): void => {
  play(ep);
};

onMounted(async () => {
  const id = route.query.id as string;
  vodId.value = id;
  await tvStore.ensureSites();
  const uuid = (route.query.uuid as string) || tvStore.uuid;
  if (!id) return;

  try {
    const resp = await fetchCmsDetail({ uuid, ids: id });
    const data = resp?.list?.[0] ?? resp?.data ?? {};
    info.value = data;
    const episodes = (data.vod_episode ?? {}) as Record<string, Episode[]>;
    const flags = Object.keys(episodes);
    if (!flags.length) {
      // 兼容无 vod_episode 的源：回退解析 vod_play_url
      const raw = data.vod_play_url ?? '';
      const fallback = raw
        .split('#')
        .filter(Boolean)
        .map((item: string) => {
          const [text, link] = item.split('$');
          return { text: text || '正片', link: link || '' };
        });
      const fallbackFlag = data.vod_play_from?.split('$$$')[0] || '线路1';
      episodesByFlag.value = { [fallbackFlag]: fallback };
      flagList.value = [fallbackFlag];
    } else {
      episodesByFlag.value = episodes;
      flagList.value = flags;
    }
    activeFlag.value = flagList.value[0] ?? '';
  } catch {
    info.value = {};
  }

  requestAnimationFrame(() => {
    focusTo('btn-play');
  });
});
</script>
