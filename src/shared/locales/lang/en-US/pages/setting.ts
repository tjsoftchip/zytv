export default {
  title: 'Setting',
  tv: {
    group: {
      base: 'Base',
      host: 'Media Host',
      play: 'Play',
      live: 'Live',
      sync: 'Progress Sync',
      parental: 'Parental Control',
    },
    parental: {
      setPin: 'Set PIN',
      clearPin: 'Clear PIN',
      enabled: 'Kids Mode',
      dailyLimit: 'Daily Watch Limit',
      pinInvalid: 'PIN must be 4-8 digits',
      pinWrong: 'PIN verification failed',
      pinRequired: 'Set a PIN first',
      limitSaved: 'Daily watch limit set to {0} minutes',
      lockedTitle: 'Daily watch time is used up',
      lockedDesc: 'Take a break, see you tomorrow',
      unlock: 'Parental Unlock',
      pinSet: 'Set',
      pinNotSet: 'Not set',
      minutes: '{0} min',
      noLimit: 'No limit',
      enabledOn: 'Kids Mode on',
    },
    base: {
      hardwareAcceleration: 'Hardware Acceleration',
      autoLaunch: 'Auto Launch',
      dlnaReceiver: 'DLNA receiver (cast to TV)',
      cecRemote: 'CEC remote (TV remote control)',
      cecUnavailable: 'No CEC/IR remote input device detected (requires Linux + /dev/input)',
      epgSource: 'EPG Source',
    },
    play: {
      player: 'Player',
      autoNext: 'Auto Next',
    },
    live: {
      defaultIptv: 'Default IPTV Source',
    },
    network: {
      title: 'Network',
      wifi: 'WiFi Networks',
      bluetooth: 'Bluetooth',
      wifiScanning: 'Scanning…',
      wifiEmpty: 'No networks found',
      wifiConnected: 'Connected',
      wifiIp: 'IP Address',
      wifiPassword: 'Enter WiFi password',
      wifiOpen: 'Open network',
      wifiFail: 'Connection failed',
      wifiWrongPassword: 'Wrong password, try again',
      btUnavailable: 'Bluetooth unavailable (BlueZ not running or no adapter)',
      btPowered: 'On',
      btOff: 'Off',
      btScan: 'Scan devices',
      btNone: 'No devices found (put the device in pairing mode first)',
      btPaired: 'Paired',
      btConnected: 'Connected',
      btFail: 'Connection failed',
      disconnect: 'Disconnect',
      connect: 'Connect',
      refresh: 'Refresh',
    },
    source: {
      defaultSite: 'Default Film Source',
      defaultAnalyze: 'Default Parse Source',
      importType: 'Import Type',
      importPutType: 'Import Mode',
      import: 'Import Config',
    },
    web: {
      tip: 'Visit {0} in a browser to watch and configure (any device on the same LAN)',
      tvbox:
        'TVBox config: {0} (paste into TVBox-compatible apps to use the film, live and parse sources enabled on this machine)',

      portal:
        'Legacy portal: {0} (open it in the built-in browser of old TVs to browse and play sources on this machine)',
      remote: 'Phone remote: open {0} on a phone in the same LAN to control the TV (pair code {1})',
      remoteRefresh: 'Refresh code',
    },
  },
  nav: {
    baseConfig: 'Base Config',
    dataManage: 'Data Manage',
    filmSource: 'Film Config',
    liveSource: 'Live Config',
    parseSource: 'Parse Config',
    ktv: 'KTV Config',
    musicSource: 'Music Config',
    mediaSource: 'Media Library',
  },

  library: {
    nameLabel: 'Source name',
    pathLabel: 'Folder path',
    pathHint:
      'A folder mounted on this machine (mount SMB/NFS first, then add it as a local folder). Scans go into the local media library.',
    typeLocal: 'Local folder',
    colPath: 'Path',
    colScanned: 'Last scanned',
    neverScanned: 'Never',
    scanOk: 'Scan done: {0} files, {1} scraped, {2} failed',
  },
  music: {
    builtinTitle: 'Built-in Sources',
    builtinHint: 'Built-in sources are enabled in batches (kw/kg/tx/wy/mg…); status shown below',
    customTitle: 'Custom Aggregate Sources',
    customHint:
      'musicfree: self-search plugin; userApi: lx script (URL resolve only); http: HTTP aggregate endpoint. Import a manifest JSON to add sources in bulk; toggle/delete per row',
    typeMusicFree: 'MusicFree plugin',
    typeUserApi: 'Script (userApi)',
    typeHttp: 'HTTP aggregate',
    notImplemented: 'Pending',
    implemented: 'Ready',
    disabled: 'Disabled',
    addCustom: 'Add custom source',
    checkOk: 'Source check passed',
    nameLabel: 'Source name',
    typeLabel: 'Source type',
    apiLabel: 'Source URL',
  },
  ktv: {
    dir: {
      title: 'KTV Artifacts / Lyrics Save Directory',
      current: 'Current Directory',
      defaultTip: 'Default directory (user data dir ktv/songs)',
      customTip:
        'Custom directory: analysis artifacts (key/tempo stems, transcripts) and lyrics are saved here, named by song hash',
      hint: 'Only newly analyzed/downloaded content is written to the new directory after this change; existing artifacts and lyrics in the old directory are NOT moved or deleted — copy then remove them yourself if needed.',
      choose: 'Choose Directory',
      open: 'Open Directory',
      restore: 'Restore Default',
    },
    library: {
      title: 'Music Source File Directory',
      placeholder: 'Leave empty to skip auto-download',
      hint: 'When set, clicking "Add to KTV" on the music page will auto-download audio to this directory for offline KTV playback.',
    },
  },
  base: {
    bossKey: 'BossKey',
    timeout: 'Timeout',
    zoom: {
      title: 'Zoom',
      levelMap: {
        small: 'Small',
        standard: 'Standard',
        large: 'Large',
      },
    },

    hot: {
      title: 'Hot',
      map: {
        baidu: 'Baidu',
        douban: 'Douban',
        enlightent: 'Enlightent',
        hisense: 'Hisense',
        huantv: 'HuanTV',
        kylive: 'Kylive',
        komect: 'Komect',
        quark: 'Quark',
      },
    },
    association: {
      title: 'Association',
      map: {
        douban: 'Douban',
        hisense: 'Hisense',
        komect: 'Komect',
        iqiyi: 'Iqiyi',
        snm: 'Snm',
      },
    },
    site: {
      title: 'Site',
      search: {
        local: 'Local',
        group: 'Group',
        all: 'All',
      },
      filter: 'Filter',
    },
    live: {
      ipMark: 'IP Mark',
      delay: 'Delay',
      thumbnail: 'Thumbnail',
      popup: {
        thumbnail:
          'Please go to [Lab->Extension Manager->Environment] to install ffmpeg and ffprobe to enable the thumbnail function',
      },
    },
    player: {
      title: 'Player',
      barrage: 'Barrage',
      command: 'Command',
      sniffer: 'Sniffer',
    },
    security: {
      title: 'Security',
      proxy: 'Network Proxy',
      ua: 'User Agent',
      dns: 'DNS',
    },
    permission: {
      title: 'Permission',
      autoLaunch: 'Auto Launch',
      windowPosition: 'Window Position',
      debug: 'Debug Mode',
      hardwareAcceleration: 'Hardware Acceleration',
    },
    other: {
      title: 'Other',
      factoryReset: 'Factory Reset',
      checkUpdate: 'Check Update',
      disclaimer: 'Privacy Policy',
      license: 'License',
    },
  },
  message: {
    willReboot: 'Application is about to restart',
    effectReboot: 'Restart the application to take effect',
    partialReboot: 'Restarting the relevant modules will take effect',
  },
  sniffer: {
    title: 'Sniffer',
    typeMap: {
      puppeteer: 'Automate',
      thirdParty: 'Third Party',
    },
  },
  barrage: {
    title: 'Barrage',
    param: {
      base: 'Basic Params',
      map: 'Mapping Params',
    },
    tip: {
      map: 'The position corresponding to the barrage return, starting from index 0.',
    },
    field: {
      key: 'Data',
      support: 'Line',
      type: 'Scroll',
      text: 'Barrage',
      time: 'Time',
      color: 'Color',
    },
    popup: {
      url: `Configuration params {'{'}id{'}'} is required (the id needs to be queried for the name of the barrage id).`,
      nested: 'Nested values are accessed using dot notation (.)',
    },
  },
  ua: {
    title: 'User-Agent',
    topTip: 'Emulate User Agent',
    bottomTip: 'Recommend Chrome, empty use system default',
  },
  proxy: {
    title: 'Proxy',
    typeMap: {
      system: 'System',
      custom: 'Custom',
      direct: 'Direct',
    },
    field: {
      url: 'Proxy',
      bypass: 'Bypass',
    },
    placeholder: {
      url: 'socks5://127.0.0.1:6153',
      bypass: 'localhost,127.0.0.1,::1',
    },
  },
  dns: {
    title: 'DNS-over-HTTP',
    topTip: 'Using Secure DNS',
    bottomTip: 'Recommend Tencent, empty use system default',
  },
  factoryReset: {
    title: 'Factory Reset',
    content: 'Are you sure you want to restore the factory? Confirmation will erase all data.',
  },
  data: {
    title: 'Data Mange',
    override: 'Override',
    additional: 'Additional',
    config: {
      title: 'Config',
      field: {
        url: 'Url',
      },
      popup: {
        override: 'Original data will be erased.',
        additional: 'Additions to original data.',
        clear: 'The selected type will be erased data.',
      },
    },
    configImport: {
      title: 'Data Import',
      complete: {
        title: 'Complete',
        tips: {
          1: 'When adding data, if there is a conflict with the unique field (id/key), it will be considered dirty data and will cause the import to fail.',
          2: 'Please strictly follow the corresponding version data format for configuration, otherwise it may cause data errors or even make the application unusable.',
        },
      },
      simple: {
        title: 'Simple',
        field: {
          typeMap: {
            catvod: 'Catvod',
            drpy: 'Drpy(js0)',
            tvbox: 'Tvbox',
            lxmusic: 'lxmusic (music, resolve only)',
            freemusic: 'freemusic (music, searchable)',
          },
        },
        tips: {
          1: 'When adding data, if there is a conflict with the unique field (id/key), it will be considered dirty data and will cause the import to fail.',
        },
      },
    },
    configExport: {
      title: 'Data Export',
    },
    clearData: {
      title: 'Data Clear',
    },
    sync: {
      title: 'Data Sync',
      field: {
        typeMap: {
          icloud: 'iCloud',
          webdav: 'WebDav',
        },
        url: 'Url',
        username: 'Username',
        password: 'Password',
        autoSync: 'Auto Sync',
      },
      action: {
        backup: 'Back up to cloud',
        resume: 'Resume from cloud',
      },
      popup: {
        backup: 'Cloud data will be overwritten, Confirm operation?',
        resume: 'Local data will be overwritten, Confirm operation?',
      },
      progress: {
        lastSyncAt: 'Last sync',
        never: 'Never synced',
        devices: '{n} devices synced',
        pull: 'Pull progress',
        push: 'Push progress',
        pullPopup: 'Merge cloud watch progress into local, Confirm operation?',
        pushPopup: 'Merge local watch progress and upload to cloud, Confirm operation?',
      },
    },
  },
  update: {
    title: 'Check Update',
    noUpdate: 'You are currently using the latest version',
    latestVersion: 'Latest Version',
    changelog: 'ChangeLog',
    errorlog: 'ErrorLog',
    downloadProcess: 'Downloaded {0}%',
    message: {
      downloaded: 'The download of the installation package is complete',
    },
  },
};
