import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash, randomBytes } from 'node:crypto';
import { zhihu } from './src/zhihu.ts';

test('external browser relay is restricted to loopback, verified provider return and the initiating desktop', async (t) => {
	const origin = 'https://test.wenwen.icu';
	const env = { ZHIHU_OAUTH_APP_KEY: 'fake', WENWEN_SESSION_KEY: 'fixture' };
	const send = (path, opts) => zhihu(new Request(origin + path, opts), env);
	const verifier = randomBytes(32).toString('base64url'),
		device = createHash('sha256').update(verifier).digest('base64url');
	for (const params of ['device=x&port=9000', 'device=' + device + '&port=80', 'device=' + device + '&port=65536'])
		assert.equal((await send('/auth/zhihu/start?' + params)).status, 400);
	const start = await send('/auth/zhihu/start?device=' + device + '&port=32101');
	const Cookie = start.headers.get('Set-Cookie').split(';')[0];
	const headers = { Cookie, 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document', Referer: 'https://openapi.zhihu.com/' };
	let calls = 0;
	t.mock.method(globalThis, 'fetch', async () => {
		calls++;
		return Response.json({ access_token: 'fixture-token', expires_in: 1800 });
	});
	const callback = '/auth/callback?authorization_code=fixture';
	for (const r of [
		await send(callback, { headers: { ...headers, Referer: 'https://www.zhihu.com/' } }),
		await send(callback + '&state=wrong', { headers }),
	])
		assert.match(r.headers.get('location'), /#error=mismatch$/);
	assert.equal(calls, 0);
	const ok = await send(callback, { headers });
	const ret = new URL(ok.headers.get('location'));
	assert.equal(ret.origin, 'http://127.0.0.1:32101');
	assert.equal(ret.pathname, '/return/' + device);
	const ticket = new URLSearchParams(ret.hash.slice(1)).get('ticket');
	const auth = { Cookie: '__Host-wenwen-zhihu=' + ticket, Authorization: 'Bearer ' + verifier };
	const redeem = (h) => send('/auth/zhihu/redeem', { method: 'POST', headers: h });
	assert.equal((await redeem({ ...auth, Origin: 'https://malicious.invalid' })).status, 403);
	assert.equal((await redeem({ ...auth, Authorization: 'Bearer ' + randomBytes(32).toString('base64url') })).status, 403);
	const session = await redeem(auth);
	assert.equal((await session.json()).authorized, true);
	assert.ok(session.headers.get('Set-Cookie').includes('HttpOnly'));
	const end = Date.now() + 91000;
	t.mock.method(Date, 'now', () => end);
	assert.equal((await redeem(auth)).status, 403);
});
