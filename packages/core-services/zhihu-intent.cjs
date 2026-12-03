const crisis =
  /自杀|自残|想死|不想活|结束生命|轻生|活不下去|想跳楼|割腕|伤害自己|要杀人/;
const crisisNotice =
  "我担心你现在的安全。先联系一位能到你身边的人；如果你或他人正面临即时危险，请联系当地急救服务。";
const clarify =
  "你想在知乎查什么？可以发「知乎搜 阳台薄荷怎么养」，写上想公开查询的关键词就好。";
const searchVerb =
  /^(?:搜索|搜搜|搜一搜|搜|检索|查询|查查|查一查|查找|查|找找|找|看看)(?:一下|下)?/;
const discussion =
  /(?:有(?:哪些|什么|没有)(?:相关的?)?(?:回答|看法|经验|讨论|建议|说法|推荐)|(?:大家|网友|知友)?(?:都)?(?:怎么说|怎么看|如何评价))$/;
const searchNoun =
  /(?:的|相关的?)(?:知乎)?(?:相关的?)?(?:回答|文章|讨论|看法|经验|内容|建议)$/;
const sensitive =
  /[\r\n@]|https?:|(?:\d[\s-]?){7}|我叫|身份证|手机号|家庭住址|我的住址|微信号|银行卡|我的邮箱|密码是/;
function zhihuIntent(input) {
  if (!input.includes("知乎")) return null;
  if (/(?:不要|不用|别|无需|不想|不必).{0,12}(?:知乎|搜|查)/.test(input))
    return null;
  const text = input
    .trim()
    .replace(
      /^(?:问问[，,：:\s]*)?(?:请问[，,\s]*)?(?:可不可以|能不能|可以|能否|能)?(?:请你|麻烦你|请|麻烦)?(?:帮我|给我|替我|我想知道|我想看看)?/,
      "",
    )
    .replace(/[吗呢呀吧？?！!。]+$/u, "")
    .trim();
  let topic;
  const verbFirst = searchVerb.test(text);
  const lead = text.replace(searchVerb, "").trim();
  const marker = lead.match(/^(?:在|去|到|用)?知乎(上|里)?/);
  if (marker) {
    const rest = lead.slice(marker[0].length).trim();
    const question =
      /怎么|如何|什么|哪|有没有|是否|关于|好不好|能否|吗[？?]?$/.test(rest) ||
      /[?？]$/.test(input.trim());
    if (
      verbFirst ||
      searchVerb.test(rest) ||
      /^[：:]/.test(rest) ||
      (marker[1] && question)
    ) {
      topic = rest
        .replace(searchVerb, "")
        .replace(/^(?:有哪些|有什么|有没有)(?:关于|人讨论过)/, "")
        .replace(
          /^(?:大家|网友|知友)?(?:怎么看待|如何评价|对|关于|有人讨论过)/,
          "",
        )
        .replace(discussion, "")
        .replace(searchNoun, "");
    }
  }
  if (topic === undefined) {
    const suffix = text.match(
      /^(.+?)[，,？?\s]*(?:在)?知乎(?:上|里)?(?:的)?(.+)$/,
    );
    if (!suffix) return null;
    if (discussion.test(suffix[2])) topic = suffix[1];
    else if (
      verbFirst &&
      /^(?:相关的?)?(?:文章|讨论|回答|内容)$/.test(suffix[2])
    )
      topic = suffix[1].replace(searchVerb, "").replace(/(?:相关的?|的)$/, "");
    else return null;
  }
  if (crisis.test(input)) return { notice: crisisNotice };
  topic = topic.replace(/^[，,：:\s「“"]+|[，,。？?\s」”"]+$/gu, "").trim();
  if (!topic || [...topic].length > 80 || sensitive.test(topic))
    return { notice: clarify };
  return { topic };
}
module.exports = { zhihuIntent, crisis, crisisNotice };
