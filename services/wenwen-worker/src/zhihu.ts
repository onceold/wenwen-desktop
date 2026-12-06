const origin = 'https://test.wenwen.icu';
const callback = origin + '/auth/callback';
const cookieName = '__Host-wenwen-zhihu';
const prefix = '/auth/zhihu/';
const encoder = new TextEncoder();
type Account = {
	kind: 'pending' | 'session' | 'handoff';
	value: string;
	expires: number;
	sessionId?: string;
	device?: string;
	port?: number;
	sessionExpiry?: number;
};
type Config = { WENWEN_SESSION_KEY?: string; ZHIHU_OAUTH_APP_KEY?: string; ZHIHU_ACCESS_SECRET?: string };
const headers = {
	'Cache-Control': 'no-store',
	'Referrer-Policy': 'no-referrer',
	'X-Content-Type-Options': 'nosniff',
	'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
};

function base64(bytes: Uint8Array) {
	return btoa(String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '');
}
function bytes(value: string) {
	return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
}
async function key(secret: string) {
	return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
function cookie(value: string, age: number) {
	return cookieName + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age;
}
async function issue(secret: string, account: Account) {
	const body = base64(encoder.encode(JSON.stringify(account)));
	const signature = await crypto.subtle.sign('HMAC', await key(secret), encoder.encode('wenwen-zhihu-v1.' + body));
	return cookie(body + '.' + base64(new Uint8Array(signature)), Math.ceil((account.expires - Date.now()) / 1000));
}
async function readAccount(request: Request, secret: string): Promise<Account | null> {
	const match = request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-wenwen-zhihu=([\w-]{1,2048})\.([\w-]{43})(?:;|$)/);
	if (!match) return null;
	try {
		if (!(await crypto.subtle.verify('HMAC', await key(secret), bytes(match[2]), encoder.encode('wenwen-zhihu-v1.' + match[1]))))
			return null;
		const account = JSON.parse(new TextDecoder().decode(bytes(match[1])));
		return account.expires > Date.now() ? account : null;
	} catch {
		return null;
	}
}
function redirect(location: string, nextCookie?: string) {
	const h = new Headers(headers);
	h.set('Location', location);
	if (nextCookie) h.set('Set-Cookie', nextCookie);
	return new Response(null, { status: 303, headers: h });
}
const messages = {
	ok: '知乎登录成功，可以返回问问。',
	denied: '授权未完成，请返回问问重试。',
	mismatch: '未能确认这是本次登录的知乎回调，请重新登录。',
	failed: '知乎授权码兑换失败，请重新登录。',
};
export async function zhihu(request: Request, env: Config) {
	const url = new URL(request.url);
	const path = url.pathname;
	const json = (data: unknown, status = 200) => Response.json(data, { status, headers });
	if (url.origin !== origin) return json({}, 404);
	if (path === prefix + 'result' && request.method === 'GET') {
		const result = url.searchParams.get('result');
		return new Response(messages[result as keyof typeof messages] || messages.failed, {
			headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
		});
	}
	if (!env.ZHIHU_OAUTH_APP_KEY || !env.WENWEN_SESSION_KEY) return json({ message: '知乎登录服务尚未配置' }, 503);
	const secret = env.WENWEN_SESSION_KEY;
	if (path === prefix + 'logout' && request.method === 'POST') {
		if (request.headers.has('Origin') && request.headers.get('Origin') !== origin) return json({}, 403);
		return new Response(null, { status: 204, headers: { ...headers, 'Set-Cookie': cookie('', 0) } });
	}
	if (path === prefix + 'redeem' && request.method === 'POST') {
		const verifier = request.headers.get('Authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1];
		const grant = await readAccount(request, secret);
		if (
			!verifier ||
			request.headers.has('Origin') ||
			grant?.kind !== 'handoff' ||
			!grant.sessionExpiry ||
			grant.sessionExpiry <= Date.now() ||
			base64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier)))) !== grant.device
		)
			return json({}, 403);
		const account: Account = { kind: 'session', value: grant.value, sessionId: grant.sessionId, expires: grant.sessionExpiry };
		return Response.json(
			{ authorized: true, name: account.value, expiresAt: account.expires },
			{ headers: { ...headers, 'Set-Cookie': await issue(secret, account) } },
		);
	}
	if (request.method !== 'GET') return json({}, 405);
	if (path === prefix + 'start') {
		const state = crypto.randomUUID();
		const auth = new URL('https://openapi.zhihu.com/authorize');
		auth.search = new URLSearchParams({ app_id: '1471', response_type: 'code', redirect_uri: callback, state }).toString();
		const device = url.searchParams.get('device');
		const port = Number(url.searchParams.get('port'));
		if (device !== null || url.searchParams.has('port')) {
			if (!device || !/^[\w-]{43}$/.test(device) || !Number.isInteger(port) || port < 1024 || port > 65535) return json({}, 400);
			return redirect(auth.href, await issue(secret, { kind: 'pending', value: state, expires: Date.now() + 600000, device, port }));
		}
		return redirect(auth.href, await issue(secret, { kind: 'pending', value: state, expires: Date.now() + 600000 }));
	}
	const account = await readAccount(request, secret);
	if (path === prefix + 'session') {
		return json(
			account?.kind === 'session' ? { authorized: true, name: account.value, expiresAt: account.expires } : { authorized: false },
		);
	}
	if (path !== '/auth/callback') return json({}, 404);
	const desktop =
		account?.kind === 'pending' && account.device && account.port ? 'http://127.0.0.1:' + account.port + '/return/' + account.device : '';
	const finish = (result: keyof typeof messages, nextCookie?: string) =>
		redirect(desktop ? desktop + '#error=' + result : origin + prefix + 'result?result=' + result, nextCookie);
	// Electron supplies the fallback only for an observed main-frame HTTP redirect from the official authorize endpoint.
	// Standard state is preferred. For state-less browser callbacks accept only a navigation
	// referred by Zhihu's dedicated OAuth origin; arbitrary zhihu.com content is excluded.
	const referrer = URL.canParse(request.headers.get('Referer') || '') ? new URL(request.headers.get('Referer')!) : null;
	const providerReturn =
		desktop &&
		referrer?.origin === 'https://openapi.zhihu.com' &&
		request.headers.get('Sec-Fetch-Mode') === 'navigate' &&
		request.headers.get('Sec-Fetch-Dest') === 'document';
	const state =
		url.searchParams.get('state') ?? (desktop ? (providerReturn ? account?.value : null) : request.headers.get('X-Wenwen-Redirect-State'));
	if (account?.kind !== 'pending' || !state || state !== account.value) return finish('mismatch');
	const code = url.searchParams.get('authorization_code') || url.searchParams.get('code');
	if (!code || code.length > 4096 || url.searchParams.has('error')) return finish('denied', cookie('', 0));
	try {
		const response = await fetch('https://openapi.zhihu.com/access_token', {
			method: 'POST',
			redirect: 'error',
			signal: AbortSignal.timeout(12000),
			body: new URLSearchParams({
				app_id: '1471',
				app_key: env.ZHIHU_OAUTH_APP_KEY,
				grant_type: 'authorization_code',
				redirect_uri: callback,
				code,
			}),
		});
		if (!response.ok) return finish('failed', cookie('', 0));
		const body = await response.json<any>();
		const data = body?.access_token ? body : body?.data || body?.Data;
		if (typeof data?.access_token !== 'string' || !data.access_token) return finish('failed', cookie('', 0));
		const lifetime = Math.min(Number(data.expires_in ?? body.expires_in ?? 3600), 3600);
		if (!Number.isFinite(lifetime) || lifetime < 1) return finish('failed', cookie('', 0));
		const expires = Date.now() + lifetime * 1000;
		let name = '';
		if (env.ZHIHU_ACCESS_SECRET) {
			try {
				const profile = await fetch('https://openapi.zhihu.com/user', {
					redirect: 'error',
					signal: AbortSignal.timeout(4000),
					headers: {
						Authorization: 'Bearer ' + env.ZHIHU_ACCESS_SECRET,
						'X-OAuth-Token': data.access_token,
						'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
					},
				});
				if (profile.ok) {
					const p = await profile.json<any>();
					const user = p?.data || p?.Data || p?.user;
					const label = user?.name || user?.Fullname || user?.fullname;
					if (typeof label === 'string') name = label.slice(0, 80);
				}
			} catch {
				/* A nickname is optional for login. */
			}
		}
		if (desktop) {
			const grant = await issue(secret, {
				kind: 'handoff',
				value: name,
				device: account.device,
				sessionId: crypto.randomUUID(),
				sessionExpiry: expires,
				expires: Math.min(expires, Date.now() + 90000),
			});
			return redirect(desktop + '#ticket=' + grant.slice(cookieName.length + 1, grant.indexOf(';')), cookie('', 0));
		}
		return finish('ok', await issue(secret, { kind: 'session', value: name, sessionId: crypto.randomUUID(), expires }));
	} catch {
		return finish('failed', cookie('', 0));
	}
}
