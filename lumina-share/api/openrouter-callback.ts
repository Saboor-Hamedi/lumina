import type { VercelRequest, VercelResponse } from '@vercel/node'

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Stateless OpenRouter OAuth PKCE callback relay for Lumina Desktop.
 *
 * Allows OpenRouter's consent screen to display `share.luminatabula.com` instead
 * of a raw `127.0.0.1:<port>` address, then delivers the one-time authorization
 * `code` and CSRF `state` directly to Lumina's ephemeral local loopback listener
 * without ever exposing `127.0.0.1` in the browser address bar.
 */
export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store')

  if (req.query?.ping === '1') {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    return res.status(200).send('ok')
  }

  const rawPort = Array.isArray(req.query?.port) ? req.query.port[0] : req.query?.port
  const rawState = Array.isArray(req.query?.state) ? req.query.state[0] : req.query?.state
  const rawCode = Array.isArray(req.query?.code) ? req.query.code[0] : req.query?.code
  const rawError = Array.isArray(req.query?.error) ? req.query.error[0] : req.query?.error

  const port = Number.parseInt(String(rawPort || ''), 10)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    return res
      .status(400)
      .send('<!doctype html><html><body><h2>Invalid Lumina sign-in port.</h2></body></html>')
  }

  const params = new URLSearchParams()
  if (rawState) params.set('state', String(rawState))
  if (rawCode) params.set('code', String(rawCode))
  if (rawError) params.set('error', String(rawError))

  const localCallbackUrl = `http://127.0.0.1:${port}/callback?${params.toString()}`
  const hasError = Boolean(rawError) || !rawCode
  const title = hasError ? 'Sign-in could not be completed' : 'Connected to Lumina'
  const subtitle = hasError
    ? escapeHtml(String(rawError || 'Missing authorization code. Please try again from Lumina.'))
    : 'OpenRouter is now linked to Lumina. You can close this tab and return to the app.'

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title}</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: #111318;
      color: #eef1f6;
    }
    .card {
      max-width: 420px;
      padding: 28px 32px;
      border-radius: 14px;
      background: #181b22;
      border: 1px solid rgba(255, 255, 255, 0.08);
      text-align: center;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
    }
    .badge {
      width: 42px;
      height: 42px;
      margin: 0 auto 14px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${hasError ? 'rgba(239, 68, 68, 0.14)' : 'rgba(34, 197, 94, 0.14)'};
      color: ${hasError ? '#ef4444' : '#22c55e'};
      font-size: 20px;
    }
    h1 { margin: 0 0 8px; font-size: 18px; font-weight: 600; }
    p { margin: 0 0 18px; font-size: 13.5px; color: #9aa3b2; line-height: 1.5; }
    button {
      padding: 9px 18px;
      border-radius: 8px;
      border: none;
      background: #8b5cf6;
      color: #fff;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">${hasError ? '!' : '&#10003;'}</div>
    <h1>${title}</h1>
    <p>${subtitle}</p>
    <button type="button" onclick="window.close()">Close Tab</button>
  </div>
  <script>
    (function () {
      var target = ${JSON.stringify(localCallbackUrl)};
      var delivered = false;
      function deliver() {
        if (delivered) return;
        delivered = true;
        try {
          fetch(target, { mode: 'no-cors', cache: 'no-store' }).catch(function () {
            var img = new Image();
            img.src = target;
          });
        } catch (e) {
          var img = new Image();
          img.src = target;
        }
      }
      deliver();
      setTimeout(function () {
        try { window.close(); } catch (e) {}
      }, 1500);
    })();
  </script>
</body>
</html>`

  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  return res.status(200).send(html)
}
