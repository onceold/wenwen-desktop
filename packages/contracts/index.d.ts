/** 主体契约 v1。破坏性变更必须提升 apiVersion。 */
export type Action =
  | "nothing"
  | "idle_animation"
  | "soft_nudge"
  | "break_reminder"
  | "ask_to_listen"
  | "giveback_hint";
export interface Candidate {
  action: Action;
  confidence: number;
  text?: string;
  mode?: PresenceMode;
}
export interface RuleResult {
  allowed: boolean;
  reason: string;
}
export interface ModuleContext {
  readonly apiVersion: 1;
  /** 停用、启动失败和超时后取消；异步任务须主动响应。 */
  readonly signal: AbortSignal;
  storage: {
    get(key: string): JsonValue | undefined;
    set(key: string, value: JsonValue): void;
    delete(key: string): void;
  };
  settings: { get(): Readonly<Settings> };
  policy: { check(candidate: Candidate): RuleResult };
  actions: { submit(candidate: Candidate): RuleResult };
  events: {
    subscribe(
      event: "settings.changed" | "pet.changed",
      listener: (payload: unknown) => void,
    ): () => void;
  };
  logger: { info(event: string): void };
}
export interface Settings {
  proactiveEnabled: boolean;
  dailyLimit: number;
  minIntervalMinutes: number;
  quietStart: number;
  quietEnd: number;
  silentDay: string;
}
export interface TreeholeModule {
  id: string;
  name: string;
  description: string;
  version: string;
  apiVersion: 1;
  /** 省略时兼容旧模块的四项权限，不包含 storage。建议始终显式声明。 */
  permissions?: ModulePermission[];
  /** 依赖模块 ID；必须已注册且运行，不会自动打开被用户停用的依赖。 */
  requires?: string[];
  /** 描述性能力名称，当前不提供跨模块 RPC。 */
  capabilities?: string[];
  /** 可选同步纯决策；宿主隔离输入、验证输出，结果仍需规则复核。 */
  decide?(input: DecisionInput): Candidate;
  start(
    context: ModuleContext,
  ): void | (() => void) | Promise<void | (() => void)>;
}
export type ModulePermission =
  | "settings.read"
  | "policy.check"
  | "actions.submit"
  | "events.subscribe"
  | "storage";
export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** 主体生成的只读快照；pet.changed 仅订阅，无任意模块发布权限。 */
export interface PetState {
  mode: PresenceMode | "bubble";
  text: string;
  active: boolean;
}

export type PresenceMode =
  | "idle"
  | "blink"
  | "gaze"
  | "sway"
  | "stretch"
  | "hop"
  | "rest"
  | "run"
  | "crawl"
  | "scratch"
  | "hug-icon"
  | "nibble-icon";
export interface DecisionInput {
  purpose?: "presence";
  sample?: number;
  hour?: number;
  proactiveEnabled?: boolean;
  policyAllowed?: boolean;
  idleSeconds: number;
  contextReliable?: boolean;
  /** 明确风险时沉默；目前没有情绪或危机识别器。 */
  risk?: boolean;
}

/** 会话编排只在本次主题获准后构造请求；signal 随撤回、停止或关闭而取消。 */
export interface ZhihuSearchRequest {
  readonly topic: string;
  readonly limit: number;
  readonly signal: AbortSignal;
}
export interface ZhihuSearchResult {
  title: string;
  url: string;
  source: "知乎";
  author: string;
  /** 服务提供的摘要。模型归纳须由消费方单独标记。 */
  sourceExcerpt: string;
  /** 收到本批结果的 UTC ISO 8601 时间。 */
  fetchedAt: string;
}
export type ZhihuSearchProvider = (request: ZhihuSearchRequest) => Promise<{
  source: "zhihu_search";
  items: unknown[];
}>;
