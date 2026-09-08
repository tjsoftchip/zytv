/**
 * 本地影视库媒体源（M1-2/M1-4）。
 *
 * 媒体源 = 一个可扫描的目录/文件源；持久化于 tbl_setting 的 mediaSources 键
 * （KV 数组，模式同 @shared/types/music 的 IMusicCustomSource）。
 * 扫描入库时以源 id 作为 tbl_media.siteId 写入，隔离各源条目（siteId='' 表示不分源）。
 */
export type MediaSourceType = 'local' | 'smb' | 'nfs' | 'webdav';

export interface IMediaSource {
  /** 源 id（写库时生成；同时作为入库条目的 siteId） */
  id: string;
  /** 展示名（设置页"媒体源"分区展示） */
  name: string;
  /** 类型：local=本机目录；smb/nfs=系统挂载后以 local 目录扫描；webdav=网络文件源（后续批次） */
  type: MediaSourceType;
  /** 扫描根目录/地址 */
  path: string;
  /** 是否启用（isActive=false 时扫描/列表跳过） */
  isActive: boolean;
  /** 最近一次扫描完成时间（ms；供增量扫描与 UI 展示） */
  lastScannedAt?: number;
  createdAt: number;
}
