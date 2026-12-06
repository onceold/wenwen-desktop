import { zhihu } from './zhihu';
import { DurableObject } from 'cloudflare:workers';

function reply(status: number, data: unknown = {}) {
	return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

class InputError extends Error {
	constructor(readonly status: number) {
		super();
	}
}

async function readJson(body: ReadableStream<Uint8Array> | null, limit: number, signal: AbortSignal) {
	const reader = body?.getReader();
	if (!reader) throw new InputError(400);
	const cancel = () => {
		void reader.cancel().catch(() => {});
	};
	signal.addEventListener('abort', cancel);
	const decoder = new TextDecoder();
	let text = '';
	let bytes = 0;
	try {
		for (;;) {
			signal.throwIfAborted();
			const { done, value } = await reader.read();
			signal.throwIfAborted();
			if (done) break;
			bytes += value.byteLength;
			if (bytes > limit) {
				cancel();
				throw new InputError(413);
			}
			text += decoder.decode(value, { stream: true });
		}
		try {
			return JSON.parse(text + decoder.decode());
		} catch {
			throw new InputError(400);
		}
	} finally {
		signal.removeEventListener('abort', cancel);
		reader.releaseLock();
	}
}

function quota(value: string) {
	if (value === 'unlimited') return Infinity;
	const n = Number(value);
	if (!Number.isSafeInteger(n) || n < 0) throw Error('Invalid quota');
	return n;
}

export class Gateway extends DurableObject<Env> {
	private readonly busy = new Set<string>();

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS usage(day TEXT, bucket TEXT, n INTEGER NOT NULL, PRIMARY KEY(day,bucket))');
	}

	private reserve(id: string, invite: boolean) {
		const buckets: [string, number][] = [
			['all', quota(this.env.DAILY_REQUESTS)],
			[id, quota(this.env.GUEST_REQUESTS)],
		];
		if (invite) buckets.push(['invite', quota(this.env.DAILY_INVITES)]);
		const day = new Date().toISOString().slice(0, 10);
		const sql = this.ctx.storage.sql;
		return this.ctx.storage.transactionSync(() => {
			sql.exec('DELETE FROM usage WHERE day < ?', day);
			for (const [key, max] of buckets) {
				const [row] = sql.exec<{ n: number }>('SELECT n FROM usage WHERE day=? AND bucket=?', day, key).toArray();
				if ((row?.n ?? 0) >= max) return false;
			}
			for (const [key] of buckets) sql.exec('INSERT INTO usage VALUES(?,?,1) ON CONFLICT(day,bucket) DO UPDATE SET n=n+1', day, key);
			return true;
		});
	}

	async fetch(req: Request) {
		const id = req.headers.get('x-wenwen-install');
		if (!id || !/^[a-f0-9-]{36}$/.test(id)) return reply(403);
		if (this.busy.has(id) || this.busy.size >= 4) return reply(429);
		this.busy.add(id);
		try {
			let input;
			const receive = AbortSignal.any([req.signal, AbortSignal.timeout(15000)]);
			try {
				input = await readJson(req.body, 196608, receive);
			} catch (err) {
				return reply(receive.aborted ? 408 : err instanceof InputError ? err.status : 400);
			}
			const messages = input?.messages;
			if (
				!Array.isArray(messages) ||
				!messages.length ||
				messages.length > 14 ||
				!messages.every(
					(m) => m && ['system', 'assistant', 'user'].includes(m.role) && typeof m.content === 'string' && m.content.length <= 4000,
				)
			)
				return reply(400);

			const model = String(this.env.UPSTREAM_MODEL).trim();
			const url = new URL(this.env.UPSTREAM_URL);
			if (
				!model ||
				model.length > 200 ||
				!this.env.UPSTREAM_API_KEY ||
				url.username ||
				url.password ||
				url.search ||
				url.hash ||
				!(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
			)
				return reply(502);
			url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '') + '/chat/completions';
			if (!this.reserve(id, input.model === 'wenwen-invite')) return reply(429);
			const signal = AbortSignal.any([req.signal, AbortSignal.timeout(25000)]);
			const result = await fetch(url, {
				method: 'POST',
				redirect: 'manual',
				signal,
				headers: { Authorization: 'Bearer ' + this.env.UPSTREAM_API_KEY, 'Content-Type': 'application/json' },
				body: JSON.stringify({ model, messages: messages.map(({ role, content }) => ({ role, content })), stream: false, max_tokens: 600 }),
			});
			if (!result.ok) {
				await result.body?.cancel();
				return reply(result.status === 429 ? 429 : 502);
			}
			const content = (await readJson(result.body, 65536, signal))?.choices?.[0]?.message?.content;
			if (typeof content !== 'string' || !content.trim() || content.length > 4000) return reply(502);
			return reply(200, { choices: [{ message: { content } }] });
		} catch {
			return reply(502);
		} finally {
			this.busy.delete(id);
		}
	}
}

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		if (url.pathname === '/auth/callback' || url.pathname.startsWith('/auth/zhihu/')) return zhihu(request, env);
		if (request.method !== 'POST' || url.pathname !== '/chat/completions' || url.search) return reply(404);
		try {
			return await env.GATEWAY.getByName('wenwen-global').fetch(request);
		} catch {
			return reply(502);
		}
	},
} satisfies ExportedHandler<Env>;
