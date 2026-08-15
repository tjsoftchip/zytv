/**
 * 运行环境判定：浏览器（非 Electron，即 Web/Server 模式）时 API 走同源，
 * 桌面 Electron 与服务端（main 进程无 window）继续用构建时注入的地址。
 * 这样局域网浏览器访问页面时，页面内 JS 请求会指向当前访问的 IP 而非写死的 127.0.0.1。
 */
const isBrowserNonElectron: boolean = typeof window !== 'undefined' && !(window as any).electron;
export const ORIGIN: string = isBrowserNonElectron ? window.location.origin : import.meta.env.VITE_API_URL;
export const PORT = import.meta.env.VITE_API_PORT;
export const PREFIX = import.meta.env.VITE_API_URL_PREFIX;
export const PREFIX_API = `${ORIGIN}${PREFIX}`;

export const PROXY_API = `${ORIGIN}/proxy`;
export const AIGC_CHAT_COMPLETION_API = `${PREFIX_API}/v1/aigc/chat/completion`;
export const FILE_MANAGE_API = `${PREFIX_API}/v1/file/manage/file`;
export const SYSTEM_M3U8_AD_REMOVE_API = `${PREFIX_API}/v1/system/m3u8/adremove`;
