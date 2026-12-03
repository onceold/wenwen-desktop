function contentLink(raw) {
  if (typeof raw !== "string" || !URL.canParse(raw)) return null;
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.port || url.username || url.password)
    return null;
  const isQuestion =
    ["www.zhihu.com", "zhihu.com"].includes(url.hostname) &&
    /^\/question\/\d+(?:\/answer\/\d+)?\/?$/.test(url.pathname);
  const isArticle =
    url.hostname === "zhuanlan.zhihu.com" && /^\/p\/\d+\/?$/.test(url.pathname);
  return isQuestion || isArticle ? url.href : null;
}

function textField(value) {
  return typeof value === "string" ? value.trim() : "";
}

/** @param {import("../../contracts").ZhihuSearchRequest} request
 * @param {import("../../contracts").ZhihuSearchProvider} provider
 * @returns {Promise<import("../../contracts").ZhihuSearchResult[]>}
 */
async function searchZhihu(request, provider) {
  const topic = textField(request?.topic);
  const { limit, signal } = request ?? {};
  if (
    !topic ||
    [...topic].length > 80 ||
    /[\r\n]/.test(topic) ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 10 ||
    !(signal instanceof AbortSignal) ||
    Object.keys(request).some(
      (key) => !["topic", "limit", "signal"].includes(key),
    )
  )
    throw new TypeError("知乎检索请求无效");
  signal.throwIfAborted();
  let onAbort;
  const cancelled = new Promise((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    const reply = await Promise.race([
      cancelled,
      provider({ topic, limit, signal }),
    ]);
    signal.throwIfAborted();
    if (!Array.isArray(reply?.items))
      throw new TypeError("知乎检索结果格式无效");
    if (reply.source !== "zhihu_search") return [];
    const fetchedAt = new Date().toISOString();
    const results = [];
    for (const row of reply.items) {
      const url = contentLink(row?.Url);
      const title = textField(row?.Title);
      const author = textField(row?.AuthorName);
      const sourceExcerpt = textField(row?.ContentText);
      if (!url || !title || !author || !sourceExcerpt) continue;
      results.push({
        title,
        url,
        source: "知乎",
        author,
        sourceExcerpt,
        fetchedAt,
      });
      if (results.length === limit) break;
    }
    return results;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

module.exports = { searchZhihu };
