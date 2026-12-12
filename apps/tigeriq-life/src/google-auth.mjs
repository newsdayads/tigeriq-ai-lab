import crypto from 'node:crypto';

const GOOGLE_JWKS = 'https://www.googleapis.com/oauth2/v3/certs';
const SESSION_TTL_SEC = 7 * 24 * 3600;

function timingSafeEqualStr(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

function cookieValue(req, name) {
  return String(req.headers.cookie || '')
    .split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(name + '='))
    ?.slice(name.length + 1) || '';
}

function signHmac(purpose, payload, key) {
  return crypto.createHmac('sha256', key).update(`tigeriq-life:${purpose}:${payload}`).digest('base64url');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function jwtParts(idToken) {
  if (typeof idToken !== 'string' || idToken.length > 16384 || idToken.length < 200) {
    throw new Error('INVALID_JWT_LENGTH');
  }
  const p = idToken.split('.');
  if (p.length !== 3) throw new Error('INVALID_JWT_PARTS');
  const header = JSON.parse(Buffer.from(p[0], 'base64url').toString('utf8'));
  const claims = JSON.parse(Buffer.from(p[1], 'base64url').toString('utf8'));
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new Error('JWT_ALGORITHM_DENIED');
  }
  return { header, claims, content: `${p[0]}.${p[1]}`, signature: Buffer.from(p[2], 'base64url') };
}

