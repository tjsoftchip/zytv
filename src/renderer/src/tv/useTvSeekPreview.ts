/**
 * TV 播放页方向键长按快进/快退的连续触发调度。
 *
 * 按住方向键时，浏览器会以 ~500ms 的 keydown 重复间隔（repeat=true）持续派发事件。
 * 这里用显式定时器实现"间隔递减"的连续 seek：首次立即触发，随后 380ms 开始重复，
 * 每次重复后把间隔乘以 0.8（下限 90ms），模拟 TVBox 长按越按越快的体感。
 */
/** 点按跳转秒数 */
const SEEK_STEP = 10;
/** 长按判定阈值（ms）：按下超过该时长视为长按滑动 */
const LONG_PRESS_DELAY = 400;
/** 长按滑动：每个 tick 累积的秒数（模拟滑动播放条） */
const SEEK_SLIDE_STEP = 5;
/** 长按滑动 tick 间隔（ms） */
const SEEK_SLIDE_INTERVAL = 120;

export interface TvSeekPreviewOptions {
  /** 当前播放时间（秒） */
  getTime: () => number;
  /** 视频总时长（秒），未就绪时为 0 */
  getDuration: () => number;
  /** 执行跳转 */
  seek: (time: number) => void;
  /** OSD 提示回调 */
  showOsd: (msg: string, duration?: number) => void;
}

export function useTvSeekPreview({ getTime, getDuration, seek, showOsd }: TvSeekPreviewOptions) {
  const clampTime = (time: number): number => Math.max(0, Math.min(getDuration() || 0, time));

  const formatTime = (sec: number): string => {
    if (!Number.isFinite(sec) || sec < 0) return '00:00';
    const s = Math.floor(sec % 60);
    const m = Math.floor((sec / 60) % 60);
    const h = Math.floor(sec / 3600);
    const pad = (n: number): string => String(n).padStart(2, '0');
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  };

  /** 当前长按方向：1 快进 / -1 快退 / 0 无 */
  let direction: 1 | -1 | 0 = 0;
  /** 长按预览目标时间（秒） */
  let previewTarget = 0;
  /** 长按判定定时器 */
  let longPressTimer: number | undefined;
  /** 长按滑动 tick 定时器 */
  let slideTimer: number | undefined;

  /**
   * 按下方向键：
   * - 点按（400ms 内松开）：立即跳 10s
   * - 长按：进入滑动预览模式，期间只更新 OSD 目标时间、不实际 seek，
   *   直到松开按键才真正 seek 到最终位置（避免长按期间反复跳转卡顿、白传流量）
   */
  const start = (delta: 1 | -1): void => {
    // keydown 会随按住持续重复触发，已在预览中则忽略
    if (direction !== 0) return;
    direction = delta;
    previewTarget = clampTime(getTime() + delta * SEEK_STEP);

    longPressTimer = window.setTimeout(() => {
      longPressTimer = undefined;
      // 进入长按滑动预览：只更新目标时间 OSD，不 seek
      slideTimer = window.setInterval(() => {
        previewTarget = clampTime(previewTarget + delta * SEEK_SLIDE_STEP);
        showOsd(`${delta > 0 ? '⏩' : '⏪'} ${formatTime(previewTarget)}`, 800);
      }, SEEK_SLIDE_INTERVAL);
    }, LONG_PRESS_DELAY);
  };

  /** 松开方向键：点按立即跳 10s；长按 seek 到最终目标并停止预览 */
  const end = (): void => {
    if (direction === 0) return;
    const delta = direction;

    if (longPressTimer !== undefined) {
      // 点按：400ms 内松开，立即跳 10s
      window.clearTimeout(longPressTimer);
      longPressTimer = undefined;
      const target = clampTime(getTime() + delta * SEEK_STEP);
      seek(target);
      showOsd(`${delta > 0 ? '+' : '-'}${SEEK_STEP}s  ${formatTime(target)}`);
    } else if (slideTimer !== undefined) {
      // 长按：松开时 seek 到最终目标位置
      window.clearInterval(slideTimer);
      slideTimer = undefined;
      const target = clampTime(previewTarget);
      seek(target);
      showOsd(`${delta > 0 ? '⏩' : '⏪'} ${formatTime(target)}`, 1000);
    }

    direction = 0;
  };

  /** 兜底停止（卸载/打断时调用）：清定时器并复位状态 */
  const stop = (): void => {
    if (longPressTimer !== undefined) {
      window.clearTimeout(longPressTimer);
      longPressTimer = undefined;
    }
    if (slideTimer !== undefined) {
      window.clearInterval(slideTimer);
      slideTimer = undefined;
    }
    direction = 0;
  };

  /** keyup 处理：仅响应左右方向键松开 */
  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    end();
  };

  return { start, end, stop, onKeyUp };
}
