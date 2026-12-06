const http = require("node:http");
const { DatabaseSync } = require("node:sqlite");
const {
  validateConfig,
} = require("../../packages/core-services/conversation.cjs");
function createGateway(env, upstream = fetch) {
  if (!env.UPSTREAM_API_KEY) throw Error("缺少 UPSTREAM_API_KEY");
  const config = validateConfig({
    baseUrl: env.UPSTREAM_URL || "https://api.deepseek.com",
    model: env.UPSTREAM_MODEL,
    apiKey: env.UPSTREAM_API_KEY,
  });
  const db = new DatabaseSync(env.QUOTA_DB || "quota.sqlite");
  db.exec(
    "CREATE TABLE IF NOT EXISTS usage(day TEXT, bucket TEXT, n INTEGER NOT NULL, PRIMARY KEY(day,bucket))",
  );
  const increase = db.prepare(
    "INSERT INTO usage VALUES(?,?,1) ON CONFLICT(day,bucket) DO UPDATE SET n=n+1",
  );
  const get = db.prepare("SELECT n FROM usage WHERE day=? AND bucket=?");
  const limit = (name) => {
    const setting = env[name] ?? "unlimited";
    if (setting === "unlimited") return Infinity;
    const value = Number(setting);
    if (!Number.isSafeInteger(value) || value < 0)
      throw Error("限额无效: " + name);
    return value;
  };
  const daily = limit("DAILY_REQUESTS"),
    guest = limit("GUEST_REQUESTS"),
    invites = limit("DAILY_INVITES");
  let active = 0;
  const busy = new Set();
  const server = http.createServer(async (req, res) => {
    const reply = (status, data = {}) => {
      if (!res.destroyed)
        res
          .writeHead(status, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          })
          .end(JSON.stringify(data));
    };
    if (req.method !== "POST" || req.url !== "/chat/completions")
      return reply(404);
    const id = req.headers["x-wenwen-install"];
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id))
      return reply(403);
    if (busy.has(id) || active >= 4) return reply(429);
    busy.add(id);
    active++;
    const cancel = new AbortController();
    res.once("close", () => cancel.abort());
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 196608) return reply(413);
        chunks.push(chunk);
      }
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks));
      } catch {
        return reply(400);
      }
      const messages = body?.messages;
      if (
        !Array.isArray(messages) ||
        !messages.length ||
        messages.length > 14 ||
        !messages.every(
          (m) =>
            m &&
            ["system", "assistant", "user"].includes(m.role) &&
            typeof m.content === "string" &&
            m.content.length <= 4000,
        )
      )
        return reply(400);
      const day = new Date().toISOString().slice(0, 10);
      const buckets = [
        ["all", daily],
        [id, guest],
      ];
      if (body.model === "wenwen-invite") buckets.push(["invite", invites]);
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("DELETE FROM usage WHERE day < ?").run(day);
        if (buckets.some(([key, max]) => (get.get(day, key)?.n || 0) >= max)) {
          db.exec("ROLLBACK");
          return reply(429);
        }
        for (const [key] of buckets) increase.run(day, key);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      const response = await upstream(config.baseUrl + "/chat/completions", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(25000)]),
        headers: {
          Authorization: "Bearer " + config.apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: config.model,
          messages: messages.map(({ role, content }) => ({ role, content })),
          stream: false,
          max_tokens: 600,
        }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        return reply(response.status === 429 ? 429 : 502);
      }
      const output = [];
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.length;
        if (bytes > 65536) return reply(502);
        output.push(chunk);
      }
      const content = JSON.parse(Buffer.concat(output)).choices?.[0]?.message
        ?.content;
      if (
        typeof content !== "string" ||
        !content.trim() ||
        content.length > 4000
      )
        return reply(502);
      reply(200, { choices: [{ message: { content } }] });
    } catch {
      reply(502);
    } finally {
      busy.delete(id);
      active--;
    }
  });
  server.requestTimeout = 15000;
  server.on("close", () => db.close());
  return server;
}
if (require.main === module)
  createGateway(process.env).listen(
    Number(process.env.PORT || 8787),
    process.env.HOST || "127.0.0.1",
  );
module.exports = { createGateway };
