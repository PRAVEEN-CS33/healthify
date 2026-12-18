import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Runtime AI configuration (API keys, on/off, and per-task routing).
 * Edited from Profile → AI Provider and persisted on-device. The service layer
 * reads it on every call, so changes apply immediately without a restart.
 *
 * Routing: each feature (search, food analysis, health score, image, voice)
 * names the provider + model to use. If that provider is off or fails, the
 * other enabled provider is tried with its own default model for the feature.
 */

export type AIProvider = 'gemini' | 'groq';
/** One route per feature. `text`-only configs from older versions are migrated on load. */
export type AITask = 'search' | 'food' | 'health' | 'vision' | 'voice';
export const ALL_TASKS: AITask[] = ['search', 'food', 'health', 'vision', 'voice'];

export interface ProviderConfig {
  key: string;
  enabled: boolean;
  /** @deprecated kept for older stored configs; routing now lives in `tasks`. */
  model?: string;
  /** @deprecated see `tasks.vision`. */
  visionModel?: string;
}

export interface TaskRoute {
  provider: AIProvider;
  /** Model id; blank means "the provider's default for this task". */
  model: string;
}

export interface AIConfig {
  /** Provider tried first for typed food analysis; kept in sync with tasks.food.provider. */
  preferred: AIProvider;
  gemini: ProviderConfig;
  groq: ProviderConfig;
  tasks: Record<AITask, TaskRoute>;
}

export const PROVIDER_META: Record<AIProvider, { label: string; short: string; hint: string; keyPrefix: string; consoleUrl: string }> = {
  gemini: {
    label: 'Google Gemini',
    short: 'Gemini',
    hint: 'Text, image and audio with one model family',
    keyPrefix: 'AIza',
    consoleUrl: 'https://aistudio.google.com/app/apikey',
  },
  groq: {
    label: 'Groq',
    short: 'Groq',
    hint: 'Fast GPT-OSS & Qwen models · Whisper for voice',
    keyPrefix: 'gsk_',
    consoleUrl: 'https://console.groq.com/keys',
  },
};

export const TASK_META: Record<AITask, { label: string; hint: string; icon: string }> = {
  search: { label: 'Food search', hint: 'Name suggestions as you type in the search box', icon: 'search-outline' },
  food: { label: 'Food analysis', hint: 'Calories and nutrients from a typed or spoken description', icon: 'restaurant-outline' },
  health: { label: 'Health score', hint: 'Food suggestions on the Insights health score', icon: 'heart-outline' },
  vision: { label: 'Image', hint: 'Analysing photos of your plate', icon: 'image-outline' },
  voice: { label: 'Voice', hint: 'Turning what you say into text', icon: 'mic-outline' },
};

/** Default model per provider and feature; users can override them in Settings. */
export const DEFAULT_TASK_MODELS: Record<AIProvider, Record<AITask, string>> = {
  gemini: {
    search: 'gemini-2.5-flash-lite',
    food: 'gemini-2.5-flash',
    health: 'gemini-2.5-flash',
    vision: 'gemini-2.5-flash',
    voice: 'gemini-2.5-flash',
  },
  groq: {
    search: 'openai/gpt-oss-20b',
    food: 'openai/gpt-oss-20b',
    health: 'openai/gpt-oss-120b',
    vision: 'qwen/qwen3.8-27b',
    voice: 'whisper-large-v3',
  },
};

/**
 * Model ids Groq has shut down (console.groq.com/docs/deprecations) → working
 * replacement. Stored configs naming one of these are migrated on load, and a
 * typed-in retired id is swapped before a request is sent.
 */
export const RETIRED_MODELS: Record<string, string> = {
  'llama-3.1-8b-instant': 'openai/gpt-oss-20b',
  'llama-3.3-70b-versatile': 'openai/gpt-oss-120b',
  'llama3-8b-8192': 'openai/gpt-oss-20b',
  'llama3-70b-8192': 'openai/gpt-oss-120b',
  'gemma2-9b-it': 'openai/gpt-oss-20b',
  'mixtral-8x7b-32768': 'openai/gpt-oss-120b',
  'qwen/qwen3-32b': 'openai/gpt-oss-120b',
  'qwen/qwen3.6-27b': 'qwen/qwen3.8-27b',
  'meta-llama/llama-4-scout-17b-16e-instruct': 'qwen/qwen3.8-27b',
  'meta-llama/llama-4-maverick-17b-128e-instruct': 'qwen/qwen3.8-27b',
  'llama-3.2-11b-vision-preview': 'qwen/qwen3.8-27b',
  'llama-3.2-90b-vision-preview': 'qwen/qwen3.8-27b',
  'distil-whisper-large-v3-en': 'whisper-large-v3-turbo',
};
export const liveModelId = (id: string) => RETIRED_MODELS[id.trim()] ?? id.trim();

/** Presets shown as chips in Settings (free text is still allowed). */
const GEMINI_TEXT = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro', 'gemini-2.0-flash'];
const GROQ_TEXT = ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'minimaxai/minimax-m2.7'];
export const TASK_MODEL_PRESETS: Record<AIProvider, Record<AITask, string[]>> = {
  gemini: {
    search: GEMINI_TEXT,
    food: GEMINI_TEXT,
    health: GEMINI_TEXT,
    vision: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    voice: ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-flash-lite'],
  },
  groq: {
    search: GROQ_TEXT,
    food: GROQ_TEXT,
    health: GROQ_TEXT,
    vision: ['qwen/qwen3.8-27b'],
    voice: ['whisper-large-v3', 'whisper-large-v3-turbo'],
  },
};

