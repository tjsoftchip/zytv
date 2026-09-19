export default {
  title: '设置',
  tv: {
    group: {
      base: '基础',
      host: '影音主机',
      play: '播放',
      live: '直播',
      sync: '进度同步',
    },
    base: {
      hardwareAcceleration: '硬件加速',
      autoLaunch: '开机自启',
      dlnaReceiver: 'DLNA 投屏收端',
      cecRemote: 'CEC 遥控（电视遥控器）',
      cecUnavailable: '未检测到 CEC/红外遥控设备（需 Linux 主机 + /dev/input 输入设备）',
      epgSource: 'EPG 来源',
    },
    play: {
      player: '播放器',
      autoNext: '自动连播',
    },
    live: {
      defaultIptv: '默认 IPTV 源',
    },
    network: {
      title: '网络',
      wifi: 'WiFi 网络',
      bluetooth: '蓝牙',
      wifiScanning: '扫描中…',
      wifiEmpty: '未发现可用网络',
      wifiConnected: '已连接',
      wifiIp: 'IP 地址',
      wifiPassword: '输入 WiFi 密码',
      wifiOpen: '开放网络',
      wifiFail: '连接失败',
      wifiWrongPassword: '密码错误，请重试',
      btUnavailable: '蓝牙不可用（BlueZ 服务未运行或无适配器）',
      btPowered: '已开启',
      btOff: '已关闭',
      btScan: '扫描设备',
      btNone: '未发现设备（先开启设备配对模式再扫描）',
      btPaired: '已配对',
      btConnected: '已连接',
      btFail: '连接失败',
      disconnect: '断开',
      connect: '连接',
      refresh: '刷新',
    },
    source: {
      defaultSite: '默认影视源',
      defaultAnalyze: '默认解析源',
      importType: '导入类型',
      importPutType: '导入方式',
      import: '配置导入',
    },
    web: {
      tip: '浏览器访问 {0} 可观影和设置（同一局域网内任意设备）',
      tvbox: 'TVBox 接入：{0}（在 TVBox/影视仓等 App 的配置地址中填入，即可使用本机已启用的影视、直播与解析源）',

      portal: '极简门户：{0}（老电视自带浏览器直接打开，即可浏览和播放本机影视源）',
      remote: '手机遥控：{0}（配对码 {1}；同一局域网内手机浏览器打开即可遥控本机 TV）',
      remoteRefresh: '刷新配对码',
    },
  },
  nav: {
    baseConfig: '基础配置',
    dataManage: '数据配置',
    filmSource: '影视配置',
    liveSource: '直播配置',
    parseSource: '解析配置',
    ktv: 'KTV 配置',
    musicSource: '音乐配置',
    mediaSource: '媒体库配置',
  },

  library: {
    nameLabel: '源名称',
    pathLabel: '目录路径',
    pathHint: '本机已挂载目录（SMB/NFS 先系统挂载，再以本机目录添加）；扫描结果进入本地影视库',
    typeLocal: '本机目录',
    colPath: '路径',
    colScanned: '最近扫描',
    neverScanned: '未扫描',
    scanOk: '扫描完成：共 {0} 个文件，刮削成功 {1}，失败 {2}',
  },
  music: {
    builtinTitle: '内置平台源',
    builtinHint: '内置源随接入批次开放（kw/kg/tx/wy/mg…），当前展示可用状态',
    customTitle: '自定义聚合源',
    customHint:
      'musicfree：自带搜索的插件；userApi：lx 脚本（仅 URL 解析）；http：HTTP 聚合接口。可导入清单 JSON 批量接入，行内可启停/删除',
    typeMusicFree: 'MusicFree 插件',
    typeUserApi: '脚本(userApi)',
    typeHttp: 'HTTP 聚合',
    notImplemented: '待接入',
    implemented: '已接入',
    disabled: '已停用',
    addCustom: '添加自定义源',
    checkOk: '源检测通过',
    nameLabel: '源名称',
    typeLabel: '源类型',
    apiLabel: '源地址',
  },
  ktv: {
    dir: {
      title: 'KTV 产物 / 歌词保存目录',
      current: '当前目录',
      defaultTip: '默认目录（用户数据目录 ktv/songs）',
      customTip: '自定义目录：分析产物（变调/变速音频、转录文件）与歌词均保存于此，按歌曲 hash 命名',
      hint: '修改后仅新分析/新下载的内容写入新目录；旧目录中的历史产物与歌词不会被移动或删除，可自行拷贝后删除。',
      choose: '选择目录',
      open: '打开目录',
      restore: '恢复默认',
    },
    library: {
      title: '音乐源文件目录',
      placeholder: '不设置则不自动下载到本地',
      hint: '设置后从音乐页点击"KTV点歌"时，歌曲音频会自动下载到此目录，供 KTV 播放器离线使用。',
    },
  },
  base: {
    bossKey: '老板键',
    timeout: '超时',
    zoom: {
      title: '缩放',
      levelMap: {
        small: '小',
        standard: '标准',
        large: '大',
      },
    },
    hot: {
      title: '热榜',
      map: {
        baidu: '百度',
        douban: '豆瓣',
        enlightent: '云合',
        hisense: '海信',
        huantv: '欢网',
        kylive: '酷云',
        komect: '移动爱家',
        quark: '夸克',
      },
    },
    association: {
      title: '联想',
      map: {
        douban: '豆瓣',
        hisense: '海信',
        komect: '移动爱家',
        iqiyi: '爱奇艺',
        snm: '喜粤TV',
      },
    },
    site: {
      title: '站点',
      search: {
        local: '本站',
        group: '组内',
        all: '全部',
      },
      filter: '过滤',
    },
    live: {
      ipMark: '网络标识',
      delay: '延迟',
      thumbnail: '缩略图',
      popup: {
        thumbnail: '请前往 [实验室->扩展程序->环境] 安装ffmpeg和ffprobe 以启用缩略图功能',
      },
    },
    player: {
      title: '播放器',
      barrage: '弹幕',
      command: '命令',
      sniffer: '嗅探',
    },
    security: {
      title: '安全',
      proxy: '网络代理',
      ua: '用户代理',
      dns: '域名解析',
    },
    permission: {
      title: '权限',
      autoLaunch: '开机自启',
      windowPosition: '窗口位置',
      debug: '调试模式',
      hardwareAcceleration: '硬件加速',
    },
    other: {
      title: '其他',
      factoryReset: '恢复出厂',
      checkUpdate: '检查更新',
      disclaimer: '用户协议',
      license: '开源软件声明',
    },
  },
  message: {
    willReboot: '应用即将重启',
    effectReboot: '重启应用后生效',
    partialReboot: '部分模块重启应用后生效',
  },
  sniffer: {
    title: '嗅探',
    typeMap: {
      puppeteer: '自动化',
      thirdParty: '三方接入',
    },
  },
  barrage: {
    title: '弹幕',
    param: {
      base: '基础参数',
      map: '映射参数',
    },
    tip: {
      map: '对应弹幕返回的位置, 下标从0开始',
    },
    field: {
      key: '数据',
      support: '线路',
      type: '滚动',
      text: '弹幕',
      time: '时间',
      color: '颜色',
    },
    popup: {
      url: `需配置参数{'{'}id{'}'}(标识需查询弹幕ID)`,
      nested: '嵌套取值使用点号(.)分隔',
    },
  },
  ua: {
    title: 'User-Agent',
    topTip: '模拟用户代理',
    bottomTip: '推荐chrome, 空使用系统默认',
  },
  proxy: {
    title: '代理',
    typeMap: {
      system: '系统代理',
      custom: '自定义代理',
      direct: '不使用代理',
    },
    field: {
      url: '代理地址',
      bypass: '绕过规则',
    },
    placeholder: {
      url: 'socks5://127.0.0.1:6153',
      bypass: 'localhost,127.0.0.1,::1',
    },
  },
  dns: {
    title: 'DNS-over-HTTP',
    topTip: '使用安全DNS',
    bottomTip: '推荐腾讯, 空使用系统默认',
  },
  factoryReset: {
    title: '恢复出厂',
    content: '你确定要恢复出厂吗? 确认后将擦除所有数据。',
  },
  data: {
    title: '数据管理',
    override: '覆盖',
    additional: '追加',
    config: {
      title: '配置',
      field: {
        url: '接口',
      },
      popup: {
        override: '原有数据将清除，确认配置吗',
        additional: '原有数据上追加，确认配置吗',
        clear: '选中数据将被删除, 确认操作吗',
      },
    },
    configImport: {
      title: '数据导入',
      complete: {
        title: '完整配置',
        tips: {
          1: '追加数据时唯一字段(id/key)存在冲突将认为是脏数据会导致无法导入。',
          2: '请严格按照对应版本数据格式进行配置, 否则可能导致数据错误甚至应用无法使用。',
        },
      },
      simple: {
        title: '快捷配置',
        field: {
          typeMap: {
            catvod: 'Catvod',
            drpy: 'Drpy(js0)',
            tvbox: 'Tvbox',
            lxmusic: 'lxmusic(音乐-仅解析)',
            freemusic: 'freemusic(音乐-可搜索)',
          },
        },
        tips: {
          1: '追加数据时唯一字段(id/key)存在冲突将认为是脏数据会导致无法导入。',
        },
      },
    },
    configExport: {
      title: '数据导出',
    },
    clearData: {
      title: '数据清理',
    },
    sync: {
      title: '数据同步',
      field: {
        typeMap: {
          icloud: 'iCloud',
          webdav: 'WebDav',
        },
        url: '地址',
        username: '用户名',
        password: '授权码',
        autoSync: '自动同步',
      },
      action: {
        backup: '备份到云端',
        resume: '从云端恢复',
      },
      popup: {
        backup: '云端数据将被覆盖, 确认操作吗?',
        resume: '本地数据将被覆盖, 确认操作吗?',
      },
      progress: {
        lastSyncAt: '上次同步',
        never: '从未同步',
        devices: '已同步 {n} 台设备',
        pull: '拉取进度',
        push: '上传进度',
        pullPopup: '将合并云端观看进度到本地, 确认操作吗?',
        pushPopup: '将本地观看进度合并上传云端, 确认操作吗?',
      },
    },
  },
  update: {
    title: '检查更新',
    noUpdate: '当前已经是最新版本',
    latestVersion: '最新版本',
    changelog: '更新日志',
    errorlog: '出错日志',
    downloadProcess: '已下载 {0}%',
    message: {
      downloaded: '安装包下载完成',
    },
  },
};
