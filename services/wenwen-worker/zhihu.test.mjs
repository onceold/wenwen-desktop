import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zhihu } from './src/zhihu.ts';

test('OAuth binds the callback, exchanges once per provider code, signs only a short-lived Wenwen session', async (t) => {
	const origin = 'https://test.wenwen.icu';
	const env = { ZHIHU_OAUTH_APP_KEY: 'fixture', WENWEN_SESSION_KEY: 'separate-test-signing-key', ZHIHU_ACCESS_SECRET: 'platform-fixture' };
	const send = (url, options = {}) => zhihu(new Request(origin + url, options), env);
	const start = await send('/auth/zhihu/start');
	const auth = new URL(start.headers.get('Location'));
	assert.equal(auth.origin + auth.pathname, 'https://openapi.zhihu.com/authorize');
	assert.equal(auth.searchParams.get('app_id'), '1471');
	assert.equal(auth.searchParams.get('redirect_uri'), origin + '/auth/callback');
	const state = auth.searchParams.get('state');
	assert.ok(state);
	const raw = start.headers.get('Set-Cookie');
	assert.match(raw, /HttpOnly/);
	assert.match(raw, /Secure/);
	const Cookie = raw.split(';')[0];
	const exchange = '/auth/callback?authorization_code=abc';
	let used = 0;
	t.mock.method(globalThis, 'fetch', async (url, options) => {
		if (url === 'https://openapi.zhihu.com/user') {
			assert.equal(options.headers['X-OAuth-Token'], 'fixture-token');
			return Response.json({ data: { name: '样例账号' } });
		}
		assert.equal(url, 'https://openapi.zhihu.com/access_token');
		assert.equal(options.body.get('app_key'), 'fixture');
		assert.equal(options.body.get('code'), 'abc');
		if (used++) return Response.json({ code: 'invalid_grant' }, { status: 400 });
		return Response.json({ code: 20000, data: { access_token: 'fixture-token', expires_in: 1200 } });
	});
	const status = (cookie) => send('/auth/zhihu/session', { headers: { Cookie: cookie } }).then((r) => r.json());
	assert.deepEqual(await status(Cookie), { authorized: false });
	for (const [url, headers] of [
		[exchange, { Cookie }],
		[exchange + '&state=wrong', { Cookie, 'X-Wenwen-Redirect-State': state }],
		[exchange + '&state=' + state, {}],
	]) {
		assert.match((await send(url, { headers })).headers.get('Location'), /result=mismatch$/);
	}
	assert.equal(used, 0);
	const result = await send(exchange, { headers: { Cookie, 'X-Wenwen-Redirect-State': state } });
	assert.match(result.headers.get('Location'), /result=ok$/);
	const session = result.headers.get('Set-Cookie').split(';')[0];
	assert.doesNotMatch(session, /fixture-token/);
	const info = await status(session);
	assert.equal(info.name, '样例账号');
	assert.equal(info.authorized, true);
	assert.ok(info.expiresAt <= Date.now() + 1200000);
	assert.deepEqual(await status(session + 'x'), { authorized: false });
	assert.match((await send('/auth/callback?code=abc&state=' + state, { headers: { Cookie } })).headers.get('Location'), /result=failed$/);
	t.mock.method(Date, 'now', () => info.expiresAt + 1);
	assert.deepEqual(await status(session), { authorized: false });
});
