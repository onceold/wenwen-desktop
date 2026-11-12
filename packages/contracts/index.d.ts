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
}
export interface RuleResult {
  allowed: boolean;
  reason: string;
}
export interface ModuleContext {
  readonly apiVersion: 1;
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
  start(
    context: ModuleContext,
  ): void | (() => void) | Promise<void | (() => void)>;
}
