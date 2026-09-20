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

    <!-- WiFi 密码输入软键盘（加密网络） -->
    <tv-soft-keyboard
      v-model:visible="showPasswordKeyboard"
      mode="text"
      :initial="wifiPassword"
      :suggest="false"
      @input="wifiPassword = $event"
      @confirm="onWifiPasswordConfirm"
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

    <!-- WiFi 设置浮层 -->
    <div v-if="showWifiPanel" class="tv-overlay">
      <div class="tv-overlay__panel tv-network">
        <div class="tv-subtitle">
          {{ t('pages.setting.tv.network.wifi') }}
          <span v-if="wifiIp" class="tv-network__ip">{{ t('pages.setting.tv.network.wifiIp') }}: {{ wifiIp }}</span>
        </div>
        <div class="tv-network__head">
          <span class="tv-network__state">
            {{ wifiSsid ? `${t('pages.setting.tv.network.wifiConnected')}: ${wifiSsid}` : '' }}
          </span>
        </div>
        <div v-if="wifiScanning" class="tv-network__empty">{{ t('pages.setting.tv.network.wifiScanning') }}</div>
        <div v-else-if="!wifiList.length" class="tv-network__empty">{{ t('pages.setting.tv.network.wifiEmpty') }}</div>
        <div class="tv-network__list">
          <div
            v-for="(net, idx) in wifiList"
            :key="net.ssid"
            v-focusable="{ id: `net-wifi-${idx}` }"
            class="tv-network__item"
            :class="{ 'is-active': net.connected }"
            @click="pickWifi(net)"
          >
            <t-icon name="wifi" class="tv-network__icon" />
            <span class="tv-network__name">{{ net.ssid }}</span>
            <span class="tv-network__meta">
              {{
                net.connected
                  ? t('pages.setting.tv.network.wifiConnected')
                  : net.secured
                    ? ''
                    : t('pages.setting.tv.network.wifiOpen')
              }}
            </span>
            <t-icon v-if="net.connected" name="check" class="tv-network__check" />
          </div>
        </div>
        <div v-if="networkMsg" class="tv-network__msg">{{ networkMsg }}</div>
      </div>
    </div>

    <!-- 蓝牙设置浮层 -->
    <div v-if="showBtPanel" class="tv-overlay">
      <div class="tv-overlay__panel tv-network">
        <div class="tv-subtitle">{{ t('pages.setting.tv.network.bluetooth') }}</div>
        <div class="tv-network__head">
          <span class="tv-network__state">
            {{
              !btAvailable
                ? t('pages.setting.tv.network.btUnavailable')
                : btPowered
                  ? t('pages.setting.tv.network.btPowered')
                  : t('pages.setting.tv.network.btOff')
            }}
          </span>
        </div>
        <template v-if="btAvailable && btPowered">
          <div class="tv-network__list">
            <div
              v-for="(dev, idx) in btDevices"
              :key="dev.mac"
              v-focusable="{ id: `net-bt-${idx}` }"
              class="tv-network__item"
              :class="{ 'is-active': dev.connected }"
              @click="pickBt(dev)"
            >
              <t-icon name="bluetooth" class="tv-network__icon" />
              <span class="tv-network__name">{{ dev.name }}</span>
              <span class="tv-network__meta">
                {{ dev.connected ? t('pages.setting.tv.network.btConnected') : t('pages.setting.tv.network.btPaired') }}
              </span>
              <t-icon v-if="dev.connected" name="check" class="tv-network__check" />
            </div>
            <div
              v-for="(dev, idx) in btNewDevices"
              :key="dev.mac"
              v-focusable="{ id: `net-btn-${idx}` }"
              class="tv-network__item"
              @click="pickBt(dev)"
            >
              <t-icon name="bluetooth" class="tv-network__icon" />
              <span class="tv-network__name">{{ dev.name }}</span>
              <span class="tv-network__meta">{{ t('pages.setting.tv.network.connect') }}</span>
            </div>
          </div>
          <div v-if="!btDevices.length && !btNewDevices.length" class="tv-network__empty">
            {{ btScanning ? t('pages.setting.tv.network.wifiScanning') : t('pages.setting.tv.network.btNone') }}
          </div>
          <div v-focusable="{ id: 'net-bt-scan' }" class="tv-chip tv-chip--ghost" @click="btScan">
            <t-icon name="refresh" />
            <span>{{ t('pages.setting.tv.network.btScan') }}</span>
          </div>
          <div v-if="networkMsg" class="tv-network__msg">{{ networkMsg }}</div>
        </template>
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

