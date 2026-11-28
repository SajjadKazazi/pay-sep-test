import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

loadEnv(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT || 3000);
const SEP_TERMINAL_ID = process.env.SEP_TERMINAL_ID || '';
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const DEFAULT_AMOUNT = Number(process.env.AMOUNT || 10000);
const DEFAULT_CELL = process.env.CELL_NUMBER || '09120000000';

const SEP_TOKEN_URL = 'https://sep.shaparak.ir/OnlinePG/OnlinePG';
const SEP_PAY_URL = 'https://sep.shaparak.ir/OnlinePG/SendToken';

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host}`);

    if (req.method === 'GET' && url.pathname === '/') {
      return sendHtml(res, renderHome());
    }

    if (req.method === 'POST' && url.pathname === '/pay') {
      const body = await readBody(req);
      const fields = Object.fromEntries(new URLSearchParams(body));
      return handlePay(res, fields);
    }

    if ((req.method === 'GET' || req.method === 'POST') && url.pathname === '/callback') {
      const data =
        req.method === 'POST'
          ? Object.fromEntries(new URLSearchParams(await readBody(req)))
          : Object.fromEntries(url.searchParams);
      return sendHtml(res, renderCallback(data));
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    sendHtml(res, renderError(message), 500);
  }
});

server.listen(PORT, () => {
  console.log(`SEP test: http://localhost:${PORT}`);
  console.log(`TerminalId: ${SEP_TERMINAL_ID || '(empty — set SEP_TERMINAL_ID)'}`);
  console.log(`Default RedirectUrl: ${PUBLIC_BASE_URL}/callback`);
});

async function handlePay(res, fields) {
  const terminalId = String(fields.terminalId || SEP_TERMINAL_ID).trim();
  const amount = Number(fields.amount || DEFAULT_AMOUNT);
  const cellNumber = String(fields.cellNumber || DEFAULT_CELL).trim();
  const redirectUrl = String(fields.redirectUrl || `${PUBLIC_BASE_URL}/callback`).trim();
  const resNum = randomUUID();

  if (!terminalId) {
    return sendHtml(res, renderError('SEP_TERMINAL_ID خالی است'), 400);
  }
  if (!Number.isFinite(amount) || amount < 1000) {
    return sendHtml(res, renderError('مبلغ باید حداقل ۱۰۰۰ ریال باشد'), 400);
  }

  const tokenRequest = {
    action: 'token',
    TerminalId: terminalId,
    Amount: amount,
    ResNum: resNum,
    RedirectUrl: redirectUrl,
    CellNumber: cellNumber || undefined,
  };

  console.log('Token request:', tokenRequest);

  const response = await fetch(SEP_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(tokenRequest),
  });

  const data = await response.json();
  console.log('Token response:', data);

  if (data.status === 1 && data.token) {
    res.writeHead(302, { Location: `${SEP_PAY_URL}?token=${encodeURIComponent(data.token)}` });
    res.end();
    return;
  }

  sendHtml(
    res,
    renderError(
      `خطا در دریافت توکن — status=${data.status}, errorCode=${data.errorCode || '-'}, errorDesc=${data.errorDesc || '-'}`,
      { request: tokenRequest, response: data },
    ),
    400,
  );
}

function renderHome() {
  const redirectUrl = `${PUBLIC_BASE_URL}/callback`;
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>تست درگاه سپ</title>
  <style>
    body { font-family: Tahoma, sans-serif; max-width: 560px; margin: 40px auto; padding: 0 16px; background: #f6f7f9; color: #222; }
    .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 24px; }
    h1 { font-size: 1.25rem; margin: 0 0 8px; }
    p { color: #555; font-size: 0.9rem; line-height: 1.7; }
    label { display: block; margin: 14px 0 6px; font-size: 0.85rem; }
    input { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1px solid #d1d5db; border-radius: 8px; font: inherit; }
    button { margin-top: 18px; width: 100%; padding: 12px; border: 0; border-radius: 8px; background: #0f766e; color: #fff; font: inherit; cursor: pointer; }
    button:hover { background: #0d9488; }
    code { background: #f3f4f6; padding: 2px 6px; border-radius: 4px; font-size: 0.85rem; }
  </style>
</head>
<body>
  <div class="card">
    <h1>تست درگاه سپ (سامان)</h1>
    <p>با زدن دکمه، توکن از سپ گرفته می‌شود. اگر دامنهٔ <code>RedirectUrl</code> برای ترمینال مجاز باشد، به درگاه می‌روید؛ وگرنه خطا نشان داده می‌شود.</p>
    <form method="POST" action="/pay">
      <label>Terminal ID</label>
      <input name="terminalId" value="${escapeHtml(SEP_TERMINAL_ID)}" required />

      <label>مبلغ (ریال)</label>
      <input name="amount" type="number" min="1000" value="${DEFAULT_AMOUNT}" required />

      <label>شماره موبایل</label>
      <input name="cellNumber" value="${escapeHtml(DEFAULT_CELL)}" />

      <label>RedirectUrl (callback)</label>
      <input name="redirectUrl" value="${escapeHtml(redirectUrl)}" required />

      <button type="submit">پرداخت تست</button>
    </form>
  </div>
</body>
</html>`;
}

function renderCallback(data) {
  const ok = String(data.State || '') === 'OK' || String(data.Status || '') === '2';
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>نتیجه callback</title>
  <style>
    body { font-family: Tahoma, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 16px; background: #f6f7f9; }
    .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 24px; }
    .ok { color: #047857; } .fail { color: #b91c1c; }
    pre { background: #111827; color: #e5e7eb; padding: 16px; border-radius: 8px; overflow: auto; font-size: 0.8rem; direction: ltr; text-align: left; }
    a { color: #0f766e; }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="${ok ? 'ok' : 'fail'}">${ok ? 'Callback دریافت شد (موفق/در انتظار verify)' : 'Callback دریافت شد'}</h1>
    <p>اگر این صفحه را می‌بینید، سپ کاربر را به همین دامنه برگردانده است.</p>
    <pre>${escapeHtml(JSON.stringify(data, null, 2))}</pre>
    <p><a href="/">بازگشت</a></p>
  </div>
</body>
</html>`;
}

function renderError(message, extra) {
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>خطا</title>
  <style>
    body { font-family: Tahoma, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 16px; background: #f6f7f9; }
    .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 24px; }
    .fail { color: #b91c1c; }
    pre { background: #111827; color: #e5e7eb; padding: 16px; border-radius: 8px; overflow: auto; font-size: 0.8rem; direction: ltr; text-align: left; }
    a { color: #0f766e; }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="fail">خطا</h1>
    <p>${escapeHtml(message)}</p>
    ${extra ? `<pre>${escapeHtml(JSON.stringify(extra, null, 2))}</pre>` : ''}
    <p><a href="/">بازگشت</a></p>
  </div>
</body>
</html>`;
}

function sendHtml(res, html, status = 200) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const text = fs.readFileSync(filePath, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}
