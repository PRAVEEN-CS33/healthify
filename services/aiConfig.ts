import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Runtime AI configuration (API keys, on/off, and per-task routing).
 * Edited from Profile → AI Provider and persisted on-device. The service layer
 * reads it on every call, so changes apply immediately without a restart.
 *
 * Routing: each task (text, image, voice) names the provider + model to use.
 * If that provider is off or fails, the other enabled provider is tried with
 * its own default model for the task.
 */

export type AIProvider = 'gemini' | 'groq';
export type AITask = 'text' | 'vision' | 'voice';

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
  /** Provider tried first for text; kept in sync with tasks.text.provider. */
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
  text: { label: 'Text', hint: 'Typed descriptions, food search, health tips', icon: 'chatbox-ellipses-outline' },
  vision: { label: 'Image', hint: 'Analysing photos of your plate', icon: 'image-outline' },
  voice: { label: 'Voice', hint: 'Turning what you say into text', icon: 'mic-outline' },
};

/** Default model per provider and task; users can override them in Settings. */
export const DEFAULT_TASK_MODELS: Record<AIProvider, Record<AITask, string>> = {
  gemini: { text: 'gemini-2.5-flash', vision: 'gemini-2.5-flash', voice: 'gemini-2.5-flash' },
  groq: { text: 'openai/gpt-oss-20b', vision: 'qwen/qwen3.8-27b', voice: 'whisper-large-v3' },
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
export const TASK_MODEL_PRESETS: Record<AIProvider, Record<AITask, string[]>> = {
  gemini: {
    text: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash', 'gemini-2.5-flash-lite'],
    vision: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    voice: ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-flash-lite'],
  },
  groq: {
    text: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'minimaxai/minimax-m2.7'],
    vision: ['qwen/qwen3.8-27b'],
    voice: ['whisper-large-v3', 'whisper-large-v3-turbo'],
  },
};

/** Legacy export kept for older imports. */
export const DEFAULT_MODELS = {
  gemini: DEFAULT_TASK_MODELS.gemini.text,
  groqText: DEFAULT_TASK_MODELS.groq.text,
  groqVision: DEFAULT_TASK_MODELS.groq.vision,
} as const;
export const MODEL_PRESETS = {
  gemini: TASK_MODEL_PRESETS.gemini.text,
  groq: TASK_MODEL_PRESETS.groq.text,
  groqVision: TASK_MODEL_PRESETS.groq.vision,
};

export const DEFAULT_TASKS: Record<AITask, TaskRoute> = {
  text: { provider: 'gemini', model: '' },
  vision: { provider: 'gemini', model: '' },
  voice: { provider: 'gemini', model: '' },
};

/** Model id to use for a task on a provider: the route's model if it names that provider, else the default. */
export const modelFor = (cfg: AIConfig, task: AITask, provider: AIProvider): string => {
  const route = cfg.tasks[task];
  const custom = route.provider === provider ? liveModelId(route.model) : '';
  return custom || DEFAULT_TASK_MODELS[provider][task];
};

/** Legacy helper (text/vision only). */
export const resolveModels = (cfg: AIConfig) => ({
  gemini: modelFor(cfg, 'text', 'gemini'),
  groqText: modelFor(cfg, 'text', 'groq'),
  groqVision: modelFor(cfg, 'vision', 'groq'),
});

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
  // Older configs stored models per provider: carry them into the task routes.
  const legacyText = stored?.[preferred]?.model?.trim() || '';
  const legacyVision = preferred === 'groq' ? stored?.groq?.visionModel?.trim() || '' : legacyText;
  // Retired ids become blank so the current default is used (and the Settings field shows it).
  const live = (m: unknown) => {
    const id = String(m ?? '').trim();
    return id in RETIRED_MODELS ? '' : id;
  };
  const tasks: Record<AITask, TaskRoute> = {
    text: { provider: asProvider(st.text?.provider, preferred), model: live(st.text?.model ?? legacyText) },
    vision: { provider: asProvider(st.vision?.provider, preferred), model: live(st.vision?.model ?? legacyVision) },
    voice: { provider: asProvider(st.voice?.provider, DEFAULT_TASKS.voice.provider), model: live(st.voice?.model) },
  };
  return {
    preferred: tasks.text.provider,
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

/** Legacy: text order. */
export const providerOrder = (cfg: AIConfig): AIProvider[] => providerOrderFor(cfg, 'text');

/** Short human summary for the Profile row, e.g. "Text Gemini · Image Gemini · Voice Groq". */
export const describeAIConfig = (cfg: AIConfig): string => {
  const anyReady = isProviderReady(cfg, 'gemini') || isProviderReady(cfg, 'groq');
  if (!anyReady) return 'No provider active';
  return (['text', 'vision', 'voice'] as AITask[])
    .map(t => `${TASK_META[t].label} ${PROVIDER_META[providerOrderFor(cfg, t)[0] ?? cfg.tasks[t].provider].short}`)
    .join(' · ');
};
