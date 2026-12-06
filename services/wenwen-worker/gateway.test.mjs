import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm, mkdir } from 'node:fs/promises';
import { test } from 'node:test';
import { resolve } from 'node:path';
import ts from 'typescript';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

test('gateway contract, concurrent admission and SQLite quotas survive restart', async (t) => {
	const cache = resolve('../../.cache');
	await mkdir(cache, { recursive: true });
	const state = await mkdtemp(resolve(cache, 'wenwen-test-'));
	const source = await readFile(new URL('./src/index.ts', import.meta.url), 'utf8');
	const script = ts.transpileModule(source, {
		compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
	}).outputText;
	const oauth = ts.transpileModule(await readFile(new URL('./src/zhihu.ts', import.meta.url), 'utf8'), {
		compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
	}).outputText;
	let calls = 0;
	let hold;
	const start = (unlimited = false) =>
		new Miniflare(
			convertV4MiniflareOptions({
				modules: [
					{ type: 'ESModule', path: 'index.mjs', contents: script },
					{ type: 'ESModule', path: 'zhihu', contents: oauth },
				],
				compatibilityDate: '2026-11-23',
				durableObjects: { GATEWAY: { className: 'Gateway', useSQLite: true } },
				resourcePersistencePath: state,
				bindings: {
					UPSTREAM_URL: 'https://mock.invalid/v1',
					UPSTREAM_API_KEY: 'test-only',
					UPSTREAM_MODEL: 'mock',
					DAILY_REQUESTS: unlimited ? 'unlimited' : '6',
					GUEST_REQUESTS: unlimited ? 'unlimited' : '2',
					DAILY_INVITES: unlimited ? 'unlimited' : '1',
				},
				outboundService: async (req) => {
					assert.equal(req.url, 'https://mock.invalid/v1/chat/completions');
					assert.equal(req.headers.get('Authorization'), 'Bearer test-only');
					assert.equal((await req.json()).model, 'mock');
					calls++;
					if (hold) await hold;
					return Response.json({ choices: [{ message: { content: '你好' } }] });
				},
			}),
		);
	let mf = start();
	t.after(async () => {
		await mf.dispose();
		await rm(state, { recursive: true, force: true });
	});
	const send = (id, model = 'wenwen', body) =>
		mf.dispatchFetch('http://local/chat/completions', {
			method: 'POST',
			headers: { 'x-wenwen-install': id },
			body: body ?? JSON.stringify({ model, messages: [{ role: 'user', content: '你好' }] }),
		});
	const ids = Array.from({ length: 7 }, () => crypto.randomUUID());
	assert.equal((await send('bad')).status, 403);
	assert.equal((await send(ids[0], 'wenwen', 'x'.repeat(196609))).status, 413);
	assert.deepEqual(await (await send(ids[0], 'wenwen-invite')).json(), { choices: [{ message: { content: '你好' } }] });
	assert.equal((await send(ids[1], 'wenwen-invite')).status, 429);
	let release;
	hold = new Promise((r) => {
		release = r;
	});
	const first = send(ids[0]);
	for (let i = 0; calls < 2 && i < 200; i++) await new Promise((r) => setTimeout(r, 10));
	assert.equal((await send(ids[0])).status, 429);
	const pending = [first, ...ids.slice(1, 4).map((id) => send(id))];
	try {
		for (let i = 0; calls < 5 && i < 200; i++) await new Promise((r) => setTimeout(r, 10));
		assert.equal(calls, 5);
		assert.equal((await send(ids[4])).status, 429);
	} finally {
		release();
		hold = undefined;
	}
	assert.deepEqual(
		(await Promise.all(pending)).map((r) => r.status),
		[200, 200, 200, 200],
	);
	await mf.dispose();
	mf = start();
	assert.equal((await send(ids[0])).status, 429);
	assert.equal((await send(ids[5], 'wenwen-invite')).status, 429);
	assert.equal((await send(ids[5])).status, 200);
	assert.equal((await send(ids[6])).status, 429);
	assert.equal(calls, 6);
	await mf.dispose();
	mf = start(true);
	for (let i = 0; i < 7; i++) assert.equal((await send(ids[0], 'wenwen-invite')).status, 200);
	assert.equal(calls, 13);
	await mf.dispose();
	mf = start();
	assert.equal((await send(ids[0])).status, 429);
});