export function createGoogleAuth(config, { fetchImpl = fetch, jwksUrl = GOOGLE_JWKS } = {}) {
  if (!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(config?.clientId || '')) {
    throw new Error('LIFE_GOOGLE_CLIENT_ID_INVALID');
  }
  const ownerEmail = String(config?.ownerEmail || '').trim().toLowerCase();
  if (!ownerEmail || !ownerEmail.includes('@')) {
    throw new Error('LIFE_OWNER_EMAIL_INVALID');
  }
  if (!/^[a-f0-9]{64,}$/i.test(config?.sessionSecret || '')) {
    throw new Error('LIFE_SESSION_SECRET_INVALID');
  }
  const expectedOrigin = String(config?.origin || 'https://life.tigeriq.io.vn').replace(/\/+$/, '');
  const isHttps = expectedOrigin.startsWith('https://');
  const nonceCookie = isHttps ? '__Host-life-nonce' : 'life_nonce';
  const sessionCookie = isHttps ? '__Host-life-session' : 'life_session';
  const cookieAttrs = isHttps ? 'Secure; HttpOnly; SameSite=Strict; Path=/' : 'HttpOnly; SameSite=Strict; Path=/';
  const nonceAttrs = isHttps ? 'Secure; HttpOnly; SameSite=Lax; Path=/' : 'HttpOnly; SameSite=Lax; Path=/';
  const key = Buffer.from(config.sessionSecret, 'hex');

  let jwksCache = { keys: [], expires: 0 };

  async function getJwks(force = false) {
    if (!force && Date.now() < jwksCache.expires && jwksCache.keys.length > 0) {
      return jwksCache.keys;
    }
    const r = await fetchImpl(jwksUrl, { signal: AbortSignal.timeout(9000) });
    if (!r.ok) throw new Error('GOOGLE_KEYS_UNAVAILABLE');
    const body = await r.json();
    if (!Array.isArray(body.keys) || body.keys.length === 0) {
      throw new Error('GOOGLE_KEYS_INVALID');
    }
    jwksCache = { keys: body.keys, expires: Date.now() + 3_600_000 };
    return jwksCache.keys;
  }

  async function verifyIdToken(idToken, expectedNonce) {
    const { header, claims, content, signature } = jwtParts(idToken);
    let cert = (await getJwks()).find((k) => k.kid === header.kid && k.kty === 'RSA');
    if (!cert) cert = (await getJwks(true)).find((k) => k.kid === header.kid && k.kty === 'RSA');
    if (!cert || !crypto.verify('RSA-SHA256', Buffer.from(content), crypto.createPublicKey({ key: cert, format: 'jwk' }), signature)) {
      throw new Error('G00_SIGNATURE_INVALID');
    }
    const now = Math.floor(Date.now() / 1000);
    if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)) {
      throw new Error('G01_ISSUER');
    }
    if (claims.aud !== config.clientId || (claims.azp && claims.azp !== config.clientId)) {
      throw new Error('G02_AUDIENCE');
    }
    if (typeof claims.sub !== 'string' || claims.sub.length < 8) {
      throw new Error('G03_SUBJECT');
    }
    if (!Number.isInteger(claims.exp) || claims.exp <= now || !Number.isInteger(claims.iat) || claims.iat > now + 60 || claims.iat < now - 600) {
      throw new Error('G04_TOKEN_EXPIRED');
    }
    if (claims.nonce !== expectedNonce) {
      throw new Error('G05_NONCE');
    }
    if (claims.email_verified !== true) {
      throw new Error('G06_EMAIL_NOT_VERIFIED');
    }
    const email = String(claims.email || '').trim().toLowerCase();
    if (email !== ownerEmail) {
      throw new Error('G07_OTHER_GOOGLE_ACCOUNT');
    }
    if (config.ownerSub && claims.sub !== config.ownerSub) {
      throw new Error('G11_SUBJECT_MISMATCH');
    }
    return { sub: claims.sub, email, name: String(claims.name || 'Owner') };
  }

  function readNonce(req) {
    const raw = cookieValue(req, nonceCookie);
    const dot = raw.indexOf('.');
    if (dot < 1) return null;
    const payload = raw.slice(0, dot);
    if (!timingSafeEqualStr(raw.slice(dot + 1), signHmac('nonce', payload, key))) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (
        typeof data.nonce === 'string' &&
        data.nonce.length >= 24 &&
        Number.isInteger(data.issued) &&
        data.issued < Date.now() + 30_000 &&
        data.issued > Date.now() - 300_000
      ) {
        return data.nonce;
      }
      return null;
    } catch {
      return null;
    }
  }

  function readSession(req) {
    const raw = cookieValue(req, sessionCookie);
    const dot = raw.indexOf('.');
    if (dot < 1) return null;
    const payload = raw.slice(0, dot);
    if (!timingSafeEqualStr(raw.slice(dot + 1), signHmac('session', payload, key))) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      const now = Math.floor(Date.now() / 1000);
      if (
        typeof data.sub === 'string' &&
        data.sub.length >= 8 &&
        String(data.email || '').toLowerCase() === ownerEmail &&
        Number.isInteger(data.exp) &&
        data.exp > now
      ) {
        return { sub: data.sub, email: data.email, name: data.name || 'Owner' };
      }
      return null;
    } catch {
      return null;
    }
  }

  function issueSessionCookie(user) {
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(JSON.stringify({
      sub: user.sub,
      email: user.email,
      name: user.name,
      iat: now,
      exp: now + SESSION_TTL_SEC
    })).toString('base64url');
    return `${sessionCookie}=${payload}.${signHmac('session', payload, key)}; ${cookieAttrs}; Max-Age=${SESSION_TTL_SEC}`;
  }

  function clearSessionCookies() {
    return [
      `${sessionCookie}=; ${cookieAttrs}; Max-Age=0`,
      `${nonceCookie}=; ${nonceAttrs}; Max-Age=0`
    ];
  }

  function isSameOriginWrite(req) {
    const origin = req.headers.origin;
    const secFetch = req.headers['sec-fetch-site'];
    if (secFetch === 'cross-site') return false;
    return origin === expectedOrigin;
  }

  function renderLoginPage(res) {
    const nonce = crypto.randomBytes(22).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ nonce, issued: Date.now() })).toString('base64url');
    const jsNonce = crypto.randomBytes(18).toString('base64url');

    const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="theme-color" content="#681C26">
  <title>TigerIQ Life — Đăng nhập</title>
  <link rel="manifest" href="/assets/v021-1/manifest.webmanifest">
  <link rel="icon" href="/assets/v021-1/icon.svg" type="image/svg+xml">
  <style>
    :root{color-scheme:dark}
    *{box-sizing:border-box}
    body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:20px;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:radial-gradient(circle at 20% 10%,rgba(139,30,45,.34),transparent 48%),#191614;color:#FAF7F0}
    .card{width:100%;max-width:410px;padding:32px 28px;border-radius:20px;background:#28211F;border:1px solid #4B3428;box-shadow:0 24px 60px rgba(0,0,0,.55);text-align:center}
    .logo{display:block;margin:0 auto 14px;border-radius:14px}
    .brand{display:inline-flex;align-items:center;gap:10px;padding:5px 14px;border-radius:999px;background:rgba(212,175,55,.12);border:1px solid rgba(212,175,55,.32);color:#E7C77E;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase}
    h1{margin:14px 0 8px;font-size:24px;font-weight:700;letter-spacing:-.02em}
    p{margin:0 0 24px;color:#C2AD98;font-size:14px;line-height:1.5}
    .gsi-wrap{display:flex;justify-content:center;min-height:44px}
    #err{margin:18px 0 0;min-height:20px;color:#FF909A;font-size:13px}
  </style>
</head>
<body>
  <main class="card">
    <img src="/assets/v021-1/icon.svg" alt="TigerIQ Life" width="60" height="60" class="logo">
    <div class="brand">TigerIQ Life V0.2</div>
    <h1>Imperial Luxury Ledger</h1>
    <p>Đăng nhập bằng tài khoản Google được cấp quyền để truy cập sổ thu chi cá nhân.</p>
    <div class="gsi-wrap">
      <div id="g_id_onload"
        data-client_id="${escapeHtml(config.clientId)}"
        data-nonce="${escapeHtml(nonce)}"
        data-callback="onTigerIQLifeGoogle"
        data-auto_prompt="false"></div>
      <div class="g_id_signin" data-type="standard" data-theme="filled_black" data-size="large" data-text="signin_with" data-shape="pill"></div>
    </div>
    <p id="err" role="alert"></p>
  </main>
  <script nonce="${jsNonce}">
    async function onTigerIQLifeGoogle(resp){
      const errEl=document.getElementById('err');
      errEl.textContent='';
      try{
        const r=await fetch('/__auth/google/credential',{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          credentials:'same-origin',
          body:JSON.stringify({credential:resp&&resp.credential})
        });
        if(!r.ok){
          const d=await r.json().catch(()=>({}));
          throw new Error(d.code||'G99');
        }
        location.replace('/');
      }catch(e){
        const code=String(e&&e.message||'G99');
        errEl.textContent=code==='G07_OTHER_GOOGLE_ACCOUNT'
          ?'Tài khoản Google này chưa được cấp quyền ('+code+').'
          :code==='G09_LOGIN_COOKIE'
          ?'Phiên đăng nhập hết hạn, hãy tải lại trang ('+code+').'
          :'Đăng nhập thất bại ('+code+').';
      }
    }
  </script>
  <script src="https://accounts.google.com/gsi/client" async defer></script>
</body>
</html>`;

    res.setHeader('Set-Cookie', `${nonceCookie}=${payload}.${signHmac('nonce', payload, key)}; ${nonceAttrs}; Max-Age=300`);
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; script-src 'nonce-${jsNonce}' https://accounts.google.com; frame-src https://accounts.google.com; connect-src 'self' https://accounts.google.com; style-src 'unsafe-inline' https://accounts.google.com; img-src 'self' data: https://*.googleusercontent.com; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`
    );
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY'
    });
    res.end(html);
  }

  async function handleCredential(req, res) {
    function reject(status, code) {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      res.end(JSON.stringify({ error: 'Google sign-in rejected', code }));
    }

    if (req.method !== 'POST' || !isSameOriginWrite(req)) {
      return reject(403, 'G08_ORIGIN');
    }
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
      return reject(415, 'G10_CONTENT_TYPE');
    }
    const nonce = readNonce(req);
    if (!nonce) return reject(403, 'G09_LOGIN_COOKIE');

    const chunks = [];
    let totalBytes = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > 18_000) return reject(413, 'PAYLOAD_TOO_LARGE');
      chunks.push(buf);
    }
    const rawBody = Buffer.concat(chunks).toString('utf8');
    let parsed;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return reject(400, 'INVALID_JSON');
    }
    try {
      const user = await verifyIdToken(parsed?.credential, nonce);
      res.setHeader('Set-Cookie', [
        issueSessionCookie(user),
        `${nonceCookie}=; ${nonceAttrs}; Max-Age=0`
      ]);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      res.end(JSON.stringify({ ok: true, user: { email: user.email, name: user.name } }));
    } catch (err) {
      const code = String(err?.message || 'G99').split(':')[0];
      return reject(403, code);
    }
  }

  return {
    expectedOrigin,
    readSession,
    isSameOriginWrite,
    clearSessionCookies,
    renderLoginPage,
    handleCredential
  };
}
