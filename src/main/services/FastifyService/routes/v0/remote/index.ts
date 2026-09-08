import type { FastifyPluginAsync } from 'fastify';

const API_PREFIX = 'remote';

const esc = (text: unknown): string =>
  String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const CSS = `
html,body{margin:0;padding:0;background:#0f0f0f;color:#eee;font-family:sans-serif;height:100%}
.wrap{max-width:480px;margin:0 auto;padding:18px;display:flex;flex-direction:column;gap:14px;min-height:100%}
h1{font-size:22px;margin:0;color:#fff}
.status{font-size:14px;color:#8a8a8a}
.status.ok{color:#4ade80}
.row{display:flex;gap:12px;justify-content:center}
.pad{width:86px;height:86px;border-radius:18px;background:#262626;color:#fff;font-size:30px;
  display:flex;align-items:center;justify-content:center;user-select:none;touch-action:manipulation;
  box-shadow:0 4px 10px rgb(0 0 0 / .4);border:0;cursor:pointer}
.pad:active,.pad.down{background:#0052d9;transform:scale(.94)}
.pad-ok{background:#0052d9;font-size:22px;width:96px;height:96px}
.pad-wide{width:auto;flex:1;font-size:22px;height:60px;max-width:150px}
.search{display:flex;gap:8px;margin-top:auto}
.search input{flex:1;font-size:20px;padding:10px 12px;border-radius:10px;border:1px solid #444;background:#1c1c1c;color:#eee}
.search button{font-size:20px;padding:10px 16px;border-radius:10px;background:#0052d9;color:#fff;border:0}
.tip{font-size:13px;color:#666;text-align:center;margin-top:4px}
`;

const page = (token: string): string => `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no,viewport-fit=cover"/>
<title>手机遥控</title>
<style>${CSS}</style>
</head>
<body>
<div class="wrap">
  <h1>zyfun 手机遥控</h1>
  <div id="status" class="status">连接中…</div>

  <div class="row" style="margin-top:6px">
    <button class="pad" data-k="move-up">▲</button>
  </div>
  <div class="row">
    <button class="pad" data-k="move-left">◀</button>
    <button class="pad pad-ok" data-k="confirm">OK</button>
    <button class="pad" data-k="move-right">▶</button>
  </div>
  <div class="row">
    <button class="pad" data-k="move-down">▼</button>
  </div>

  <div class="row" style="margin-top:10px">
    <button class="pad pad-wide" data-k="back">返回</button>
    <button class="pad pad-wide" data-k="menu">菜单</button>
  </div>
  <div class="row">
    <button class="pad pad-wide" data-k="volume-down">音量 −</button>
    <button class="pad pad-wide" data-k="volume-up">音量 ＋</button>
  </div>

  <div class="search">
    <input id="text" type="text" placeholder="输入搜索文字后发送…" autocomplete="off"/>
    <button id="send">发送</button>
  </div>
  <div class="tip">请使用同一局域网；遥控目标为当前这台主机上的 TV 界面</div>
</div>

<script>
(function () {
  var token = ${JSON.stringify(esc(token))};
  var statusEl = document.getElementById('status');
  var ws = null;
  function setStatus(text, ok) {
    statusEl.textContent = text;
    statusEl.className = 'status' + (ok ? ' ok' : '');
  }
  function connect() {
    var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    var url = proto + '//' + location.host + '/remote/ws?role=remote&t=' + encodeURIComponent(token);
    ws = new WebSocket(url);
    ws.onopen = function () { setStatus('已连接，可以遥控', true); };
    ws.onclose = function () { setStatus('连接断开，正在重连…', false); setTimeout(connect, 1500); };
    ws.onerror = function () { try { ws.close(); } catch (e) {} };
  }
  function sendKey(k) { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'key', k: k })); }
  function sendText(v) { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'text', v: v })); }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-k]');
    if (btn) { sendKey(btn.getAttribute('data-k')); return; }
    if (e.target.id === 'send') { var v = document.getElementById('text').value; if (v) { sendText(v); } }
  });
  document.getElementById('text').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { var v = e.target.value; if (v) { sendText(v); e.target.value = ''; } }
  });
  connect();
})();
</script>
</body>
</html>`;

/** 触屏遥控页：GET /remote?t=<令牌>（扫码/手输配对码后打开） */
const api: FastifyPluginAsync = async (fastify): Promise<void> => {
  fastify.get<{ Querystring: { t?: string } }>(`/${API_PREFIX}`, async (req, reply) => {
    const token = String(req.query.t ?? '').trim();
    if (!token) {
      return reply
        .type('text/html; charset=utf-8')
        .send(
          '<!doctype html><html><head><meta charset="utf-8"/><title>配对失败</title></head>' +
            '<body style="background:#0f0f0f;color:#eee;font-family:sans-serif;padding:40px;text-align:center">' +
            '<h2>缺少配对令牌</h2><p>请在 TV 端“手机遥控”页扫码，或手动输入配对码打开遥控地址。</p></body></html>',
        );
    }
    return reply.type('text/html; charset=utf-8').send(page(token));
  });
};

export default api;
