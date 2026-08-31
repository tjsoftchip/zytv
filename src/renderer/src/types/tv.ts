/**
 * TV 模式共享类型
 */

/** 影视海报条目（首页/分类列表共用） */
export interface TvFilmItem {
  id: string;
  name: string;
  cover?: string;
  remarks?: string;
}

/** CMS 分类（分类列表页） */
export interface TvCmsClass {
  type_id: string;
  type_name: string;
}
