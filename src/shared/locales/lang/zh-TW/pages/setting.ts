export default {
  title: '設置',
  tv: {
    group: {
      base: '基礎',
      host: '影音主機',
      play: '播放',
      live: '直播',
      sync: '進度同步',
    },
    base: {
      hardwareAcceleration: '硬件加速',
      autoLaunch: '開機自啟',
      dlnaReceiver: 'DLNA 投屏收端',
      cecRemote: 'CEC 遙控（電視遙控器）',
      cecUnavailable: '未偵測到 CEC/紅外遙控裝置（需 Linux 主機 + /dev/input 輸入裝置）',
      epgSource: 'EPG 來源',
    },
    play: {
      player: '播放器',
      autoNext: '自動連播',
    },
    live: {
      defaultIptv: '默認 IPTV 源',
    },
    network: {
      title: '網絡',
      wifi: 'WiFi 網絡',
      bluetooth: '藍牙',
      wifiScanning: '掃描中…',
      wifiEmpty: '未發現可用網絡',
      wifiConnected: '已連接',
      wifiIp: 'IP 位址',
      wifiPassword: '輸入 WiFi 密碼',
      wifiOpen: '開放網絡',
      wifiFail: '連接失敗',
      wifiWrongPassword: '密碼錯誤，請重試',
      btUnavailable: '藍牙不可用（BlueZ 服務未執行或無適配器）',
      btPowered: '已開啟',
      btOff: '已關閉',
      btScan: '掃描設備',
      btNone: '未發現設備（請先開啟設備配對模式再掃描）',
      btPaired: '已配對',
      btConnected: '已連接',
      btFail: '連接失敗',
      disconnect: '斷開',
      connect: '連接',
      refresh: '重新整理',
    },
    source: {
      defaultSite: '默認影視源',
      defaultAnalyze: '默認解析源',
      importType: '導入類型',
      importPutType: '導入方式',
      import: '配置導入',
    },
    web: {
      tip: '瀏覽器訪問 {0} 可觀影和設置（同一局域網內任意設備）',
      tvbox: 'TVBox 接入：{0}（在 TVBox/影視倉等 App 的配置地址中填入，即可使用本機已啟用的影視、直播與解析源）',

      portal: '極簡門戶：{0}（老電視自帶瀏覽器直接打開，即可瀏覽和播放本機影視源）',
      remote: '手機遙控：{0}（配對碼 {1}；同一區域網內手機瀏覽器開啟即可遙控本機 TV）',
      remoteRefresh: '重新產生配對碼',
    },
  },
  nav: {
    baseConfig: '基礎配置',
    dataManage: '數據配置',
    filmSource: '影視配置',
    liveSource: '直播配置',
    parseSource: '解析配置',
    ktv: 'KTV 配置',
    musicSource: '音樂配置',
    mediaSource: '媒體庫配置',
  },

  library: {
    nameLabel: '來源名稱',
    pathLabel: '目錄路徑',
    pathHint: '本機已掛載目錄（SMB/NFS 先系統掛載，再以本機目錄新增）；掃描結果進入本地影視庫',
    typeLocal: '本機目錄',
    colPath: '路徑',
    colScanned: '最近掃描',
    neverScanned: '未掃描',
    scanOk: '掃描完成：共 {0} 個檔案，刮削成功 {1}，失敗 {2}',
  },
  music: {
    builtinTitle: '內建平台源',
    builtinHint: '內建源隨接入批次開放（kw/kg/tx/wy/mg…），目前展示可用狀態',
    customTitle: '自訂聚合源',
    customHint:
      'musicfree：自帶搜尋的外掛；userApi：lx 腳本（僅 URL 解析）；http：HTTP 聚合介面。可匯入清單 JSON 批量接入，列內可啟停/刪除',
    typeMusicFree: 'MusicFree 外掛',
    typeUserApi: '腳本(userApi)',
    typeHttp: 'HTTP 聚合',
    notImplemented: '待接入',
    implemented: '已接入',
    disabled: '已停用',
    addCustom: '新增自訂源',
    checkOk: '源檢測通過',
    nameLabel: '源名稱',
    typeLabel: '源類型',
    apiLabel: '源位址',
  },
  ktv: {
    dir: {
      title: 'KTV 產物 / 歌詞保存目錄',
      current: '當前目錄',
      defaultTip: '默認目錄（用戶數據目錄 ktv/songs）',
      customTip: '自定義目錄：分析產物（變調/變速音頻、轉錄文件）與歌詞均保存於此，按歌曲 hash 命名',
      hint: '修改後僅新分析/新下載的內容寫入新目錄；舊目錄中的歷史產物與歌詞不會被移動或刪除，可自行拷貝後刪除。',
      choose: '選擇目錄',
      open: '打開目錄',
      restore: '恢復默認',
    },
    library: {
      title: '音樂源檔案目錄',
      placeholder: '不設定則不自動下載到本機',
      hint: '設定後從音樂頁點選「KTV點歌」時，歌曲音訊會自動下載到此目錄，供 KTV 播放器離線使用。',
    },
  },
  base: {
    bossKey: '老板鍵',
    timeout: '超時',
    zoom: {
      title: '縮放',
      levelMap: {
        small: '小',
        standard: '標準',
        large: '大',
      },
    },
    hot: {
      title: '熱榜',
      map: {
        baidu: '百度',
        douban: '豆瓣',
        enlightent: '雲合',
        hisense: '海信',
        huantv: '歡網',
        kylive: '酷雲',
        komect: '移動愛家',
        quark: '誇克',
      },
    },
    association: {
      title: '聯想',
      map: {
        douban: '豆瓣',
        hisense: '海信',
        komect: '移動愛家',
        iqiyi: '愛奇藝',
        snm: '喜粵TV',
      },
    },
    site: {
      title: '站點',
      search: {
        local: '本站',
        group: '組內',
        all: '全部',
      },
      filter: '過濾',
    },
    live: {
      ipMark: '網絡標識',
      delay: '延遲',
      thumbnail: '縮略圖',
      popup: {
        thumbnail: '請前往 [實驗室->擴展程序->環境] 安裝ffmpeg和ffprobe 以啟用縮略圖功能',
      },
    },
    player: {
      title: '播放器',
      barrage: '彈幕',
      command: '命令',
      sniffer: '嗅探',
    },
    security: {
      title: '安全',
      proxy: '網絡代理',
      ua: '用戶代理',
      dns: '域名解析',
    },
    permission: {
      title: '權限',
      autoLaunch: '開機自啟',
      windowPosition: '窗口位置',
      debug: '調試模式',
      hardwareAcceleration: '硬件加速',
    },
    other: {
      title: '其他',
      factoryReset: '恢復出廠',
      checkUpdate: '檢查更新',
      disclaimer: '用戶協議',
      license: '開源軟件聲明',
    },
  },
  message: {
    willReboot: '應用即將重啟',
    effectReboot: '重啟應用後生效',
    partialReboot: '部分模塊重啟應用後生效',
  },
  sniffer: {
    title: '嗅探',
    typeMap: {
      puppeteer: '自動化',
      thirdParty: '三方接入',
    },
  },
  barrage: {
    title: '彈幕',
    param: {
      base: '基礎參數',
      map: '映射參數',
    },
    tip: {
      map: '對應彈幕返回的位置, 下標從0開始',
    },
    field: {
      key: '數據',
      support: '線路',
      type: '滾動',
      text: '彈幕',
      time: '時間',
      color: '顏色',
    },
    popup: {
      url: `需配置參數{'{'}id{'}'}(標識需查詢彈幕ID)`,
      nested: '嵌套取值使用點號(.)分隔',
    },
  },
  ua: {
    title: 'User-Agent',
    topTip: '模擬用戶代理',
    bottomTip: '推薦chrome, 空使用系統默認',
  },
  proxy: {
    title: '代理',
    typeMap: {
      system: '系統代理',
      custom: '自定義代理',
      direct: '不使用代理',
    },
    field: {
      url: '代理地址',
      bypass: '繞過規則',
    },
    placeholder: {
      url: 'socks5://127.0.0.1:6153',
      bypass: 'localhost,127.0.0.1,::1',
    },
  },
  dns: {
    title: 'DNS-over-HTTP',
    topTip: '使用安全DNS',
    bottomTip: '推薦騰訊, 空使用系統默認',
  },
  factoryReset: {
    title: '恢復出廠',
    content: '你確定要恢復出廠嗎? 確認後將擦除所有數據。',
  },
  data: {
    title: '數據管理',
    override: '覆蓋',
    additional: '追加',
    config: {
      title: '配置',
      field: {
        url: '接口',
      },
      popup: {
        override: '原有數據將清除，確認配置嗎',
        additional: '原有數據上追加，確認配置嗎',
        clear: '選中數據將被刪除, 確認操作嗎',
      },
    },
    configImport: {
      title: '數據導入',
      complete: {
        title: '完整配置',
        tips: {
          1: '追加數據時唯一字段(id/key)存在衝突將認為是髒數據會導致無法導入。',
          2: '請嚴格按照對應版本數據格式進行配置, 否則可能導致數據錯誤甚至應用無法使用。',
        },
      },
      simple: {
        title: '快捷配置',
        field: {
          typeMap: {
            catvod: 'Catvod',
            drpy: 'Drpy(js0)',
            tvbox: 'Tvbox',
            lxmusic: 'lxmusic(音樂-僅解析)',
            freemusic: 'freemusic(音樂-可搜尋)',
          },
        },
        tips: {
          1: '追加數據時唯一字段(id/key)存在衝突將認為是髒數據會導致無法導入。',
        },
      },
    },
    configExport: {
      title: '數據導出',
    },
    clearData: {
      title: '數據清理',
    },
    sync: {
      title: '數據同步',
      field: {
        typeMap: {
          icloud: 'iCloud',
          webdav: 'WebDav',
        },
        url: '地址',
        username: '用戶名',
        password: '授權碼',
        autoSync: '自動同步',
      },
      action: {
        backup: '備份到雲端',
        resume: '從雲端恢復',
      },
      popup: {
        backup: '雲端數據將被覆蓋, 確認操作嗎?',
        resume: '本地數據將被覆蓋, 確認操作嗎?',
      },
      progress: {
        lastSyncAt: '上次同步',
        never: '從未同步',
        devices: '已同步 {n} 台設備',
        pull: '拉取進度',
        push: '上傳進度',
        pullPopup: '將合併雲端觀看進度到本地, 確認操作嗎?',
        pushPopup: '將本地觀看進度合併上傳雲端, 確認操作嗎?',
      },
    },
  },
  update: {
    title: '檢查更新',
    noUpdate: '當前已經是最新版本',
    latestVersion: '最新版本',
    changelog: '更新日誌',
    errorlog: '出錯日誌',
    downloadProcess: '已下載 {0}%',
    message: {
      downloaded: '安裝包下載完成',
    },
  },
};
