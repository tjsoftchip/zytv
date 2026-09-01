import { beforeEach, describe, expect, it } from 'vitest';

import { clearPinyinNames, mergeCandidates, searchCandidates, seedPinyinNames } from '../pinyin';

describe('tv pinyin searchCandidates', () => {
  beforeEach(() => {
    clearPinyinNames();
  });

  it('首字母查询：严格逐字组合优先，同级内按整词拼音字母序排列', () => {
    seedPinyinNames(['夫人', '法人', '犯人', '非自然死亡']);
    const result = searchCandidates('fr', 20);
    // 犯人 fanren < 法人 faren < 夫人 furen（同为 f+r 严格组合，按拼音字母序）
    expect(result.indexOf('犯人')).toBeLessThan(result.indexOf('法人'));
    expect(result.indexOf('法人')).toBeLessThan(result.indexOf('夫人'));
    // 非自然死亡 fei·zi·ran 命中 fr 跳过了音节，必须排在所有严格组合之后
    expect(result.indexOf('非自然死亡')).toBeGreaterThan(result.indexOf('夫人'));
  });

  it('全拼查询：完整音节逐字匹配的候选排最前', () => {
    seedPinyinNames(['夫人', '芙蓉镇']);
    const result = searchCandidates('furen', 20);
    expect(result[0]).toBe('夫人');
  });

  it('同层级多候选按拼音字母序：fengyu 在 fengyun 前', () => {
    seedPinyinNames(['风云', '风雨']);
    const result = searchCandidates('fy', 20);
    expect(result[0]).toBe('风雨');
  });

  it('完整音节输入给出单字候选，且不被词表外无关词污染', () => {
    const result = searchCandidates('men', 14);
    expect(result).toContain('门');
    // "哆啦A梦/盗梦空间"是任意位置子串误命中，不得出现在前缀匹配结果里
    expect(result).not.toContain('哆啦A梦');
    expect(result).not.toContain('盗梦空间');
  });

  it('多音字首字母：传(chuan/zhuàn) 应同时支持 c/z 首字母对齐', () => {
    seedPinyinNames(['凡人修仙传']);
    // "凡人修仙传" 首字母 frxxz（传取 zhuàn 读音）必须命中
    expect(searchCandidates('frxxz', 14)).toContain('凡人修仙传');
    // 同一词的 c 首字母（传取 chuán 读音）也应命中
    expect(searchCandidates('frxxc', 14)).toContain('凡人修仙传');
  });

  it('静态词表包含热门片名：不依赖首页热播注入也能命中（frxxz → 凡人修仙传）', () => {
    // 用户场景：TV 软键盘拼音输入，源站不支持拼音搜索时，候选必须来自静态词表
    expect(searchCandidates('frxxz', 14)).toContain('凡人修仙传');
    expect(searchCandidates('fanrenxiuxianchuan', 14)).toContain('凡人修仙传');
  });
});

describe('tv pinyin mergeCandidates', () => {
  it('源站实时结果优先于本地候选', () => {
    // 模拟源站实时搜索命中（本地词表没有的热播新片）+ 本地兜底
    expect(mergeCandidates(['武神主宰'], ['武动乾坤', '武神主宰'], 12)).toEqual(['武神主宰', '武动乾坤']);
  });

  it('去重保序：本地与源站重复项只保留源站位置', () => {
    expect(mergeCandidates(['凡人修仙传', '斗破苍穹'], ['斗破苍穹', '斗罗大陆'], 12)).toEqual([
      '凡人修仙传',
      '斗破苍穹',
      '斗罗大陆',
    ]);
  });

  it('源站为空时回退本地候选', () => {
    expect(mergeCandidates([], ['夫人', '芙蓉镇'], 12)).toEqual(['夫人', '芙蓉镇']);
  });

  it('本地为空时只展示源站结果', () => {
    expect(mergeCandidates(['凡人修仙传'], [], 12)).toEqual(['凡人修仙传']);
  });

  it('按 limit 截断且过滤空串', () => {
    expect(mergeCandidates(['a', '', 'b'], ['c', 'd'], 2)).toEqual(['a', 'b']);
  });
});
