const { randomUUID } = require("node:crypto");
const origin = "https://test.wenwen.icu";
const start = origin + "/auth/zhihu/start";
const authorize = "https://openapi.zhihu.com/authorize";
const callback = origin + "/auth/callback";
const finish = origin + "/auth/zhihu/result";
const name = "__Host-wenwen-zhihu";

function endpoint(href) {
  const url = new URL(href);
  return url.origin + url.pathname;
}

function createRedirectProof(id) {
  let state, observed, initiated;
  const mainFrame = (d) =>
    d.webContentsId === id && d.resourceType === "mainFrame";
  return {
    redirect(d) {
      if (!mainFrame(d)) return;
      observed = undefined;
      if (d.url === start && endpoint(d.redirectURL) === authorize) {
        state = new URL(d.redirectURL).searchParams.get("state");
      } else if (
        state &&
        endpoint(d.url) === authorize &&
        endpoint(d.redirectURL) === callback
      ) {
        observed = { id: d.id, url: d.redirectURL };
      }
    },
    navigate(source, target) {
      initiated =
        source &&
        endpoint(source) === authorize &&
        new URL(source).searchParams.get("state") === state &&
        state &&
        endpoint(target) === callback
          ? target
          : undefined;
    },
    headers(d, done) {
      const headers = d.requestHeaders;
      for (const key of Object.keys(headers))
        if (key.toLowerCase() === "x-wenwen-redirect-state")
          delete headers[key];
      if (
        mainFrame(d) &&
        ((observed?.id === d.id && observed.url === d.url) ||
          initiated === d.url)
      ) {
        headers["X-Wenwen-Redirect-State"] = state;
        initiated = undefined;
        observed = undefined;
      }
      done({ requestHeaders: headers });
    },
  };
}

function createZhihuAccount(parent) {
  const { BrowserWindow, session } = require("electron");
  const saved = session.fromPartition("persist:wenwen-zhihu-account");
  let pending;
  async function status() {
    const [current] = await saved.cookies.get({ url: origin, name });
    if (!current) return { authorized: false };
    return verify(current);
  }
  async function verify(current) {
    let response;
    try {
      response = await fetch(origin + "/auth/zhihu/session", {
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: { Cookie: name + "=" + current.value },
      });
      if (!response.ok) throw Error();
      const info = await response.json();
      if (typeof info.authorized !== "boolean") throw Error();
      return info;
    } catch {
      throw Error("暂时无法核对知乎登录状态，请重试");
    }
  }
  async function login() {
    if (pending) throw Error("知乎授权窗口已打开");
    const partition = session.fromPartition("wenwen-login-" + randomUUID(), {
      cache: false,
    });
    const win = new BrowserWindow({
      parent,
      modal: true,
      width: 620,
      height: 720,
      autoHideMenuBar: true,
      title: "登录知乎",
      webPreferences: {
        session: partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        devTools: false,
        webviewTag: false,
      },
    });
    pending = win;
    const wc = win.webContents;
    const proof = createRedirectProof(wc.id);
    partition.setPermissionCheckHandler(() => false);
    partition.setPermissionRequestHandler((_wc, _perm, done) => done(false));
    partition.on("will-download", (event) => event.preventDefault());
    wc.on("will-frame-navigate", (event) => {
      if (!["https:", "about:"].includes(new URL(event.url).protocol))
        event.preventDefault();
      if (event.isMainFrame)
        proof.navigate(
          event.initiator === wc.mainFrame ? event.initiator.url : null,
          event.url,
        );
    });
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    partition.webRequest.onBeforeRedirect(proof.redirect);
    partition.webRequest.onBeforeSendHeaders(proof.headers);
    partition.webRequest.onBeforeRequest((d, done) => {
      if (d.resourceType !== "mainFrame") return done({});
      const u = new URL(d.url);
      const allowed =
        u.protocol === "https:" &&
        !u.username &&
        !u.password &&
        !u.port &&
        (u.hostname === "zhihu.com" ||
          u.hostname.endsWith(".zhihu.com") ||
          [start, callback, finish].includes(endpoint(u.href)));
      done({ cancel: !allowed });
    });
    const completed = Promise.withResolvers();
    const timer = setTimeout(
      () => completed.reject(Error("本次登录已超时，请重试")),
      600000,
    );
    win.once("closed", () => completed.reject(Error("已取消知乎登录")));
    wc.on("render-process-gone", () =>
      completed.reject(Error("知乎授权窗口已关闭，请重试")),
    );
    wc.on("did-fail-load", (_e, code, _msg, _url, main) => {
      if (main && code !== -3)
        completed.reject(Error("知乎授权页面加载失败，请检查网络后重试"));
    });
    wc.on("did-navigate", (_e, href, httpStatus) => {
      if (httpStatus >= 400)
        return completed.reject(Error("知乎登录服务暂不可用，请稍后重试"));
      if (endpoint(href) !== finish) return;
      const result = new URL(href).searchParams.get("result");
      if (result === "ok") completed.resolve();
      else
        completed.reject(
          Error(
            {
              denied: "已取消知乎授权",
              mismatch: "无法校验本次知乎回调，请重新登录",
            }[result] || "知乎登录失败，请重新授权",
          ),
        );
    });
    void win.loadURL(start).catch((error) => {
      if (error.code !== "ERR_ABORTED")
        completed.reject(Error("无法打开知乎登录服务"));
    });
    try {
      await completed.promise;
      const [item] = await partition.cookies.get({ url: origin, name });
      if (!item?.httpOnly || !item.secure || !item.expirationDate)
        throw Error("未收到问问登录会话，请重新授权");
      const info = await verify(item);
      if (!info.authorized) throw Error("知乎登录会话无效，请重试");
      await saved.cookies.set({
        url: origin,
        name,
        value: item.value,
        path: "/",
        secure: true,
        httpOnly: true,
        sameSite: "lax",
        expirationDate: item.expirationDate,
      });
      await saved.cookies.flushStore();
      return info;
    } finally {
      clearTimeout(timer);
      if (!win.isDestroyed()) win.destroy();
      partition.webRequest.onBeforeRedirect(null);
      partition.webRequest.onBeforeSendHeaders(null);
      partition.webRequest.onBeforeRequest(null);
      pending = undefined;
      await partition.clearStorageData();
    }
  }
  return async (command) => {
    if (command === "zhihu-account-login") return login();
    if (command === "zhihu-account-logout") {
      if (pending) throw Error("请先关闭知乎授权窗口");
      await saved.cookies.remove(origin, name);
      await saved.cookies.flushStore();
      return { authorized: false };
    }
    return status();
  };
}
module.exports = { createZhihuAccount, createRedirectProof };
