/**
 * Core contracts. Everything in `src/core` is browser-agnostic: it never touches
 * `browser.*` directly, so it can be unit-tested in Node and reused elsewhere.
 */

/** A single normalized piece of information collected by a source. */
export interface BriefItem {
  /** Stable within one collection run, e.g. `ics:abc123`. */
  id: string;
  /** Id of the source that produced it. Filled in by the pipeline. */
  sourceId: string;
  kind: 'event' | 'reminder' | 'weather' | 'article' | 'quote' | 'message' | 'note';
  title: string;
  /** Optional longer text: event location, article summary, weather details. */
  detail?: string;
  /** ISO 8601 start time, if the item is anchored in time. */
  start?: string;
  /** ISO 8601 end time. */
  end?: string;
  allDay?: boolean;
  url?: string;
  /** Free-form extra fields a source wants the LLM (or UI) to see. */
  meta?: Record<string, string | number | boolean>;
}

/**
 * How a source's data is treated before it reaches the LLM.
 * - `full`: sent as is.
 * - `redacted`: titles, details and URLs are replaced; times and kinds stay,
 *   so the model can still say "you have 3 meetings, the first at 9:30".
 * - `local`: never sent to the LLM, only rendered in the UI as raw items.
 */
export type PrivacyMode = 'full' | 'redacted' | 'local';

/** Declarative description of a source setting; the options page renders it. */
export type SettingField =
  | { key: string; label: string; type: 'text' | 'url' | 'password'; placeholder?: string; help?: string; required?: boolean }
  | { key: string; label: string; type: 'number'; min?: number; max?: number; step?: number; help?: string }
  | { key: string; label: string; type: 'select'; options: { value: string; label: string }[]; help?: string }
  | { key: string; label: string; type: 'account'; provider: Account['provider'] | readonly Account['provider'][]; help?: string }
  | { key: string; label: string; type: 'textarea'; placeholder?: string; help?: string };

export type SourceConfig = Record<string, string | number | undefined>;

export interface Account {
  accountId: string;
  provider: 'microsoft' | 'google';
  label: string;
  username?: string;
  tenantId?: string;
}

export interface SourceContext {
  /** "Now" for this run. Injected so tests are deterministic. */
  now: Date;
  /** IANA time zone of the user, e.g. `Europe/Warsaw`. */
  timeZone: string;
  /** BCP 47 language the brief is written in, e.g. `ru` or `en`. */
  locale: string;
  fetch: typeof fetch;
  signal?: AbortSignal;
  accounts?: readonly Account[];
  /** Passing a rejected token requests renewal unless another call already replaced it. */
  getAccessToken?: (accountId: string, rejectedToken?: string) => Promise<string>;
}

/**
 * A pluggable data source. To add one, implement this interface in
 * `src/sources/<name>.ts` and register it in `src/sources/index.ts`.
 */
export interface Source<C extends SourceConfig = SourceConfig> {
  id: string;
  name: string;
  description: string;
  /** Fields shown on the options page. Values arrive in `collect` as `config`. */
  settings: SettingField[];
  defaultConfig: C;
  /** Sensible default; the user can override it per source instance. */
  defaultPrivacy: PrivacyMode;
  /** Origins this source needs at runtime, for optional host permissions. */
  requiredOrigins?: (config: C, accounts?: readonly Account[]) => string[];
  collect(config: C, ctx: SourceContext): Promise<BriefItem[]>;
}

/** A configured, enabled copy of a source. One source can have many instances. */
export interface SourceInstance {
  instanceId: string;
  sourceId: string;
  label: string;
  enabled: boolean;
  privacy: PrivacyMode;
  config: SourceConfig;
}

/** Structured output we ask the model for. */
export interface BriefDocument {
  headline: string;
  sections: BriefSection[];
}

export interface BriefSection {
  title: string;
  bullets: BriefBullet[];
}

export interface BriefBullet {
  text: string;
  priority: 'high' | 'normal' | 'low';
  /** Ids of BriefItems this bullet is based on; lets the UI link back. */
  itemIds?: string[];
}

export interface LLMRequest {
  system: string;
  prompt: string;
  /** JSON Schema of the expected structured answer. */
  schema: Record<string, unknown>;
  maxTokens: number;
  signal?: AbortSignal;
}

export interface LLMUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ProviderConfig {
  /** Provider id from `src/providers`. */
  id: string;
  apiKey: string;
  model: string;
  /** Optional override, e.g. a proxy or an OpenAI-compatible server. */
  baseUrl?: string;
}

export interface LLMProvider {
  id: string;
  name: string;
  defaultModel: string;
  /** Whether the provider works without an API key (e.g. a local server). */
  keyOptional?: boolean;
  /** Returns the parsed object that matches `schema`. */
  generate(
    req: LLMRequest,
    config: ProviderConfig,
    fetchImpl: typeof fetch,
  ): Promise<{ data: unknown; usage?: LLMUsage; model: string }>;
}

export interface SourceError {
  instanceId: string;
  label: string;
  message: string;
}

/** What gets cached and rendered on the new tab page. */
export interface BriefResult {
  generatedAt: string;
  /** Null when no LLM is configured or the call failed: the UI shows raw items. */
  document: BriefDocument | null;
  /** Every item collected, including `local` ones, for the raw view. */
  items: BriefItem[];
  /** Which instance produced which items, so the UI can group them. */
  groups: { instanceId: string; label: string; privacy: PrivacyMode; itemIds: string[] }[];
  errors: SourceError[];
  llmError?: string;
  /** True when a truncated model response led to a second request. */
  llmRetried?: boolean;
  model?: string;
  usage?: LLMUsage;
}
