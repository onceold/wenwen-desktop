const http = require("node:http");
const { randomBytes, createHash } = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);
const origin = "https://test.wenwen.icu";
async function externalLoginUrl(url) {
  if (process.platform !== "win32") return url;
  try {
    const { stdout } = await run(
      "reg.exe",
      [
        "query",
        "HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice",
        "/v",
        "ProgId",
      ],
      { windowsHide: true, timeout: 2500 },
    );
    if (/\bREG_SZ\s+IE\.HTTPS\s*$/im.test(stdout))
      return "microsoft-edge:" + url;
  } catch {
    /* Windows may manage the default handler without this registry key. */
  }
  return url;
}
const cookieName = "__Host-wenwen-zhihu";
const errors = {
  mismatch: "知乎未返回可核对的授权来源，本次登录未完成",
  failed: "知乎授权码兑换失败，请重新登录",
  denied: "已取消知乎授权",
};

async function browserLogin(openBrowser, redeem, signal) {
  const verifier = randomBytes(32).toString("base64url");
  const device = createHash("sha256").update(verifier).digest("base64url");
  const route = "/return/" + device;
  const completed = Promise.withResolvers();
  const server = http.createServer({
    maxHeaderSize: 8192,
    requestTimeout: 10000,
    headersTimeout: 10000,
  });
  let localOrigin,
    processing = false;
  const abort = () => completed.reject(signal.reason);
  // Attach immediately, including while the OS browser is being launched.
  completed.promise.catch(() => {});
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const port = server.address().port;
    localOrigin = "http://127.0.0.1:" + port;
    server.on("request", async (req, res) => {
      const send = (status, text, type = "text/plain") => {
        res.writeHead(status, {
          "Content-Type": type + "; charset=utf-8",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
          "Content-Security-Policy":
            "default-src 'none'; script-src 'nonce-" +
            device +
            "'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
          "X-Content-Type-Options": "nosniff",
        });
        res.end(text);
      };
      if (req.url !== route || req.headers.host !== "127.0.0.1:" + port)
        return send(404, "无效的登录请求");
      if (req.method === "GET")
        return send(
          200,
          `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>问问 · 知乎登录</title><p>正在将授权结果返回问问…</p><script nonce="${device}">
      const fragment=location.hash.slice(1); history.replaceState(null,"",location.pathname);
      (async()=>{const message=document.querySelector("p");try {if(!fragment) throw Error(); const response=await fetch(location.pathname,{method:"POST",headers:{"Content-Type":"text/plain"},body:fragment});message.textContent=await response.text()} catch {message.textContent="未能连接问问，请回到工作台重新登录。"}})();
      </script></html>`,
          "text/html",
        );
      if (
        req.method !== "POST" ||
        req.headers.origin !== localOrigin ||
        req.headers["content-type"] !== "text/plain"
      )
        return send(403, "请求来源无效");
      if (processing) return send(409, "正在完成登录");
      processing = true;
      try {
        let payload = "";
        for await (const chunk of req) {
          if (payload.length + chunk.length > 4096)
            return send(413, "回调过长");
          payload += chunk.toString("ascii");
        }
        const fields = new URLSearchParams(payload);
        if (Object.hasOwn(errors, fields.get("error")))
          throw Error(errors[fields.get("error")]);
        const ticket = fields.get("ticket");
        if (!ticket || !/^[\w-]{1,2048}\.[\w-]{43}$/.test(ticket))
          return send(400, "登录信息无效");
        const info = await redeem(ticket, verifier, signal);
        signal.throwIfAborted();
        send(200, "登录成功，可以关闭此页面，返回问问。");
        completed.resolve(info);
      } catch (error) {
        send(400, "本次登录未完成，请返回问问查看提示。");
        completed.reject(error);
      } finally {
        processing = false;
      }
    });
    signal.throwIfAborted();
    signal.addEventListener("abort", abort, { once: true });
    const start = new URL("/auth/zhihu/start", origin);
    start.search = new URLSearchParams({
      device,
      port: String(port),
    }).toString();
    await openBrowser(start.href);
    return await completed.promise;
  } finally {
    signal.removeEventListener("abort", abort);
    server.close();
    server.closeIdleConnections();
    const cleanup = setTimeout(() => server.closeAllConnections(), 1000);
    cleanup.unref();
  }
}
function createZhihuAccount(parent) {
  const { session, shell } = require("electron");
  const saved = session.fromPartition("persist:wenwen-zhihu-account");
  let pending;
  parent.once("closed", () => pending?.abort(Error("已取消知乎登录")));
  async function redeem(ticket, verifier, signal) {
    let response;
    try {
      response = await fetch(origin + "/auth/zhihu/redeem", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
        headers: {
          Cookie: cookieName + "=" + ticket,
          Authorization: "Bearer " + verifier,
        },
      });
    } catch {
      throw Error("无法连接问问登录服务，请重新登录");
    }
    if (!response.ok) throw Error("本次浏览器授权已失效，请重新登录");
    const info = await response.json();
    const value = response.headers
      .get("set-cookie")
      ?.match(/^__Host-wenwen-zhihu=([\w-]+\.[\w-]+);/)?.[1];
    if (!value || info.authorized !== true || !(info.expiresAt > Date.now()))
      throw Error("未收到有效登录会话");
    signal.throwIfAborted();
    await saved.cookies.set({
      url: origin,
      name: cookieName,
      value,
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "lax",
      expirationDate: info.expiresAt / 1000,
    });
    await saved.cookies.flushStore();
    return info;
  }
  return async (command) => {
    if (command === "zhihu-account-cancel") {
      pending?.abort(Error("已取消知乎登录"));
      return;
    }
    if (command === "zhihu-account-login") {
      if (pending) throw Error("请先完成或取消当前登录");
      pending = new AbortController();
      const timer = setTimeout(
        () => pending?.abort(Error("本次登录已超时，请重试")),
        600000,
      );
      try {
        return await browserLogin(
          async (url) => shell.openExternal(await externalLoginUrl(url)),
          redeem,
          pending.signal,
        );
      } finally {
        clearTimeout(timer);
        pending = undefined;
      }
    }
    if (command === "zhihu-account-logout") {
      await saved.cookies.remove(origin, cookieName);
      await saved.cookies.flushStore();
      return { authorized: false };
    }
    const [current] = await saved.cookies.get({
      url: origin,
      name: cookieName,
    });
    if (!current) return { authorized: false };
    try {
      const res = await fetch(origin + "/auth/zhihu/session", {
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: { Cookie: cookieName + "=" + current.value },
      });
      if (!res.ok) throw Error();
      const info = await res.json();
      if (typeof info.authorized !== "boolean") throw Error();
      return info;
    } catch {
      throw Error("暂时无法核对知乎登录状态，请重试");
    }
  };
}
module.exports = { createZhihuAccount, browserLogin };
