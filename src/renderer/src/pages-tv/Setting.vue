<template>
  <div class="tv-setting">
    <h1 class="tv-title">
      {{ t('nav.setting') }}
      <div v-focusable="{ id: 'btn-back' }" class="tv-chip" style="margin-left: var(--tv-spacing-lg)" @click="goBack">
        <t-icon name="chevron-left" />
        <span>{{ t('common.back') }}</span>
      </div>
    </h1>

    <!-- 观影网址提示：同一局域网浏览器访问 -->
    <div v-if="webUrl" class="tv-setting-tip">
      <t-icon name="internet" />
      <span>{{ t('pages.setting.tv.web.tip', [webUrl]) }}</span>
      <img v-if="qrWeb" :src="qrWeb" class="tv-setting-tip__qr" alt="QR" />
    </div>

    <!-- TVBox 配置接口：Android 端 TVBox 类 App 填该地址接入本机源 -->
    <div v-if="webUrl" class="tv-setting-tip">
      <t-icon name="tv" />
      <span>{{ t('pages.setting.tv.web.tvbox', [tvboxUrl]) }}</span>
      <img v-if="qrTvbox" :src="qrTvbox" class="tv-setting-tip__qr" alt="QR" />
    </div>

    <!-- 极简门户：老电视自带浏览器访问（纯 HTML，无 JS 要求） -->
    <div v-if="webUrl" class="tv-setting-tip">
      <t-icon name="browse-gallery" />
      <span>{{ t('pages.setting.tv.web.portal', [portalUrl]) }}</span>
      <img v-if="qrPortal" :src="qrPortal" class="tv-setting-tip__qr" alt="QR" />
    </div>

    <!-- 手机遥控：手机浏览器打开配对地址即可遥控 TV（配对码防止陌生设备接入） -->
    <div v-if="remoteUrl" class="tv-setting-tip">
      <t-icon name="internet" />
      <span>{{ t('pages.setting.tv.web.remote', [remoteUrl, remoteToken]) }}</span>
      <img v-if="qrRemote" :src="qrRemote" class="tv-setting-tip__qr" alt="QR" />
      <div v-focusable="{ id: 'btn-remote-refresh' }" class="tv-chip tv-chip--ghost" @click="refreshRemoteToken">
        <t-icon name="refresh" />
        <span>{{ t('pages.setting.tv.web.remoteRefresh') }}</span>
      </div>
    </div>

    <div v-for="(group, gIdx) in groups" :key="group.id" class="tv-setting-block">
      <div v-focusable="{ id: `grp-${gIdx}` }" class="tv-setting-row" @click="toggleGroup(group)">
        <span class="tv-setting-row__label">
          <t-icon :name="group.icon" class="tv-setting-row__icon" />
          {{ t(group.label) }}
        </span>
        <span class="tv-setting-row__value">
          <t-icon :name="group.expanded ? 'chevron-down' : 'chevron-right'" />
        </span>
      </div>

      <template v-if="group.expanded">
        <div
          v-for="(item, iIdx) in group.items"
          :key="`${group.id}-${item.key}`"
          v-focusable="{ id: `item-${gIdx}-${iIdx}` }"
          class="tv-setting-row"
          @click="onItem(item)"
        >
          <span class="tv-setting-row__label">{{ t(item.label) }}</span>
          <span class="tv-setting-row__value">{{ formatValue(item) }}</span>
        </div>
      </template>
    </div>

    <!-- 播放源地址输入软键盘 -->
    <tv-soft-keyboard
      v-model:visible="showKeyboard"
      mode="text"
      :initial="sourceUrl"
      :suggest="false"
      @input="sourceUrl = $event"
      @confirm="onSourceConfirm"
    />

    <!-- 源选择浮层（默认影视源/直播源/解析源） -->
    <div v-if="showSourcePanel" class="tv-overlay">
      <div class="tv-overlay__panel">
        <div class="tv-subtitle">{{ sourcePanelTitle }}</div>
        <div class="tv-source-panel">
          <div
            v-for="(opt, idx) in sourcePanelOptions"
            :key="opt.id"
            v-focusable="{ id: `src-${idx}` }"
            class="tv-source-item"
            :class="[{ 'is-active': opt.id === sourcePanelCurrent }]"
            @click="pickSource(opt)"
          >
            {{ opt.name }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { DATA_SIMPLE_TYPE } from '@shared/config/data';
import { IPC_CHANNEL } from '@shared/config/ipcChannel';
import { PLAYER_TYPE } from '@shared/config/setting';
import QRCode from 'qrcode';
import { MessagePlugin } from 'tdesign-vue-next';
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { dataDbSimpleImport } from '@/api/data';
import { fetchSiteActive, putSiteDefault } from '@/api/film';
import { fetchIptvActive, putIptvDefault } from '@/api/live';
import { fetchAnalyzeActive, putAnalyzeDefault } from '@/api/parse';
import { getSettingDetail, putSetting } from '@/api/setting';
import { getLanAddresses } from '@/api/system';
import { focusTo } from '@/tv/keymap';
import { useTvOverlay } from '@/tv/useTvOverlay';

import TvSoftKeyboard from './components/TvSoftKeyboard.vue';

interface SettingItem {
  key: string;
  label: string;
  value?: any;
  /** 交互类型：toggle=布尔开关 / cycle=循环档位 / player=播放器 / import=源地址导入 / source=默认源选择 / text=文本输入 */
  kind?: 'toggle' | 'cycle' | 'player' | 'import' | 'source' | 'text';
  /** source 类型对应的源接口：site / iptv / analyze */
  sourceType?: 'site' | 'iptv' | 'analyze';
  /** cycle 档位（原始值数组，如导入类型 tvbox/catvod/drpy、导入方式 覆盖/追加） */
  options?: any[];
}

interface SettingGroup {
  id: string;
  label: string;
  icon: string;
  expanded: boolean;
  items: SettingItem[];
}

const { t } = useI18n();
const router = useRouter();

/** 导入类型档位（与桌面版一致：tvbox / catvod / drpy） */
const IMPORT_TYPE_OPTIONS = [DATA_SIMPLE_TYPE.TVBOX, DATA_SIMPLE_TYPE.CATVOD, DATA_SIMPLE_TYPE.DRPY];
/** 导入方式档位（与桌面版一致：覆盖 / 追加） */
const IMPORT_PUT_TYPE_OPTIONS = ['overwrite', 'additional'];

const groups = reactive<SettingGroup[]>([
  {
    id: 'grp-base',
    label: 'pages.setting.tv.group.base',
    icon: 'setting',
    expanded: false,
    items: [{ key: 'autoLaunch', label: 'pages.setting.tv.base.autoLaunch', kind: 'toggle' }],
  },
  {
    id: 'grp-host',
    label: 'pages.setting.tv.group.host',
    icon: 'server',
    expanded: false,
    items: [
      { key: 'hardwareAcceleration', label: 'pages.setting.tv.base.hardwareAcceleration', kind: 'toggle' },
      { key: 'player', label: 'pages.setting.tv.play.player', kind: 'player' },
      { key: 'cec', label: 'pages.setting.tv.base.cecRemote', kind: 'toggle' },
      { key: 'dlnaReceiver', label: 'pages.setting.tv.base.dlnaReceiver', kind: 'toggle' },
      { key: 'live.epg', label: 'pages.setting.tv.base.epgSource', kind: 'text' },
    ],
  },
  {
    id: 'grp-live',
    label: 'pages.setting.tv.group.live',
    icon: 'radio-wave',
    expanded: false,
    items: [
      { key: 'defaultIptv', label: 'pages.setting.tv.live.defaultIptv', kind: 'source', sourceType: 'iptv' },
      { key: 'live.m3u', label: 'pages.setting.tv.live.m3u', kind: 'text' },
    ],
  },
  {
    id: 'grp-source',
    label: 'pages.setting.nav.dataManage',
    icon: 'download',
    expanded: false,
    items: [
      { key: 'defaultSite', label: 'pages.setting.tv.source.defaultSite', kind: 'source', sourceType: 'site' },
      { key: 'defaultAnalyze', label: 'pages.setting.tv.source.defaultAnalyze', kind: 'source', sourceType: 'analyze' },
      { key: 'importType', label: 'pages.setting.tv.source.importType', kind: 'cycle', options: IMPORT_TYPE_OPTIONS },
      {
        key: 'importPutType',
        label: 'pages.setting.tv.source.importPutType',
        kind: 'cycle',
        options: IMPORT_PUT_TYPE_OPTIONS,
      },
      { key: 'import', label: 'pages.setting.tv.source.import', kind: 'import' },
    ],
  },
]);

const goBack = (): void => {
  router.back();
};

const toggleGroup = (group: SettingGroup): void => {
  group.expanded = !group.expanded;
};

/** TV 模式可选播放器：西瓜(xgplayer) / 艺术(artplayer)，与普通模式一致 */
const PLAYER_TYPES = [PLAYER_TYPE.XGPLAYER, PLAYER_TYPE.ARTPLAYER, PLAYER_TYPE.MPV] as const;

const playerLabel = (type: string): string => {
  const key =
    type === PLAYER_TYPE.XGPLAYER
      ? 'media.playerMap.xgplayer'
      : type === PLAYER_TYPE.MPV
        ? 'media.playerMap.mpvplayer'
        : 'media.playerMap.artplayer';
  return t(key);
};

/** 播放源导入状态（成功/失败提示，展示在对应行右侧） */
const sourceMsg = ref('');
const showKeyboard = ref(false);
const sourceUrl = ref('');

/** 当前软键盘编辑的文本设置项（live.epg / live.m3u）；null = 播放源导入 */
let textTarget: SettingItem | null = null;

/** 观影网址（本机 IP + 服务端口） */
const webUrl = ref('');

/** TVBox 标准配置地址（当前启用的影视/解析/直播源以 TVBox 格式输出） */
const tvboxUrl = computed(() => `${webUrl.value}api/v1/tvbox/config`);

/** 极简门户（老电视浏览器专用，纯 HTML 页面） */
const portalUrl = computed(() => `${webUrl.value}legacy`);

/** 手机遥控配对令牌与地址（配对码防陌生设备；地址 = webUrl + /remote?t=令牌） */
const remoteToken = ref('');
const remoteUrl = computed(() =>
  webUrl.value && remoteToken.value ? `${webUrl.value}remote?t=${remoteToken.value}` : '',
);
const refreshRemoteToken = async (): Promise<void> => {
  try {
    const resp = await fetch(`${webUrl.value}remote/session`);
    const json: { data?: { token?: string } } = (await resp.json()) as { data?: { token?: string } };
    remoteToken.value = json?.data?.token ?? '';
  } catch {
    remoteToken.value = '';
  }
  await refreshRemoteQr();
};

/** 各地址二维码 dataURL（生成失败给空串，仅行内展示用） */
const qrWeb = ref('');
const qrTvbox = ref('');
const qrPortal = ref('');
const qrRemote = ref('');

const qrOf = async (text: string): Promise<string> => {
  try {
    return await QRCode.toDataURL(text || ' ', { errorCorrectionLevel: 'M', margin: 1, width: 168 });
  } catch {
    return '';
  }
};

const refreshWebQrs = (): void => {
  void qrOf(webUrl.value).then((s) => (qrWeb.value = s));
  void qrOf(tvboxUrl.value).then((s) => (qrTvbox.value = s));
  void qrOf(portalUrl.value).then((s) => (qrPortal.value = s));
};

const refreshRemoteQr = async (): Promise<void> => {
  const text = remoteUrl.value;
  if (!text) {
    qrRemote.value = '';
    return;
  }
  qrRemote.value = await qrOf(text);
};

/** 源选择浮层状态 */
const showSourcePanel = ref(false);
const sourcePanelTitle = ref('');
const sourcePanelOptions = ref<Array<{ id: string; name: string }>>([]);
const sourcePanelCurrent = ref('');
/** 触发浮层的设置行焦点 id（关闭后恢复焦点用） */
let sourcePanelReturnId = 'grp-0';
let sourcePanelOnPick: ((id: string) => Promise<void>) | null = null;

const formatValue = (item: SettingItem): string => {
  const v = item.value;
  if (item.kind === 'player') {
    const type = typeof v === 'object' && v ? v.type : v;
    return typeof type === 'string' ? playerLabel(type) : '-';
  }
  if (item.kind === 'source') {
    return typeof v === 'string' && v ? v : '-';
  }
  if (item.kind === 'import') {
    return sourceMsg.value || t('common.import');
  }
  if (item.kind === 'cycle') {
    if (item.key === 'importType') return importTypeLabel(v);
    if (item.key === 'importPutType') return importPutTypeLabel(v);
    return String(v);
  }
  if (typeof v === 'boolean') return v ? t('common.on') : t('common.off');
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v || '-';
  if (Array.isArray(v)) return String(v.length);
  return '-';
};

/** 导入类型显示：tvbox / catvod / drpy（复用桌面版文案） */
const importTypeLabel = (type: string): string => {
  if (type === DATA_SIMPLE_TYPE.CATVOD) return t('pages.setting.data.configImport.simple.field.typeMap.catvod');
  if (type === DATA_SIMPLE_TYPE.DRPY) return t('pages.setting.data.configImport.simple.field.typeMap.drpy');
  return t('pages.setting.data.configImport.simple.field.typeMap.tvbox');
};

/** 导入方式显示：覆盖 / 追加（复用桌面版文案） */
const importPutTypeLabel = (putType: string): string => {
  return putType === 'overwrite' ? t('pages.setting.data.override') : t('pages.setting.data.additional');
};

const onItem = async (item: SettingItem): Promise<void> => {
  // 文本设置项（含点分键 live.epg / live.m3u）：打开软键盘编辑
  if (item.kind === 'text') {
    textTarget = item;
    sourceUrl.value = typeof item.value === 'string' ? item.value : '';
    showKeyboard.value = true;
    return;
  }

  // 播放源导入：打开软键盘输入 tvbox 格式源地址
  if (item.kind === 'import') {
    sourceMsg.value = '';
    sourceUrl.value = '';
    showKeyboard.value = true;
    return;
  }

  // 默认源选择：打开源列表浮层
  if (item.kind === 'source') {
    await openSourcePanel(item);
    return;
  }

  // 播放器类型：循环切换 xgplayer ↔ artplayer
  if (item.kind === 'player') {
    const current = typeof item.value === 'object' && item.value ? item.value.type : item.value;
    const idx = PLAYER_TYPES.indexOf(current);
    const next = PLAYER_TYPES[(idx + 1) % PLAYER_TYPES.length] ?? PLAYER_TYPES[0];
    const value = {
      type: next,
      external: typeof item.value === 'object' && item.value ? (item.value.external ?? '') : '',
    };
    try {
      await putSetting({ key: 'player', value });
      item.value = value;
    } catch {
      // 设置失败静默
    }
    return;
  }

  // 循环档位：导入类型 / 导入方式
  if (item.kind === 'cycle' && Array.isArray(item.options)) {
    const idx = item.options.findIndex((opt) => opt === item.value);
    const next = item.options[(idx + 1) % item.options.length] ?? item.options[0];
    item.value = next;
    return;
  }

  // 布尔开关
  if (typeof item.value !== 'boolean') return;
  try {
    const newValue = !item.value;
    await putSetting({ key: item.key, value: newValue });
    item.value = newValue;
    // 开机自启需要主进程注册/注销
    if (item.key === 'autoLaunch' && window.electron) {
      window.electron.ipcRenderer.invoke(IPC_CHANNEL.APP_AUTO_LAUNCH, newValue);
    }
    // 硬件加速开关在主进程启动阶段生效，重启后生效（与桌面端提示一致）
    if (item.key === 'hardwareAcceleration') {
      MessagePlugin.warning(t('pages.setting.message.effectReboot'));
    }
    // DLNA 收端开关实时生效：主进程 SSDP 宣告启停
    if (item.key === 'dlnaReceiver' && window.electron) {
      window.electron.ipcRenderer.invoke(IPC_CHANNEL.DLNA_RECEIVER_SET, newValue);
    }
    // CEC 遥控开关实时生效：主进程采集 /dev/input 输入事件；开启且无设备时提示
    if (item.key === 'cec' && window.electron) {
      const status = await window.electron.ipcRenderer.invoke(IPC_CHANNEL.CEC_SET, newValue);
      if (newValue && status && !status.available) {
        MessagePlugin.warning(t('pages.setting.tv.base.cecUnavailable'));
      }
    }
  } catch {
    // 设置失败静默
  }
};

/** 源类型 → 列表/设默认接口映射（site/iptv/analyze 仅接口不同） */
const SOURCE_APIS = {
  site: { list: fetchSiteActive, putDefault: putSiteDefault },
  iptv: { list: fetchIptvActive, putDefault: putIptvDefault },
  analyze: { list: fetchAnalyzeActive, putDefault: putAnalyzeDefault },
} as const;

/** 打开默认源选择浮层：拉取对应源列表并展示当前默认 */
const openSourcePanel = async (item: SettingItem): Promise<void> => {
  const type = item.sourceType ?? 'site';
  try {
    const resp = await SOURCE_APIS[type].list();
    const list = (resp?.list ?? []).map((s: any) => ({ id: s.id ?? '', name: s.name ?? '' }));
    if (!list.length) return;
    sourcePanelOptions.value = list;
    sourcePanelCurrent.value = resp?.default?.id ?? item.value ?? '';
    sourcePanelTitle.value = t(item.label);
    sourcePanelReturnId = rowIdOf(item);
    sourcePanelOnPick = async (id: string): Promise<void> => {
      try {
        await SOURCE_APIS[type].putDefault(id);
        item.value = id;
      } catch {
        // 设置失败静默
      }
    };
    showSourcePanel.value = true;
    requestAnimationFrame(() => focusTo('src-0'));
  } catch {
    // 拉取列表失败静默
  }
};

/** 计算设置项所在行的焦点 id（浮层关闭后把焦点还回去） */
const rowIdOf = (item: SettingItem): string => {
  const gIdx = groups.findIndex((g) => g.items.includes(item));
  if (gIdx < 0) return 'grp-0';
  const iIdx = groups[gIdx].items.indexOf(item);
  return iIdx >= 0 ? `item-${gIdx}-${iIdx}` : `grp-${gIdx}`;
};

/** 关闭源浮层（焦点恢复由 useTvOverlay 处理） */
const closeSourcePanel = (): void => {
  showSourcePanel.value = false;
  sourcePanelOnPick = null;
};

/** 选中源：调用设置默认接口后关闭浮层 */
const pickSource = async (opt: { id: string; name: string }): Promise<void> => {
  await sourcePanelOnPick?.(opt.id);
  closeSourcePanel();
};

/** 播放源地址确认：文本设置项保存到对应 key（含点分键），否则走播放源导入 */
const onSourceConfirm = async (value: string): Promise<void> => {
  showKeyboard.value = false;

  // 文本设置项（live.epg / live.m3u 等）：写回点分键对应的对象字段或直接 key
  if (textTarget) {
    const item = textTarget;
    textTarget = null;
    const text = value.trim();
    if (!text) return;
    try {
      const dot = item.key.indexOf('.');
      if (dot > 0) {
        const parentKey = item.key.slice(0, dot);
        const field = item.key.slice(dot + 1);
        const resp = await getSettingDetail(parentKey);
        const parent = (resp?.data && typeof resp.data === 'object' ? resp.data : {}) as Record<string, any>;
        const next = { ...parent, [field]: text };
        await putSetting({ key: parentKey, value: next });
      } else {
        await putSetting({ key: item.key, value: text });
      }
      item.value = text;
    } catch {
      // 保存失败静默（保持原值）
    }
    return;
  }

  const api = value.trim();
  if (!api) return;
  const sourceGroup = groups.find((g) => g.id === 'grp-source');
  const typeItem = sourceGroup?.items.find((i) => i.key === 'importType');
  const putTypeItem = sourceGroup?.items.find((i) => i.key === 'importPutType');
  const remoteType = typeItem?.value ?? DATA_SIMPLE_TYPE.TVBOX;
  const putType = putTypeItem?.value ?? 'additional';
  try {
    const resp = await dataDbSimpleImport({ putType, api, remoteType });
    sourceMsg.value = resp?.success ? t('common.success') : `${t('common.fail')}: ${resp?.message || ''}`;
  } catch {
    sourceMsg.value = t('common.fail');
  }
};

const loadValues = async (): Promise<void> => {
  for (const group of groups) {
    for (const item of group.items) {
      // 非 DB 设置项（导入类型/导入方式）直接给默认档位
      if (item.key === 'importType') {
        item.value = IMPORT_TYPE_OPTIONS[0];
        continue;
      }
      if (item.key === 'importPutType') {
        item.value = IMPORT_PUT_TYPE_OPTIONS[0];
        continue;
      }
      try {
        const resp = await getSettingDetail(item.key);
        item.value = resp?.data ?? resp;
        // 点分键（live.epg / live.m3u）：从父对象设置里取对应字段
        const dot = item.key.indexOf('.');
        if (dot > 0) {
          const parentKey = item.key.slice(0, dot);
          const field = item.key.slice(dot + 1);
          const parentResp = await getSettingDetail(parentKey);
          const parent = parentResp?.data && typeof parentResp.data === 'object' ? parentResp.data : {};
          item.value = (parent as Record<string, any>)[field] ?? '';
        }
        // DB 未落库的布尔开关用 tblSetting 默认值兜底（新版本新增键如 cec）
        if (item.kind === 'toggle' && typeof item.value !== 'boolean') item.value = false;
      } catch {
        // 取值失败留 undefined
      }
    }
  }
};

/** 获取本机局域网 IP 拼接观影网址（注意 /system/ip 返回的是公网出口 IP，不能给局域网设备访问用） */
const loadWebUrl = async (): Promise<void> => {
  const port = import.meta.env.VITE_API_PORT || 9978;
  let host = '127.0.0.1';
  try {
    const resp = await getLanAddresses();
    const lan = resp?.addresses?.[0] ?? '';
    if (lan) host = lan;
  } catch {
    // 网卡枚举失败时用回环地址兜底
  }
  webUrl.value = `http://${host}:${port}/`;
  refreshWebQrs();
  void refreshRemoteToken();
};

onMounted(async () => {
  await loadValues();
  loadWebUrl();
  requestAnimationFrame(() => {
    focusTo('grp-0');
  });
});

// 源选择浮层：打开侧在 openSourcePanel 拉取列表后再聚焦；关闭回到触发行
useTvOverlay({
  visible: showSourcePanel,
  closedId: () => sourcePanelReturnId,
  onClose: closeSourcePanel,
});
</script>
<style lang="less" scoped>
.tv-setting {
  padding: var(--tv-spacing-lg) 0;
}

.tv-title {
  display: flex;
  align-items: center;
  margin-bottom: var(--tv-spacing-lg);
  color: var(--tv-text-primary);
  font-size: var(--tv-font-title);
}

/* 观影网址提示行 */
.tv-setting-tip {
  display: flex;
  align-items: center;
  gap: var(--tv-spacing-sm);
  margin-bottom: var(--tv-spacing-md);
  padding: var(--tv-spacing-md) var(--tv-spacing-lg);
  border-radius: var(--tv-radius-md);
  background: color-mix(in srgb, var(--td-brand-color, #0052d9) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--td-brand-color, #0052d9) 40%, transparent);
  color: var(--tv-text-primary);
  font-size: var(--tv-font-body);
  user-select: none;
}

/* 行内地址二维码：扫码快捷打开 */
.tv-setting-tip__qr {
  width: 128px;
  height: 128px;
  flex-shrink: 0;
  margin-left: auto;
  border-radius: var(--tv-radius-sm);
  background: #fff;
}

.tv-setting-block {
  margin-bottom: var(--tv-spacing-md);
}

.tv-setting-row__icon {
  margin-right: var(--tv-spacing-sm);
  vertical-align: -2px;
}
</style>