import { dataCloudProgressPull, dataCloudProgressPush, dataDbSimpleImport } from '@/api/data';
import { fetchSiteActive, putSiteDefault } from '@/api/film';
import { fetchIptvActive, putIptvDefault } from '@/api/live';
import {
  fetchParentalConfig,
  putParentalRules,
  setParentalEnabled,
  setParentalPin,
  verifyParentalPin,
} from '@/api/moment';
import { fetchAnalyzeActive, putAnalyzeDefault } from '@/api/parse';
import { getSettingDetail, putSetting } from '@/api/setting';
import { getLanAddresses } from '@/api/system';
import { focusTo } from '@/tv/keymap';
import { useTvOverlay } from '@/tv/useTvOverlay';
import { bridge } from '@/utils/bridge';

import TvSoftKeyboard from './components/TvSoftKeyboard.vue';

interface SettingItem {
  key: string;
  label: string;
  value?: any;
  /** 交互类型：toggle=布尔开关 / cycle=循环档位 / player=播放器 / import=源地址导入 / source=默认源选择 / text=文本输入 / network=网络设置浮层 / syncPull|syncPush=进度同步 / parentalPin=PIN 设置 */
  kind?:
    | 'toggle'
    | 'cycle'
    | 'player'
    | 'import'
    | 'source'
    | 'text'
    | 'network'
    | 'syncPull'
    | 'syncPush'
    | 'parentalPin'
    | 'parentalPinClear';
  /** source 类型对应的源接口：site / iptv / analyze */
  sourceType?: 'site' | 'iptv' | 'analyze';
  /** cycle 档位（原始值数组，如导入类型 tvbox/catvod/drpy、导入方式 覆盖/追加） */
  options?: any[];
}

/** 主进程网络扫描结果（与 NetworkService 接口对齐） */
interface IWifiNetwork {
  ssid: string;
  signal: number;
  secured: boolean;
  connected: boolean;
}

