const { searchZhihu } = require("../modules/zhihu-search/search.cjs");
const origin = "https://developer.zhihu.com";
const messages = {
  NOT_CONFIGURED: "问问尚未配置知乎检索",
  AUTH_FAILED: "知乎检索凭据或权限无效",
  QUOTA_EXHAUSTED: "知乎检索额度已用完",
  RATE_LIMITED: "知乎检索暂时受限，请稍后再试",
  BUSY: "已有知乎检索正在进行",
  TIMEOUT: "知乎检索超时",
  INVALID_RESPONSE: "知乎检索返回格式无效",
  UNAVAILABLE: "知乎检索暂时不可用",
};
function failure(code) {
  return Object.assign(new Error(messages[code]), { code });
}

async function fetchJson(fetch, url, secret, signal) {
  signal.throwIfAborted();
  let response;
  try {
    response = await fetch(url, {
      signal,
      redirect: "error",
      headers: {
        Authorization: "Bearer " + secret,
        "X-Request-Timestamp": String(Math.floor(Date.now() / 1000)),
        "Content-Type": "application/json",
      },
    });
  } catch {
    signal.throwIfAborted();
    throw failure("UNAVAILABLE");
  }
  if ([401, 403].includes(response.status)) throw failure("AUTH_FAILED");
  if (response.status === 429) throw failure("RATE_LIMITED");
  if (!response.ok) throw failure("UNAVAILABLE");
  let body;
  try {
    body = await response.json();
  } catch {
    signal.throwIfAborted();
    throw failure("INVALID_RESPONSE");
  }
  if (body?.Code === 20001) throw failure("AUTH_FAILED");
  if (body?.Code === 30001) throw failure("RATE_LIMITED");
  if (!Number.isInteger(body?.Code)) throw failure("INVALID_RESPONSE");
  if (body.Code !== 0) throw failure("UNAVAILABLE");
  return body.Data;
}

function createZhihuSearch({
  getAccessSecret = () => process.env.WENWEN_ZHIHU_ACCESS_SECRET,
  fetch = globalThis.fetch,
  timeoutMs = 10000,
} = {}) {
  let active = false;
  let retryAt = 0;
  let limitCode = "RATE_LIMITED";
  const provider = async ({ topic, limit, signal }) => {
    const secret = getAccessSecret()?.trim();
    if (!secret) throw failure("NOT_CONFIGURED");
    if (Date.now() < retryAt) throw failure(limitCode);
    const url = new URL("/api/v1/content/zhihu_search", origin);
    url.searchParams.set("Query", topic);
    url.searchParams.set("Count", String(limit));
    let data;
    try {
      data = await fetchJson(fetch, url, secret, signal);
    } catch (err) {
      if (err.code !== "RATE_LIMITED") throw err;
      signal.throwIfAborted();
      limitCode = "RATE_LIMITED";
      retryAt = Date.now() + 60000;
      // 平台的频率限制与日额度可能共用错误码，仅在受限时查询剩余额度。
      const quotaUrl = new URL("/api/v1/quota?APIIDs=zhihu_search", origin);
      const quotas = await fetchJson(fetch, quotaUrl, secret, signal).catch(
        () => null,
      );
      signal.throwIfAborted();
      if (
        Array.isArray(quotas) &&
        quotas.some(
          (row) => row?.APIID === "zhihu_search" && row.RemainingQuota === 0,
        )
      )
        limitCode = "QUOTA_EXHAUSTED";
      throw failure(limitCode);
    }
    if (!Array.isArray(data?.Items)) throw failure("INVALID_RESPONSE");
    return { source: "zhihu_search", items: data.Items };
  };
  return async function search(request) {
    request.signal.throwIfAborted();
    if (active) throw failure("BUSY");
    const timerController = new AbortController();
    const signal = AbortSignal.any([request.signal, timerController.signal]);
    const timer = setTimeout(
      () => timerController.abort(failure("TIMEOUT")),
      timeoutMs,
    );
    active = true;
    try {
      return await searchZhihu({ ...request, signal }, provider);
    } finally {
      clearTimeout(timer);
      active = false;
    }
  };
}

module.exports = { createZhihuSearch };
