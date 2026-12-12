import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createGoogleAuth } from '../src/google-auth.mjs';
import { createMemoryStorage } from '../src/storage-memory.mjs';
import { createAppServer } from '../src/server.mjs';

const CLIENT_ID = '832918518381-testclient.apps.googleusercontent.com';
const OWNER_EMAIL = 'newsdayads@gmail.com';
const ORIGIN = 'http://127.0.0.1';
const SESSION_SECRET = 'a'.repeat(64);

function signJwt(payload, privateKey, kid = 'test-key-1') {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const content = `${header}.${body}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url');
  return `${content}.${sig}`;
}

function extractCookies(res) {
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  return setCookie.map((c) => c.split(';')[0]).join('; ');
}

test('TigerIQ Life HTTP server enforces Google auth, idempotency, and revision conflict', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  jwk.kid = 'test-key-1';
  jwk.use = 'sig';
  jwk.alg = 'RS256';

  const auth = createGoogleAuth(
    {
      clientId: CLIENT_ID,
      ownerEmail: OWNER_EMAIL,
      sessionSecret: SESSION_SECRET,
      origin: ORIGIN
    },
    {
      fetchImpl: async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })
    }
  );
  const storage = createMemoryStorage();
  const server = createAppServer({ storage, auth });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Public healthz and manifest
    const hz = await fetch(`${base}/healthz`);
    assert.equal(hz.status, 200);
    const mf = await fetch(`${base}/manifest.webmanifest`);
    assert.equal(mf.status, 200);
    assert.equal((await hz.json()).version, '0.2.1');
    for (const [asset, mime] of [
      ['/assets/v021-1/styles.css', 'text/css'],
      ['/assets/v021-1/app.js', 'application/javascript'],
      ['/assets/v021-1/icon.svg', 'image/svg+xml'],
      ['/assets/v021-1/manifest.webmanifest', 'application/manifest+json'],
      ['/sw-v021-1.js', 'application/javascript']
    ]) {
      const response = await fetch(base + asset, {redirect:'manual'});
      assert.equal(response.status, 200, asset);
      assert.ok(response.headers.get('content-type').startsWith(mime), asset);
      assert.equal(response.headers.get('cache-control'), 'no-store', asset);
    }

    // 2. Unauthenticated redirects / denies
    const rootAnon = await fetch(`${base}/`, { redirect: 'manual' });
    assert.equal(rootAnon.status, 302);
    assert.equal(rootAnon.headers.get('location'), '/__auth/google');

    const apiAnon = await fetch(`${base}/api/transactions`);
    assert.equal(apiAnon.status, 401);

    // 3. Get login page to obtain signed nonce cookie & nonce
    const loginRes = await fetch(`${base}/__auth/google`);
    assert.equal(loginRes.status, 200);
    const loginHtml = await loginRes.text();
    const nonceMatch = loginHtml.match(/data-nonce="([^"]+)"/);
    assert.ok(nonceMatch);
    const nonce = nonceMatch[1];
    const nonceCookie = extractCookies(loginRes);

    const now = Math.floor(Date.now() / 1000);

    // 4. Reject wrong email
    const badToken = signJwt({
      iss: 'https://accounts.google.com',
      aud: CLIENT_ID,
      sub: 'sub-other-12345',
      email: 'intruder@gmail.com',
      email_verified: true,
      nonce,
      iat: now,
      exp: now + 300
    }, privateKey);

    const badLogin = await fetch(`${base}/__auth/google/credential`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        Cookie: nonceCookie
      },
      body: JSON.stringify({ credential: badToken })
    });
    assert.equal(badLogin.status, 403);
    assert.equal((await badLogin.json()).code, 'G07_OTHER_GOOGLE_ACCOUNT');

    // 5. Reject bad origin
    const goodToken = signJwt({
      iss: 'https://accounts.google.com',
      aud: CLIENT_ID,
      sub: 'sub-owner-99999',
      email: OWNER_EMAIL,
      email_verified: true,
      name: 'Anh Sơn',
      nonce,
      iat: now,
      exp: now + 300
    }, privateKey);

    const badOrigin = await fetch(`${base}/__auth/google/credential`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
        Cookie: nonceCookie
      },
      body: JSON.stringify({ credential: goodToken })
    });
    assert.equal(badOrigin.status, 403);

    // 6. Accept valid owner login
    const okLogin = await fetch(`${base}/__auth/google/credential`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        Cookie: nonceCookie
      },
      body: JSON.stringify({ credential: goodToken })
    });
    assert.equal(okLogin.status, 200);
    const sessionCookie = extractCookies(okLogin).split('; ').find((c) => c.startsWith('life_session='));
    assert.ok(sessionCookie);
    const remembered = await fetch(base + '/__auth/google', {headers:{Cookie:sessionCookie},redirect:'manual'});
    assert.equal(remembered.status, 302);
    assert.equal(remembered.headers.get('location'), '/');
    const reopened = await fetch(base + '/', {headers:{Cookie:sessionCookie},redirect:'manual'});
    assert.equal(reopened.status,200);
    assert.equal(reopened.headers.get('cache-control'),'no-store');
    assert.match(await reopened.text(), /\/assets\/v021-1\/app\.js/);

    // 7. Create transaction + idempotent replay + mismatch
    const txPayload = {
      ledgerId: 'personal',
      txType: 'expense',
      amountVnd: 125000,
      walletId: 'cash',
      categoryId: 'food',
      txDate: '2026-12-11',
      note: 'Cà phê sáng',
      reportFlag: 'normal',
      clientRequestId: 'req_test_0001'
    };

    const createRes = await fetch(`${base}/api/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: sessionCookie },
      body: JSON.stringify(txPayload)
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.idempotentReplay, false);
    assert.equal(created.transaction.revision, 1);

    const replayRes = await fetch(`${base}/api/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: sessionCookie },
      body: JSON.stringify(txPayload)
    });
    assert.equal(replayRes.status, 200);
    const replayed = await replayRes.json();
    assert.equal(replayed.idempotentReplay, true);
    assert.equal(replayed.transaction.id, created.transaction.id);

    const mismatchRes = await fetch(`${base}/api/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: sessionCookie },
      body: JSON.stringify({ ...txPayload, amountVnd: 999999 })
    });
    assert.equal(mismatchRes.status, 409);

    // 8. Patch & revision conflict
    const patchOk = await fetch(`${base}/api/transactions/${created.transaction.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: sessionCookie },
      body: JSON.stringify({ expectedRevision: 1, amountVnd: 135000 })
    });
    assert.equal(patchOk.status, 200);
    const patched = await patchOk.json();
    assert.equal(patched.transaction.revision, 2);
    assert.equal(patched.transaction.amountVnd, 135000);

    const patchStale = await fetch(`${base}/api/transactions/${created.transaction.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: sessionCookie },
      body: JSON.stringify({ expectedRevision: 1, amountVnd: 140000 })
    });
    assert.equal(patchStale.status, 409);

    // 9. Cancel & restore
    const cancelRes = await fetch(`${base}/api/transactions/${created.transaction.id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: sessionCookie },
      body: JSON.stringify({ expectedRevision: 2 })
    });
    assert.equal(cancelRes.status, 200);
    assert.equal((await cancelRes.json()).transaction.status, 'cancelled');

    const restoreRes = await fetch(`${base}/api/transactions/${created.transaction.id}/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: sessionCookie },
      body: JSON.stringify({ expectedRevision: 3 })
    });
    assert.equal(restoreRes.status, 200);
    assert.equal((await restoreRes.json()).transaction.status, 'active');

    // 10. Reject mutating API without valid Origin
    const noOrigin = await fetch(`${base}/api/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({ ...txPayload, clientRequestId: 'req_test_0002' })
    });
    assert.equal(noOrigin.status, 403);
  } finally {
    server.close();
  }
});