interface IBtDevice {
  mac: string;
  name: string;
  paired: boolean;
  connected: boolean;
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
    id: 'grp-network',
    label: 'pages.setting.tv.network.title',
    icon: 'wifi',
    expanded: false,
    items: [
      { key: 'network.wifi', label: 'pages.setting.tv.network.wifi', kind: 'network' },
      { key: 'network.bt', label: 'pages.setting.tv.network.bluetooth', kind: 'network' },
    ],
  },
  {
    id: 'grp-live',
    label: 'pages.setting.tv.group.live',
    icon: 'radio',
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
  {
    id: 'grp-sync',
    label: 'pages.setting.tv.group.sync',
    icon: 'cloud',
    expanded: false,
    items: [
      { key: 'sync.pull', label: 'pages.setting.data.sync.progress.pull', kind: 'syncPull' },
      { key: 'sync.push', label: 'pages.setting.data.sync.progress.push', kind: 'syncPush' },
    ],
  },
  {
    id: 'grp-parental',
    label: 'pages.setting.tv.group.parental',
    icon: 'lock-on',
    expanded: false,
    items: [
      { key: 'parental.pin', label: 'pages.setting.tv.parental.setPin', kind: 'parentalPin' },
      { key: 'parental.pinClear', label: 'pages.setting.tv.parental.clearPin', kind: 'parentalPinClear' },
      { key: 'parental.enabled', label: 'pages.setting.tv.parental.enabled', kind: 'toggle' },
      {
        key: 'parental.dailyLimit',
        label: 'pages.setting.tv.parental.dailyLimit',
        kind: 'cycle',
        options: [0, 30, 60, 90, 120],
      },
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
/** 进度同步手动操作进行中（防重复触发） */
const syncBusy = ref(false);
const showKeyboard = ref(false);
const sourceUrl = ref('');

/** 当前软键盘编辑的文本设置项（live.epg / live.m3u）；null = 播放源导入 */
let textTarget: SettingItem | null = null;
/** 家长控制 PIN 设置项（软键盘确认时区分流程） */
let parentalPinItem: SettingItem | null = null;
/** 改 PIN 两段式：旧 PIN 验证通过后，下一次确认输入的是新 PIN */
let pendingNewPin = false;
/** 关闭儿童模式：需先输 PIN 验证，通过后再调 enabled 接口 */
let pendingDisableItem: SettingItem | null = null;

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

// ---------- 网络设置（WiFi / 蓝牙独立浮层） ----------

/** WiFi 设置浮层状态 */
const showWifiPanel = ref(false);
const networkMsg = ref('');
const wifiScanning = ref(false);
const wifiList = ref<IWifiNetwork[]>([]);
const wifiSsid = ref('');
const wifiIp = ref('');
/** 等待密码输入的 WiFi（null=无待连接网络；开放网络直接连不走此态） */
const wifiPending = ref<IWifiNetwork | null>(null);
const showPasswordKeyboard = ref(false);
const wifiPassword = ref('');

/** 蓝牙设置浮层状态 */
const showBtPanel = ref(false);
const btAvailable = ref(false);
const btPowered = ref(false);
const btScanning = ref(false);
const btDevices = ref<IBtDevice[]>([]);
const btNewDevices = ref<IBtDevice[]>([]);

const invokeNetwork = (channel: string, ...args: any[]): Promise<any> => {
  if (!window.electron) return Promise.resolve(null);
  return window.electron.ipcRenderer.invoke(channel, ...args);
};

/** WiFi / 蓝牙浮层关闭后的回焦行 id（打开时按触发行记录） */
let wifiPanelReturnId = 'grp-0';
let btPanelReturnId = 'grp-0';

/** 打开 WiFi 浮层：拉状态/列表，渲染后聚焦首项 */
const openWifiPanel = async (item: SettingItem): Promise<void> => {
  wifiPanelReturnId = rowIdOf(item);
  showWifiPanel.value = true;
  networkMsg.value = '';
  void refreshWifi().then(() => {
    // setActive 对未注册元素是 no-op，必须等列表渲染出元素后再聚焦
    requestAnimationFrame(() => focusTo('net-wifi-0'));
  });
};

/** 打开蓝牙浮层：拉状态/设备，渲染后聚焦首项或扫描钮 */
const openBtPanel = async (item: SettingItem): Promise<void> => {
  btPanelReturnId = rowIdOf(item);
  showBtPanel.value = true;
  networkMsg.value = '';
  const status = await invokeNetwork(IPC_CHANNEL.NETWORK_BT_STATUS).catch(() => null);
  btAvailable.value = !!status?.available;
  btPowered.value = !!status?.powered;
  if (btAvailable.value && btPowered.value) {
    await refreshBt();
    requestAnimationFrame(() => focusTo(btDevices.value.length ? 'net-bt-0' : 'net-bt-scan'));
  }
};

/** 刷新 WiFi：状态 + 扫描列表 */
const refreshWifi = async (): Promise<void> => {
  wifiScanning.value = true;
  try {
    const [status, list] = await Promise.all([
      invokeNetwork(IPC_CHANNEL.NETWORK_WIFI_STATUS),
      invokeNetwork(IPC_CHANNEL.NETWORK_WIFI_LIST),
    ]);
    wifiSsid.value = status?.ssid ?? '';
    wifiIp.value = status?.ip ?? '';
    wifiList.value = Array.isArray(list) ? list : [];
  } finally {
    wifiScanning.value = false;
  }
};

/** 选中 WiFi：已连接则断开；开放网络直连；加密网络弹密码软键盘 */
const pickWifi = async (net: IWifiNetwork): Promise<void> => {
  networkMsg.value = '';
  if (net.connected) {
    await invokeNetwork(IPC_CHANNEL.NETWORK_WIFI_DISCONNECT, net.ssid);
    void refreshWifi();
    return;
  }
  if (!net.secured) {
    await doWifiConnect(net.ssid, '');
    return;
  }
  wifiPending.value = net;
  wifiPassword.value = '';
  showPasswordKeyboard.value = true;
};

/** 执行 WiFi 连接并按结果提示（密码错误时保留键盘重试） */
const doWifiConnect = async (ssid: string, password: string): Promise<void> => {
  networkMsg.value = t('pages.setting.tv.network.wifiScanning');
  const res = await invokeNetwork(IPC_CHANNEL.NETWORK_WIFI_CONNECT, ssid, password || undefined);
  if (res?.ok) {
    networkMsg.value = '';
    wifiPending.value = null;
    void refreshWifi();
    return;
  }
  if (res?.message === 'wrong-password') {
    networkMsg.value = t('pages.setting.tv.network.wifiWrongPassword');
    // 保留软键盘让用户重输（焦点回落键盘由其 visible watch 处理）
    wifiPassword.value = '';
    return;
  }
  networkMsg.value = `${t('pages.setting.tv.network.wifiFail')}${res?.message ? `: ${res.message}` : ''}`;
};

/** WiFi 密码软键盘确认（长度/合法性由主进程校验，兼容 WEP 5/13 位与 WPA 8-63 位） */
const onWifiPasswordConfirm = async (value: string): Promise<void> => {
  const net = wifiPending.value;
  if (!net) return;
  const pwd = value.trim();
  if (!pwd) return;
  await doWifiConnect(net.ssid, pwd);
};

/** 蓝牙扫描：开 discovery 拉新设备 + 已配对列表 */
const btScan = async (): Promise<void> => {
  btScanning.value = true;
  try {
    await invokeNetwork(IPC_CHANNEL.NETWORK_BT_SCAN_START);
    await new Promise((r) => setTimeout(r, 4000));
    const [paired, fresh] = await Promise.all([
      invokeNetwork(IPC_CHANNEL.NETWORK_BT_LIST),
      invokeNetwork(IPC_CHANNEL.NETWORK_BT_NEW),
    ]);
    btDevices.value = Array.isArray(paired) ? paired : [];
    btNewDevices.value = Array.isArray(fresh) ? fresh : [];
  } finally {
    btScanning.value = false;
  }
};

/** 刷新蓝牙：已配对设备列表 */
const refreshBt = async (): Promise<void> => {
  const paired = await invokeNetwork(IPC_CHANNEL.NETWORK_BT_LIST);
  btDevices.value = Array.isArray(paired) ? paired : [];
};

/** 选中蓝牙设备：已连接断开，否则配对+连接 */
const pickBt = async (dev: IBtDevice): Promise<void> => {
  networkMsg.value = '';
  if (dev.connected) {
    await invokeNetwork(IPC_CHANNEL.NETWORK_BT_DISCONNECT, dev.mac);
    void refreshBt();
    return;
  }
  networkMsg.value = t('pages.setting.tv.network.wifiScanning');
  const res = await invokeNetwork(IPC_CHANNEL.NETWORK_BT_CONNECT, dev.mac);
  if (res?.ok) {
    networkMsg.value = '';
    void refreshBt();
  } else {
    networkMsg.value = `${t('pages.setting.tv.network.btFail')}${res?.message ? `: ${res.message}` : ''}`;
  }
};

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
  // 家长控制 PIN 行：显示设置状态而非值本身
  if (item.kind === 'parentalPin') {
    return item.value ? t('pages.setting.tv.parental.pinSet') : t('pages.setting.tv.parental.pinNotSet');
  }
  if (item.kind === 'cycle') {
    if (item.key === 'importType') return importTypeLabel(v);
    if (item.key === 'importPutType') return importPutTypeLabel(v);
    if (item.key === 'parental.dailyLimit') {
      return Number(v) > 0 ? t('pages.setting.tv.parental.minutes', [v]) : t('pages.setting.tv.parental.noLimit');
    }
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
  // 进度同步：手动拉取/推送（结果提示展示在行右侧，与导入一致）
  if (item.kind === 'syncPull' || item.kind === 'syncPush') {
    if (syncBusy.value) return;
    syncBusy.value = true;
    sourceMsg.value = t('common.loading');
    try {
      const resp = item.kind === 'syncPull' ? await dataCloudProgressPull() : await dataCloudProgressPush();
      sourceMsg.value = resp?.success ? t('common.success') : t('common.fail');
      MessagePlugin[resp?.success ? 'success' : 'warning'](sourceMsg.value);
    } catch (error) {
      sourceMsg.value = t('common.fail');
      MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
    } finally {
      syncBusy.value = false;
      window.setTimeout(() => {
        if (sourceMsg.value !== t('common.loading')) sourceMsg.value = '';
      }, 3000);
    }
    return;
  }

  // 家长控制：PIN 设置（软键盘输入 4-8 位数字；已设 PIN 时先输旧 PIN）与 PIN 清除（先验证旧 PIN）
  if (item.kind === 'parentalPin' || item.kind === 'parentalPinClear') {
    // 未设 PIN 时清除无意义：提示先设置 PIN
    if (item.kind === 'parentalPinClear' && !item.value) {
      MessagePlugin.warning(t('pages.setting.tv.parental.pinRequired'));
      return;
    }
    parentalPinItem = item;
    sourceMsg.value = '';
    sourceUrl.value = '';
    showKeyboard.value = true;
    return;
  }

  // 网络设置：WiFi / 蓝牙独立浮层
  if (item.kind === 'network') {
    if (item.key === 'network.wifi') void openWifiPanel(item);
    else if (item.key === 'network.bt') void openBtPanel(item);
    return;
  }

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

  // 循环档位：导入类型 / 导入方式 / 家长控制每日时长
  if (item.kind === 'cycle' && Array.isArray(item.options)) {
    const idx = item.options.findIndex((opt) => opt === item.value);
    const next = item.options[(idx + 1) % item.options.length] ?? item.options[0];
    item.value = next;
    // 家长控制每日上限：立即落库（rules 接口，分钟数；0 = 不限）
    if (item.key === 'parental.dailyLimit') {
      void putParentalRules({ dailyLimitMinutes: Number(next) || 0 });
      if (Number(next) > 0) MessagePlugin.info(t('pages.setting.tv.parental.limitSaved', [next]));
    }
    return;
  }

  // 布尔开关
  if (typeof item.value !== 'boolean') return;
  try {
    const newValue = !item.value;
    // 家长控制总开关：走专用接口（启用需已设 PIN；关闭需先验 PIN，与主页退出逻辑一致）
    if (item.key === 'parental.enabled') {
      if (!newValue) {
        pendingDisableItem = item;
        sourceMsg.value = '';
        sourceUrl.value = '';
        showKeyboard.value = true;
        return;
      }
      const resp = await setParentalEnabled(newValue);
      if (resp?.success) {
        item.value = newValue;
      } else {
        MessagePlugin.warning(t('pages.setting.tv.parental.pinRequired'));
      }
      return;
    }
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

  // 关闭儿童模式：验证 PIN 通过后才调 enabled 接口关闭
  if (pendingDisableItem) {
    const item = pendingDisableItem;
    pendingDisableItem = null;
    const pin = value.trim();
    try {
      const verify = await verifyParentalPin(pin);
      if (!verify?.success) {
        sourceMsg.value = t('pages.setting.tv.parental.pinWrong');
        MessagePlugin.warning(sourceMsg.value);
        return;
      }
      const resp = await setParentalEnabled(false);
      if (resp?.success) item.value = false;
      sourceMsg.value = resp?.success ? t('common.success') : t('common.fail');
    } catch (error) {
      sourceMsg.value = `${t('common.error')}: ${(error as Error).message}`;
    }
    window.setTimeout(() => {
      if (sourceMsg.value !== t('common.loading')) sourceMsg.value = '';
    }, 3000);
    return;
  }

  // 家长控制 PIN 设置：4-8 位数字；已设 PIN 时先输旧 PIN 验证
  if (parentalPinItem) {
    const item = parentalPinItem;
    parentalPinItem = null;
    const pin = value.trim();
    if (!/^\d{4,8}$/.test(pin)) {
      sourceMsg.value = t('pages.setting.tv.parental.pinInvalid');
      MessagePlugin.warning(sourceMsg.value);
      return;
    }
    // 清除 PIN：验证通过后删除（同时关闭儿童模式）
    if (item.kind === 'parentalPinClear') {
      try {
        const resp = await bridge.parentalClearPin(pin);
        if (resp?.success) {
          item.value = false;
          // 同步刷新 PIN 设置行与开关行显示（未设置 / 关闭）
          for (const key of ['parental.pin', 'parental.enabled']) {
            const row = groups.flatMap((g) => g.items).find((it) => it.key === key);
            if (row) row.value = false;
          }
          sourceMsg.value = t('common.success');
        } else {
          sourceMsg.value = t('pages.setting.tv.parental.pinWrong');
          parentalPinItem = item;
          sourceUrl.value = '';
          showKeyboard.value = true;
          return;
        }
      } catch (error) {
        sourceMsg.value = `${t('common.error')}: ${(error as Error).message}`;
      }
      window.setTimeout(() => {
        if (sourceMsg.value !== t('common.loading')) sourceMsg.value = '';
      }, 3000);
      return;
    }
    try {
      const config = await fetchParentalConfig();
      const hasPin = !!(config?.data?.hasPin ?? config?.hasPin);
      if (hasPin && !pendingNewPin) {
        // 已设 PIN：输入框里是旧 PIN，验证通过后弹第二次输入新 PIN
        const verify = await verifyParentalPin(pin);
        if (!verify?.success) {
          sourceMsg.value = t('pages.setting.tv.parental.pinWrong');
          MessagePlugin.warning(sourceMsg.value);
          return;
        }
        pendingNewPin = true;
        parentalPinItem = item;
        sourceMsg.value = '';
        sourceUrl.value = '';
        showKeyboard.value = true;
        return;
      }
      pendingNewPin = false;
      const resp = await setParentalPin(pin);
      sourceMsg.value = resp?.success ? t('common.success') : t('common.fail');
      // 刷新 PIN 行设置状态显示（未设置 → 已设置）
      if (resp?.success) item.value = true;
    } catch (error) {
      sourceMsg.value = t('common.fail');
      MessagePlugin.error(`${t('common.error')}: ${(error as Error).message}`);
    }
    window.setTimeout(() => {
      if (sourceMsg.value !== t('common.loading')) sourceMsg.value = '';
    }, 3000);
    return;
  }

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
      // 家长控制组：从专用接口取状态（pin 行显示"已设置/未设置"，
      // enabled 开关取真实布尔，dailyLimit 取分钟数档位）
      if (item.key.startsWith('parental.')) {
        try {
          // apiRequest 已解包 res.data.data，此处直接就是配置对象
          const data = (await fetchParentalConfig()) ?? {};
          if (item.key === 'parental.pin') item.value = !!data.hasPin;
          else if (item.key === 'parental.pinClear') item.value = !!data.hasPin;
          else if (item.key === 'parental.enabled') item.value = !!data.enabled;
          else if (item.key === 'parental.dailyLimit') item.value = Number(data.dailyLimitMinutes) || 0;
        } catch {
          // 取值失败留默认
        }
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

// WiFi 浮层：back 关闭（密码键盘打开时由键盘自身接管 back，此处守卫防止冒泡误关面板）
useTvOverlay({
  visible: showWifiPanel,
  closedId: () => wifiPanelReturnId,
  onClose: () => {
    if (showPasswordKeyboard.value) return;
    showWifiPanel.value = false;
  },
});

// 蓝牙浮层：back 关闭
useTvOverlay({
  visible: showBtPanel,
  closedId: () => btPanelReturnId,
  onClose: () => {
    showBtPanel.value = false;
  },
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

/* 网络设置浮层：WiFi 列表 + 蓝牙设备（复用 .tv-overlay__panel 居中布局） */
.tv-network {
  gap: 18px;
  max-width: 640px;
  padding: 22px 28px 26px;
}

.tv-network__ip {
  margin-left: 12px;
  font-size: 13px;
  color: var(--td-text-color-secondary);
}

.tv-network__head {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 16px;
  font-weight: 600;
  color: var(--td-text-color-primary);
}

.tv-network__head .tv-network__state {
  margin-left: auto;
  font-size: 13px;
  font-weight: normal;
  color: var(--td-text-color-secondary);
}

.tv-network__empty {
  padding: 18px 0 6px;
  color: var(--td-text-color-secondary);
  font-size: 14px;
}

.tv-network__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tv-network__item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  border: 2px solid transparent;
  border-radius: 8px;
  transition: border-color 0.18s ease;
}

.tv-network__item.is-active {
  border-color: var(--td-brand-color);
  background: rgba(22, 119, 255, 0.08);
}

.tv-network__icon {
  flex-shrink: 0;
  font-size: 20px;
  color: var(--td-text-color-secondary);
}

.tv-network__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
}

.tv-network__meta {
  flex-shrink: 0;
  font-size: 13px;
  color: var(--td-text-color-secondary);
}

.tv-network__check {
  flex-shrink: 0;
  font-size: 18px;
  color: var(--td-brand-color);
}

.tv-network__msg {
  color: var(--td-warning-color);
  font-size: 14px;
}

@media (max-width: 1200px) {
  .tv-network {
    padding: 18px 22px 20px;
  }
}
</style>