export const DEFAULT_TASKS: Record<AITask, TaskRoute> = {
  search: { provider: 'gemini', model: '' },
  food: { provider: 'gemini', model: '' },
  health: { provider: 'gemini', model: '' },
  vision: { provider: 'gemini', model: '' },
  voice: { provider: 'gemini', model: '' },
};

/** Model id to use for a task on a provider: the route's model if it names that provider, else the default. */
export const modelFor = (cfg: AIConfig, task: AITask, provider: AIProvider): string => {
  const route = cfg.tasks[task];
  const custom = route.provider === provider ? liveModelId(route.model) : '';
  return custom || DEFAULT_TASK_MODELS[provider][task];
};

const STORAGE_KEY = '@ai_config';

// Default keys come from .env.local (git-ignored; see .env.example), so no key
// lives in source control. Users can also enter their own keys in Settings.
export const DEFAULT_AI_CONFIG: AIConfig = {
  preferred: 'gemini',
  gemini: { key: process.env.EXPO_PUBLIC_GEMINI_API_KEY ?? '', enabled: true },
  groq: { key: process.env.EXPO_PUBLIC_GROQ_API_KEY ?? '', enabled: true },
  tasks: DEFAULT_TASKS,
};

let current: AIConfig = DEFAULT_AI_CONFIG;
let loading: Promise<AIConfig> | null = null;

const asProvider = (p: any, fallback: AIProvider): AIProvider => (p === 'groq' || p === 'gemini' ? p : fallback);

const merge = (stored: Partial<AIConfig> | null | undefined): AIConfig => {
  const preferred = asProvider(stored?.preferred, 'gemini');
  const st: any = stored?.tasks || {};
  // Retired ids become blank so the current default is used (and the Settings field shows it).
  const live = (m: unknown) => {
    const id = String(m ?? '').trim();
    return id in RETIRED_MODELS ? '' : id;
  };
  // Configs before per-feature routing had one `text` route (and before that, a
  // model per provider): it becomes the starting point for search, food and health.
  const legacyText: Partial<TaskRoute> | undefined = st.text ?? (
    stored?.[preferred]?.model ? { provider: preferred, model: stored[preferred]!.model } : undefined
  );
  const legacyVisionModel = preferred === 'groq' ? stored?.groq?.visionModel : stored?.[preferred]?.model;
  const route = (key: AITask, fallback?: Partial<TaskRoute>): TaskRoute => {
    const src = st[key] ?? fallback;
    return {
      provider: asProvider(src?.provider, DEFAULT_TASKS[key].provider),
      model: live(src?.model),
    };
  };
  const tasks: Record<AITask, TaskRoute> = {
    search: route('search', legacyText),
    food: route('food', legacyText),
    health: route('health', legacyText),
    vision: route('vision', legacyVisionModel ? { provider: preferred, model: legacyVisionModel } : undefined),
    voice: route('voice'),
  };
  return {
    preferred: tasks.food.provider,
    gemini: { ...DEFAULT_AI_CONFIG.gemini, ...(stored?.gemini || {}) },
    groq: { ...DEFAULT_AI_CONFIG.groq, ...(stored?.groq || {}) },
    tasks,
  };
};

/** Load from storage once; later calls return the cached promise. */
export const loadAIConfig = (): Promise<AIConfig> => {
  if (!loading) {
    loading = AsyncStorage.getItem(STORAGE_KEY)
      .then(raw => {
        if (raw) current = merge(JSON.parse(raw));
        return current;
      })
      .catch(() => current);
  }
  return loading;
};

/** Synchronous snapshot (defaults until loadAIConfig has resolved). */
export const getAIConfig = (): AIConfig => current;

export const saveAIConfig = async (cfg: AIConfig): Promise<void> => {
  current = merge(cfg);
  loading = Promise.resolve(current);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(current));
};

/** True when the provider is switched on and has a non-empty key. */
export const isProviderReady = (cfg: AIConfig, p: AIProvider) =>
  cfg[p].enabled && cfg[p].key.trim().length > 0;

/** Providers to try for a task, in order: the routed one first, then the other as fallback. */
export const providerOrderFor = (cfg: AIConfig, task: AITask): AIProvider[] => {
  const first = cfg.tasks[task].provider;
  const all: AIProvider[] = first === 'groq' ? ['groq', 'gemini'] : ['gemini', 'groq'];
  return all.filter(p => isProviderReady(cfg, p));
};

/** Short human summary for the Profile row, e.g. "Gemini for everything" or "Search Groq · Food Gemini · …". */
export const describeAIConfig = (cfg: AIConfig): string => {
  const anyReady = isProviderReady(cfg, 'gemini') || isProviderReady(cfg, 'groq');
  if (!anyReady) return 'No provider active';
  const used = ALL_TASKS.map(t => providerOrderFor(cfg, t)[0] ?? cfg.tasks[t].provider);
  const distinct = Array.from(new Set(used));
  if (distinct.length === 1) return `${PROVIDER_META[distinct[0]].short} for everything`;
  return ALL_TASKS.map((t, i) => `${TASK_META[t].label} ${PROVIDER_META[used[i]].short}`).join(' · ');
};
