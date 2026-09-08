<template>
  <div class="library view-container">
    <div class="content">
      <div class="header">
        <div class="left-op-container">
          <t-select
            v-model="active.siteId"
            class="site-select"
            :placeholder="$t('pages.library.selectSite')"
            :options="siteOptions"
            clearable
            @change="onSiteChange"
          />
          <t-input
            v-model="active.dir"
            class="dir-input"
            :placeholder="$t('pages.library.dirPlaceholder')"
            @enter="handleScan"
          >
            <template #suffix-icon>
              <folder-icon @click="handleSelectDir" />
            </template>
          </t-input>
          <t-button :loading="active.scanning" :disabled="!active.dir" @click="handleScan">
            {{ $t('pages.library.scan') }}
          </t-button>
          <t-checkbox v-model="active.force">{{ $t('pages.library.forceRescan') }}</t-checkbox>
        </div>
        <div class="right-op-container">
          <t-input v-model="searchValue" class="search-input" :placeholder="$t('common.search')" @enter="handleSearch">
            <template #suffix-icon>
              <search-icon />
            </template>
          </t-input>
          <t-button variant="outline" shape="square" @click="handleSearch">
            <template #icon><search-icon /></template>
          </t-button>
          <t-popconfirm :content="$t('common.popup.delete')" theme="danger" @confirm="handleClearAll">
            <t-button variant="outline" theme="danger" shape="square">
              <template #icon><delete-icon /></template>
            </t-button>
          </t-popconfirm>
        </div>
      </div>

      <div id="back-top" class="container">
        <div class="content-wrapper">
          <t-row :gutter="[16, 4]" :style="{ marginLeft: '-8px', marginRight: '-8px' }">
            <t-col
              v-for="item in mediaList"
              :key="item.id"
              :md="3"
              :xl="2"
              :xxl="1"
              class="card"
              @click="playEvent(item)"
            >
              <div class="card-main">
                <div v-if="item.score" class="card-tag card-tag-mask">
                  <span class="card-tag-text txthide txthide1">{{ item.score }}</span>
                </div>
                <t-popconfirm :content="$t('common.popup.delete')" theme="danger" @confirm="handleRemoveItem(item.id)">
                  <div class="card-tag card-tag-close" @click.stop>
                    <delete-icon class="t-icon t-icon-delete" />
                  </div>
                </t-popconfirm>
                <div class="card-tag card-tag-close" @click.stop="handleRescrapeItem(item)">
                  <t-icon name="refresh" />
                </div>
                <div v-if="item.kind === 'tv'" class="card-tag card-tag-kind">{{ t('pages.library.tvKind') }}</div>
                <div class="card-main-item">
                  <img v-if="item.poster" :src="proxyPoster(item.poster)" :alt="item.name" loading="lazy" />
                  <t-icon v-else name="image" class="card-main-placeholder" />
                  <div v-if="item.kind === 'tv' && item.episodeCount" class="summary">
                    <span class="summary-text">{{
                      t('pages.library.episodeCount', { count: item.episodeCount })
                    }}</span>
                  </div>
                  <div v-else-if="item.type" class="summary">
                    <span class="summary-text">{{ item.type }}</span>
                  </div>
                </div>
              </div>
              <div class="card-footer">
                <p class="card-footer-title txthide txthide1">{{ item.name }}</p>
                <p class="card-footer-desc txthide txthide1">
                  {{ item.year ? item.year : '' }}
                </p>
              </div>
            </t-col>
          </t-row>

          <t-empty v-if="!active.loading && mediaList.length === 0" class="empty" />
        </div>
      </div>
    </div>

    <t-loading :attach="`.${attachContent}`" size="medium" :loading="active.loading" />
  </div>
</template>
<script setup lang="ts">
import { PREFIX_API } from '@shared/config/env';
import { SITE_TYPE } from '@shared/config/film';
import { isArray, isArrayEmpty, isNil, isObject, isObjectEmpty } from '@shared/modules/validate';
import type { IModels } from '@shared/types/db';
import { DeleteIcon, FolderIcon, SearchIcon } from 'tdesign-icons-vue-next';
import { MessagePlugin } from 'tdesign-vue-next';
import { computed, onActivated, onMounted, ref } from 'vue';

