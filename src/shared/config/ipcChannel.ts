export enum IPC_CHANNEL {
  // api
  API_SERVER_START = 'api-server:start',
  API_SERVER_STOP = 'api-server:stop',
  API_SERVER_RESTART = 'api-server:restart',
  API_SERVER_STATUS = 'api-server:status',

  // app
  APP_GET_CACHE_SIZE = 'app:get-cache-size',
  APP_CLEAR_CACHE = 'app:clear-cache',

  APP_AUTO_LAUNCH = 'app:auto-launch',
  APP_ZOOM = 'app:zoom',
  APP_DNS = 'app:dns',
  APP_PROXY = 'app:proxy',
  APP_PROXY_SYSTEM = 'app:proxy-system',
  APP_QUIT = 'app:quit',
  APP_REBOOT = 'app:reboot',

  // binary
  BINARY_INSTALL = 'binary:install',

  // dlna
  DLNA_SEARCH = 'dlna:search',
  DLNA_CAST = 'dlna:cast',
  DLNA_CONTROL = 'dlna:control',
  DLNA_STATUS = 'dlna:status',
  /** main→renderer：手机投屏到达（{url,title}） */
  DLNA_RECEIVED = 'dlna:received',
  /** renderer→main：DLNA 收端开关实时切换 */
  DLNA_RECEIVER_SET = 'dlna-receiver:set',

  // cec（M2b-2）
  /** renderer→main：CEC 遥控开关实时切换 */
  CEC_SET = 'cec:set',
  /** renderer→main：查询 CEC 遥控状态（设备/可用性） */
  CEC_STATUS = 'cec:status',

  // business
  BROWSER_NAVIGATE = 'business:browser-navigate',
  CALL_PLAYER = 'business:call-player',
  MEDIA_PAUSE = 'business:media-pause',
  MEDIA_BROWSE = 'business:media-browse',

  // change
  CHANGE_THEME = 'change:theme',
  CHANGE_LANG = 'change:lang',
  CHANGE_ZOOM = 'change:zoom',

  // event
  THEME_UPDATED = 'theme:updated',
  LANG_UPDATED = 'lang:updated',
  FULLSCREEN_UPDATED = 'fullscreen:updated',
  URI_BLOCKED = 'uri:blocked',
  ZOOM_UPDATED = 'zoom:updated',

  // file
  FILE_SELECT_FOLDER_DIALOG = 'file:select-folder-dialog',
  FILE_SELECT_FILE_DIALOG = 'file:select-file-dialog',
  FILE_SAVE_FILE_DIALOG = 'file:save-file-dialog',
  FILE_SELECT_FOLDER_READ = 'file:select-folder-read',
  FILE_SELECT_FILE_WRITE = 'file:select-file-write',

  // fs
  FS_EXIST = 'fs:exist',
  FS_DELETE = 'fs:delete',
  FS_FILE_READ = 'fs:file-read',
  FS_FILE_WRITE = 'fs:file-write',
  FS_DIR_READ = 'fs:dir-read',
  FS_DIR_CREATE = 'fs:dir-create',

  INSTALL_UV_BINARY = 'app:install-uv-binary',

  // login
  LOGIN_BASIC = 'login:basic',
  LOGIN_BASIC_RELAY = 'login:basic-relay',

  // logger
  APP_LOG_TO_MAIN = 'app:log-to-main',

  // notification
  NOTIFICATION_SEND = 'notification:send',
  NOTIFICATION_CLICK = 'notification:click',

  // open
  OPEN_PATH = 'open:path',
  OPEN_WEBSITE = 'open:website',

  // path
  PATH_SYSTEM = 'path:system',
  PATH_HOME = 'path:home',
  PATH_USER = 'path:user',
  PATH_JOIN = 'path:join',
  PATH_RESOLVE = 'path:resolve',

  // plugin
  PLUGIN_INSTALL = 'plugin:install',
  PLUGIN_UNINSTALL = 'plugin:uninstall',
  PLUGIN_START = 'plugin:start',
  PLUGIN_STOP = 'plugin:stop',

  // python
  PYTHON_EXECUTE = 'python:execute',

  // shortcut
  SHORTCUTS_IS_REGISTERD = 'shortcuts:is-registered',
  SHORTCUT_REGISTER = 'shortcut:register',
  SHORTCUT_UNREGISTER = 'shortcut:unregister',
  SHORTCUT_CLEAR = 'shortcut:clear',

  // system
  SYSTEM_ARCH = 'system:arch',
  SYSTEM_PLATFORM = 'system:platform',
  /** 系统关机（TV 模式电源按钮） */
  SYSTEM_SHUTDOWN = 'system:shutdown',

  // update
  UPDATE_AVAILABLE = 'update:available',
  UPDATE_DOWNLOAD_PROGRESS = 'update:download-progress',
  UPDATE_DOWNLOADED = 'update:update-downloaded',
  UPDATE_ERROR = 'update:error',
  UPDATE_NOT_AVAILABLE = 'update:not-available',
  UPDATE_CHECK = 'update:check',
  UPDATE_INSTALL = 'update:install',
  UPDATE_DOWNLOAD = 'update:download',

  // webview
  WEBVIEW_SPELL_CHECK = 'webview:spell-check',
  WEBVIEW_LINK_BLOCK = 'webview:link-block',
  WEBVIEW_LINK_BLOCK_RELAY = 'webview:link-block-relay',
  WEBVIEW_HEADER_BLOCK = 'webview:header-block',
  WEBVIEW_SEARCH_HOTKEY = 'webview:search-hotkey',

  // window
  WINDOW_CLOSE = 'window:close',
  WINDOW_MIN = 'window:min',
  WINDOW_MAX = 'window:max',
  WINDOW_PIN = 'window:pin',
  WINDOW_SIZE = 'window:size',
  WINDOW_FULLSCREEN = 'window:fullscreen',
  WINDOW_POSITION = 'window:position',
  WINDOW_DRAG = 'window:drag',
  WINDOW_DESTROY = 'window:destroy',
  WINDOW_DESTROY_RELAY = 'window:destroy-relay',
  WINDOW_HIDE = 'window:hide',
  WINDOW_SHOW = 'window:show',
  WINDOW_STATUS = 'window:status',

  WINDOW_PLAYER = 'window:player',

  /* ---------- 语音遥控（VoiceService） ---------- */
  /** whisper 二进制/模型就绪检查与按需下载 */
  VOICE_READY = 'voice:ready',
  /** 转写 16k wav（ArrayBuffer → 识别文本） */
  VOICE_TRANSCRIBE = 'voice:transcribe',
  /** 二进制/模型就绪状态查询（设置页展示） */
  VOICE_STATUS = 'voice:status',

  /* ---------- 家长控制 ---------- */
  /** 删除 PIN（须 PIN 验证通过；同时关闭儿童模式） */
  PARENTAL_CLEAR_PIN = 'parental:clear-pin',
  WINDOW_MAIN = 'window:main',
  WINDOW_BROWSER = 'window:browser',

  // mpv 外置播放器
  MPV_CONTROL = 'mpv:control',
  MPV_STATUS = 'mpv:status',

  // 渲染层界面模式通知（TV/桌面切换，主进程据此判定生效模式）
  TV_MODE_CHANGE = 'tv:mode-change',

  // TV 设置：WiFi / 蓝牙管理（nmcli / bluetoothctl）
  NETWORK_WIFI_LIST = 'network:wifi-list',
  NETWORK_WIFI_CONNECT = 'network:wifi-connect',
  NETWORK_WIFI_DISCONNECT = 'network:wifi-disconnect',
  NETWORK_WIFI_STATUS = 'network:wifi-status',
  NETWORK_BT_STATUS = 'network:bt-status',
  NETWORK_BT_LIST = 'network:bt-list',
  NETWORK_BT_NEW = 'network:bt-new',
  NETWORK_BT_SCAN_START = 'network:bt-scan-start',
  NETWORK_BT_CONNECT = 'network:bt-connect',
  NETWORK_BT_DISCONNECT = 'network:bt-disconnect',
}