import {
  delMedia,
  fetchCmsDetail,
  fetchMediaDetail,
  fetchMediaPage,
  fetchSiteActive,
  scanMedia,
  scrapeMedia,
} from '@/api/film';
import { emitterChannel, emitterSource } from '@/config/emitterChannel';
import { attachContent } from '@/config/global';
import { t } from '@/locales';
import { usePlayerStore } from '@/store';
import { bridge } from '@/utils/bridge';
import emitter from '@/utils/emitter';

const storePlayer = usePlayerStore();

/** 豆瓣等图床带 Referer 反盗链，海报统一经主进程图片代理转发 */
const proxyPoster = (url?: string | null): string => {
  if (!url || !/^https?:\/\//.test(url)) return url || '';
  return `${PREFIX_API}/v1/file/image?url=${encodeURIComponent(url)}`;
};

const T5_TYPES: Array<number> = [SITE_TYPE.T5_LOCAL, SITE_TYPE.T5_WEBDAV, SITE_TYPE.T5_SMB];

const active = ref({
  siteId: '',
  dir: '',
  scanning: false,
  loading: false,
  force: false,
});

const siteList = ref<IModels['site'][]>([]);
/** 媒体库列表行：DB media + page 接口附加字段（tv 行集数） */
type LibraryMediaItem = IModels['media'] & { episodeCount?: number; episodes?: IModels['media'][] };
const mediaList = ref<LibraryMediaItem[]>([]);
const searchValue = ref('');
const pagination = ref({
  total: 0,
  pageSize: 30,
  current: 1,
});

const siteOptions = computed(() => siteList.value.map((site) => ({ label: site.name, value: site.id })));

onMounted(() => setup());

onActivated(() => {
  emitter.off(emitterChannel.REFRESH_FILM_CONFIG, reloadConfig);
  emitter.on(emitterChannel.REFRESH_FILM_CONFIG, reloadConfig);
});

const setup = async () => {
  await fetchSiteConfig();
  await fetchTable();
};

const reloadConfig = async ({ data: eventData }) => {
  const { source } = eventData;
  if (source === emitterSource.SETTING_TABLE) return;
  await fetchSiteConfig();
};

const fetchSiteConfig = async () => {
  try {
    const resp = await fetchSiteActive();
    if (isArray(resp?.list) && !isArrayEmpty(resp.list)) {
      siteList.value = resp.list.filter((site: IModels['site']) => T5_TYPES.includes(site.type));
    } else {
      siteList.value = [];
    }
  } catch (error) {
    console.error('Failed to fetch site config:', error);
    siteList.value = [];
  }
};

const fetchTable = async () => {
  try {
    active.value.loading = true;

    const resp = await fetchMediaPage({
      pageNum: pagination.value.current,
      pageSize: pagination.value.pageSize,
      kw: searchValue.value,
    });

    if (isArray(resp?.list)) mediaList.value = resp.list;
    if (resp?.total) pagination.value.total = resp.total;
  } catch (error) {
    console.error('Failed to fetch media page:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    active.value.loading = false;
  }
};

const onSiteChange = (value: string) => {
  active.value.siteId = value ?? '';
  fetchTable();
};

const handleSelectDir = async () => {
  const dir = await bridge.selectFolderDialog({});
  if (dir) active.value.dir = dir;
};

const handleScan = async () => {
  if (!active.value.dir) {
    MessagePlugin.warning(t('pages.library.scanRequire'));
    return;
  }

  try {
    active.value.scanning = true;
    const resp = await scanMedia({
      siteId: active.value.siteId || undefined,
      dir: active.value.dir,
      force: active.value.force,
    });
    MessagePlugin.success(`${t('pages.library.scanDone')}: ${resp?.scraped ?? 0} / ${resp?.total ?? 0}`);
    await fetchTable();
  } catch (error) {
    console.error('Failed to scan media:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    active.value.scanning = false;
  }
};

const handleSearch = () => {
  pagination.value.current = 1;
  fetchTable();
};

const handleRemoveItem = async (id: string) => {
  try {
    await delMedia({ id: [id] });
    MessagePlugin.success(t('common.success'));
    await fetchTable();
  } catch (error) {
    console.error('Failed to remove media:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

/** 单条重新刮削：force 删除旧 nfo 后重新豆瓣刮削 */
const handleRescrapeItem = async (item: IModels['media']) => {
  try {
    const resp = await scrapeMedia({ id: [item.id] });
    MessagePlugin.success(`${t('pages.library.rescrapeDone')}: ${resp?.scraped ?? 0} / ${resp?.failed ?? 0}`);
    await fetchTable();
  } catch (error) {
    console.error('Failed to rescrape media:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

const handleClearAll = async () => {
  try {
    await delMedia({});
    MessagePlugin.success(t('common.success'));
    await fetchTable();
  } catch (error) {
    console.error('Failed to clear media:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  }
};

const playEvent = async (item: IModels['media']) => {
  try {
    // 剧集（tv）：path 是目录，不能直链播放 —— 拉集列表构造 vod_episode 多集进播放器选集
    if (item.kind === 'tv') {
      const detail: any = await fetchMediaDetail(item.id);
      const episodes = detail?.episodes ?? [];
      if (isArrayEmpty(episodes)) {
        MessagePlugin.warning(t('pages.film.message.noDetailInfo'));
        return;
      }
      const streamList = episodes.map((ep: { path: string; name?: string }) => ({
        text: ep.name || '正片',
        link: `${PREFIX_API}/v1/file/stream?path=${encodeURIComponent(ep.path)}`,
      }));
      const info = {
        vod_id: item.id,
        vod_name: item.name,
        vod_pic: item.poster || '',
        vod_play_from: '本地文件',
        vod_episode: { 本地文件: streamList },
      };

      storePlayer.updateConfig({
        type: 'film',
        status: true,
        data: {
          info,
          extra: {
            active: { local: true },
            site: [],
          },
        },
      });

      bridge.openPlayerWindow();
      return;
    }

    const site = siteList.value.find((s) => s.id === item.siteId);

    // 无站点（本地文件直链）：直接构造可播集数并播放
    if (isNil(site) || isObjectEmpty(site)) {
      // 外置播放器（custom，如 mpv/ffplay）：本地文件直传路径——mpv 软解全格式，
      // RMVB/DTS 等 Chromium 不支持的音视频格式由此兜底；进度续播交给播放器自身
      // （mpv --watch-later）与内置窗口链路共用同一文件
      const playerType = storePlayer.player.type;
      const externalCmd = typeof storePlayer.player.external === 'string' ? storePlayer.player.external.trim() : '';
      if (playerType === 'custom' && externalCmd) {
        await bridge.callPlayer(externalCmd, item.path);
        return;
      }
      const streamUrl = `${PREFIX_API}/v1/file/stream?path=${encodeURIComponent(item.path)}`;
      const info = {
        vod_id: item.path,
        vod_name: item.name,
        vod_pic: item.poster || '',
        vod_play_from: '本地文件',
        vod_episode: { 本地文件: [{ text: '正片', link: streamUrl }] },
      };

      storePlayer.updateConfig({
        type: 'film',
        status: true,
        data: {
          info,
          extra: {
            active: { local: true },
            site: [],
          },
        },
      });

      bridge.openPlayerWindow();
      return;
    }

    active.value.loading = true;
    const resp = await fetchCmsDetail({ uuid: site.id, ids: item.path });
    if (
      !isArray(resp.list) ||
      isArrayEmpty(resp.list) ||
      !isObject(resp.list[0]?.vod_episode) ||
      isObjectEmpty(resp.list[0]?.vod_episode)
    ) {
      MessagePlugin.warning(t('pages.film.message.noDetailInfo'));
      return;
    }

    const info = {
      ...resp.list[0],
      ...(resp.list[0]?.vod_id ? {} : { vod_id: item.path }),
      ...(resp.list[0]?.vod_name ? {} : { vod_name: item.name }),
      ...(resp.list[0]?.vod_pic ? {} : { vod_pic: item.poster }),
    };

    storePlayer.updateConfig({
      type: 'film',
      status: true,
      data: {
        info,
        extra: {
          active: site,
          site: siteList.value,
        },
      },
    });

    bridge.openPlayerWindow();
  } catch (error) {
    console.error('Failed to play:', error);
    MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
  } finally {
    active.value.loading = false;
  }
};
</script>
<style lang="less" scoped>
.view-container {
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: row;
  gap: var(--td-size-4);

  .content {
    height: 100%;
    width: 100%;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: var(--td-size-4);
    overflow: hidden;
    position: relative;

    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      white-space: nowrap;
      gap: var(--td-size-4);
      padding: 0 var(--td-comp-paddingLR-s) 0 0;

      .left-op-container {
        display: flex;
        align-items: center;
        gap: var(--td-size-3);
        flex: 1;
        min-width: 0;

        .site-select {
          width: 220px;
          flex-shrink: 0;
        }

        .dir-input {
          flex: 1;
          min-width: 120px;
        }
      }

      .right-op-container {
        display: flex;
        align-items: center;
        gap: var(--td-size-3);

        .search-input {
          width: 200px;
        }
      }
    }

    .container {
      flex: 1;
      overflow-y: auto;
      padding: var(--td-comp-paddingTB-s) var(--td-comp-paddingLR-s) 0 0;

      .content-wrapper {
        .card {
          .card-main {
            position: relative;

            .card-tag {
              position: absolute;
              top: var(--td-size-2);
              z-index: 1;
              padding: var(--td-size-1) var(--td-size-3);
              border-radius: var(--td-radius-round);
              font-size: var(--td-font-size-body-small);
              line-height: var(--td-line-height-body-small);

              &.card-tag-mask {
                left: var(--td-size-2);
                color: var(--td-text-color-primary);
                background: var(--td-mask-active);
              }

              &.card-tag-close {
                right: var(--td-size-2);
                color: var(--td-text-color-primary);
                background: var(--td-mask-active);
                cursor: pointer;
              }

              &.card-tag-kind {
                left: var(--td-size-2);
                color: var(--td-text-color-anti);
                background: rgb(0 0 0 / 55%);
              }
            }

            .card-main-item {
              position: relative;
              width: 100%;
              // 与影视页(film)卡片高度一致：高 = 宽 × 1.28（film 用 padding-top: 128%）
              aspect-ratio: 25 / 32;
              display: block;
              border-radius: var(--td-radius-medium);
              overflow: hidden;
              background-color: var(--td-bg-color-container-hover);

              img {
                width: 100%;
                height: 100%;
                display: block;
                object-fit: cover;
              }

              .card-main-placeholder {
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                font-size: 48px;
                color: var(--td-text-color-placeholder);
              }
            }

            .summary {
              position: absolute;
              bottom: 0;
              left: 0;
              width: 100%;
              padding: var(--td-comp-paddingLR-xs);
              background: linear-gradient(transparent, rgb(0 0 0 / 60%));
              box-sizing: border-box;

              .summary-text {
                color: var(--td-text-color-anti);
                font-size: var(--td-font-size-body-small);
              }
            }
          }

          .card-footer {
            margin-top: var(--td-size-2);
            text-align: center;

            .card-footer-title {
              margin: 0;
              font-size: var(--td-font-size-body-medium);
              line-height: var(--td-line-height-body-medium);
            }

            .card-footer-desc {
              margin: var(--td-size-1) 0 0;
              font-size: var(--td-font-size-body-small);
              color: var(--td-text-color-placeholder);
              line-height: var(--td-line-height-body-small);
            }
          }
        }
      }
    }

    .empty {
      margin-top: 20vh;
    }
  }
}
</style>
