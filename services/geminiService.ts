/**
 * AI nutrition service.
 *
 * Provider-agnostic: every feature builds a prompt and hands it to `runAI`,
 * which tries the user's preferred provider first (Gemini or Groq, as set in
 * Profile → Settings) and falls back to the other one if it is enabled.
 * Keys live in services/aiConfig.ts, never in this file.
 *
 * The exported names keep their historical "WithGemini" suffixes so existing
 * screens don't need to change; each now routes through whichever provider is
 * active.
 */
import {
  AIConfig,
  AIProvider,
  AITask,
  DEFAULT_TASKS,
  loadAIConfig,
  modelFor,
  PROVIDER_META,
  providerOrderFor,
} from './aiConfig';

interface AnalyzeParams {
  foodName: string;
  quantity: number;
  unit: string;
  imageBase64?: string;
}

interface RunOptions {
  /** Which feature's route to use; defaults to `food`, or `vision` when images are attached. */
  task?: AITask;
  /** Single image (kept for older callers). */
  imageBase64?: string | null;
  /** Several images, e.g. multiple photos of one meal. */
  images?: (string | null | undefined)[];
  maxTokens?: number;
  temperature?: number;
  /** Ask the provider for JSON output (default). Plain text when false. */
  json?: boolean;
}

/** Up to this many photos are sent per request; more adds tokens without adding accuracy. */
export const MAX_IMAGES_PER_REQUEST = 4;

const collectImages = (opts: RunOptions): string[] =>
  [opts.imageBase64, ...(opts.images || [])]
    .map(stripDataUrl)
    .filter((b): b is string => !!b)
    .slice(0, MAX_IMAGES_PER_REQUEST);

// ── JSON cleanup (handles markdown fences and truncated output) ──────────────
const cleanJson = (text: string): string => {
  if (!text) return "{}";

  // 1. Remove markdown code blocks
  let cleaned = text.replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();

  // 2. Identify the outermost JSON structure
  const firstBrace = cleaned.indexOf('{');
  const firstBracket = cleaned.indexOf('[');
  if (firstBrace === -1 && firstBracket === -1) return "{}";

  const start = (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) ? firstBrace : firstBracket;
  cleaned = cleaned.substring(start);

  // 3. Robust bracket matching and truncation recovery
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let lastStableIndex = 0; // Point where we can safely terminate

  for (let i = 0; i < cleaned.length; i++) {
    const char = cleaned[i];

    if (escaped) { escaped = false; continue; }
    if (char === '\\') { escaped = true; continue; }
    if (char === '"') { inString = !inString; continue; }
    if (inString) continue;

    if (char === '{' || char === '[') {
      stack.push(char === '{' ? '}' : ']');
      lastStableIndex = i;
    } else if (char === '}' || char === ']') {
      if (stack.length > 0 && stack[stack.length - 1] === char) {
        stack.pop();
        lastStableIndex = i;
      }
    } else if (char === ',') {
      lastStableIndex = i;
    }
  }

  // Handle truncation
  if (stack.length > 0 || inString) {
    cleaned = cleaned.substring(0, lastStableIndex + 1);
    cleaned = cleaned.trim().replace(/[:,\s]+$/, '');
    for (const needed of [...stack].reverse()) cleaned += needed;
  }

  // Final cleanup for trailing commas before closing marks
  cleaned = cleaned.replace(/,\s*([}\]])/g, '$1');
  return cleaned;
};

const stripDataUrl = (b64?: string | null) =>
  b64 && b64.includes(',') ? b64.split(',')[1] : (b64 || undefined);

// ── Provider calls: each returns the model's raw text or throws ──────────────
const callGemini = async (key: string, model: string, prompt: string, opts: RunOptions): Promise<string> => {
  const images = collectImages(opts);
  const parts = [
    ...images.map(data => ({ inlineData: { mimeType: 'image/jpeg', data } })),
    { text: prompt },
  ];

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        temperature: opts.temperature ?? 0.1,
        maxOutputTokens: opts.maxTokens ?? 2048,
        ...(opts.json === false ? {} : { response_mime_type: 'application/json' }),
      },
    }),
  });

  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || `Gemini request failed (${response.status})`);

  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    if (data.candidates?.[0]?.finishReason === 'SAFETY') {
      throw new Error('Content blocked by safety filters. Please try a different food item.');
    }
    throw new Error('The AI returned an empty response.');
  }
  return text;
};

const callGroq = async (key: string, model: string, prompt: string, opts: RunOptions): Promise<string> => {
  const images = collectImages(opts);
  const content = images.length
    ? [
      { type: 'text', text: prompt },
      ...images.map(b64 => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } })),
    ]
    : prompt;

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content }],
      temperature: opts.temperature ?? 0.2,
      max_tokens: opts.maxTokens ?? 2048,
      ...(opts.json === false ? {} : { response_format: { type: 'json_object' } }),
      // GPT-OSS reasons before answering; keep that short so it fits the budget.
      ...(/gpt-oss/.test(model) ? { reasoning_effort: 'low' } : {}),
    }),
  });

  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || `Groq request failed (${response.status})`);

  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('The AI returned an empty response.');
  return text;
};

const callProvider = (p: AIProvider, cfg: AIConfig, task: AITask, prompt: string, opts: RunOptions) => {
  const model = modelFor(cfg, task, p);
  return p === 'gemini'
    ? callGemini(cfg.gemini.key.trim(), model, prompt, opts)
    : callGroq(cfg.groq.key.trim(), model, prompt, opts);
};

export class NoProviderError extends Error {
  constructor() {
    super('No AI provider is set up. Add an API key under Profile → Settings.');
    this.name = 'NoProviderError';
  }
}

/**
 * Run a prompt against the providers routed for the feature (`opts.task`;
 * images always go through "vision"); the other enabled provider is the
 * fallback. Returns raw text.
 */
export const runAI = async (prompt: string, opts: RunOptions = {}): Promise<string> => {
  const cfg = await loadAIConfig();
  const task: AITask = collectImages(opts).length ? 'vision' : (opts.task ?? 'food');
  const order = providerOrderFor(cfg, task);
  if (order.length === 0) throw new NoProviderError();

  let lastError: any;
  for (const p of order) {
    try {
      return await callProvider(p, cfg, task, prompt, opts);
    } catch (e: any) {
      lastError = e;
      console.warn(`[AI] ${PROVIDER_META[p].label} (${task}) failed${order.length > 1 ? ', trying next provider' : ''}:`, e?.message || e);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('AI request failed.');
};

/** Same as runAI but parses the (cleaned) JSON response. */
const runAIJson = async <T = any>(prompt: string, opts: RunOptions = {}): Promise<T> => {
  const text = await runAI(prompt, opts);
  try {
    return JSON.parse(cleanJson(text)) as T;
  } catch (parseError) {
    console.error('[AI] JSON parse error:', parseError, 'Raw text:', text);
    throw new Error('Failed to process the AI response. Please try again.');
  }
};

/** Used by the Settings page "Test" button: a tiny round-trip with a specific key. */
export const testProviderKey = async (
  p: AIProvider,
  key: string,
  model?: string,
): Promise<{ ok: boolean; message: string }> => {
  if (!key.trim()) return { ok: false, message: 'Enter a key first.' };
  const cfg: AIConfig = {
    preferred: p,
    gemini: { key: p === 'gemini' ? key : '', enabled: p === 'gemini' },
    groq: { key: p === 'groq' ? key : '', enabled: p === 'groq' },
    tasks: { ...DEFAULT_TASKS, food: { provider: p, model: model || '' } },
  };
  const used = modelFor(cfg, 'food', p);
  try {
    // Plain text, with room to spare: reasoning models (Groq's GPT-OSS) spend
    // tokens thinking first, and JSON mode rejects a reply that gets cut off.
    const text = await callProvider(p, cfg, 'food', 'Reply with the single word OK and nothing else.', { maxTokens: 512, temperature: 0, json: false });
    return /\bok\b/i.test(text)
      ? { ok: true, message: `${PROVIDER_META[p].label} responded using ${used}.` }
      : { ok: true, message: `${PROVIDER_META[p].label} reachable with ${used} (unexpected reply).` };
  } catch (e: any) {
    return { ok: false, message: e?.message || 'Request failed.' };
  }
};

// ── Voice → text ─────────────────────────────────────────────────────────────
export interface AudioInput {
  /** Local file (native) or blob: URL (web). */
  uri: string;
  /** Raw base64 (no data: prefix). */
  base64: string;
  mimeType: string;        // e.g. audio/m4a, audio/webm
  fileName: string;        // e.g. voice.m4a
}

const NOTHING_HEARD = 'Nothing was heard. Try again a little closer to the mic.';

const transcribeGroq = async (key: string, model: string, audio: AudioInput): Promise<string> => {
  const form = new FormData();
  if (typeof window !== 'undefined' && audio.uri.startsWith('blob:')) {
    const blob = await (await fetch(audio.uri)).blob();
    form.append('file', blob, audio.fileName);
  } else {
    form.append('file', { uri: audio.uri, name: audio.fileName, type: audio.mimeType } as any);
  }
  form.append('model', model);
  // No `prompt` and no `language`: Whisper echoes a prompt back when it is unsure
  // (that is where "Indian dishes…" came from), and leaving the language unset
  // lets it detect whatever is being spoken.
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || `Groq transcription failed (${response.status})`);
  // Drop segments Whisper itself marks as silence/noise, which it otherwise fills with invented words.
  const segments: any[] = Array.isArray(data?.segments) ? data.segments : [];
  const text = (segments.length
    ? segments.filter(sg => !(sg?.no_speech_prob > 0.6)).map(sg => String(sg?.text || '')).join('')
    : String(data?.text || '')
  ).trim();
  if (!text) throw new Error(NOTHING_HEARD);
  return text;
};

const TRANSCRIBE_PROMPT = [
  'Transcribe this audio word for word.',
  'The speaker may use any language, or mix several. Write each word in the language it was spoken in, using that language\'s own script (for example Tamil in Tamil script). Do not translate, summarise, correct or add anything.',
  'If there is no intelligible speech, return an empty string.',
  'Respond ONLY with JSON: {"text": "..."}',
].join(' ');

const transcribeGemini = async (key: string, model: string, audio: AudioInput): Promise<string> => {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
  // Gemini does not list audio/m4a or audio/x-m4a; an .m4a file is an MP4 container.
  const mimeType = /m4a/i.test(audio.mimeType) ? 'audio/mp4' : audio.mimeType;
  const generationConfig: Record<string, any> = { temperature: 0, maxOutputTokens: 2048, response_mime_type: 'application/json' };
  // 2.5 Flash thinks by default and the thinking counts against the output budget, which can leave the reply empty.
  if (/2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ inlineData: { mimeType, data: audio.base64 } }, { text: TRANSCRIBE_PROMPT }] }],
      generationConfig,
    }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || `Gemini transcription failed (${response.status})`);
  const raw = (data.candidates?.[0]?.content?.parts || []).map((pt: any) => pt?.text || '').join('');
  let text = '';
  try { text = String(JSON.parse(cleanJson(raw))?.text || '').trim(); } catch { text = raw.trim(); }
  if (!text) throw new Error(NOTHING_HEARD);
  return text;
};

/** Speech → text using the provider/model routed for "voice", falling back to the other provider. */
export const transcribeAudio = async (audio: AudioInput): Promise<string> => {
  const cfg = await loadAIConfig();
  const order = providerOrderFor(cfg, 'voice');
  if (order.length === 0) throw new NoProviderError();
  let lastError: any;
  for (const p of order) {
    try {
      const model = modelFor(cfg, 'voice', p);
      return p === 'groq'
        ? await transcribeGroq(cfg.groq.key.trim(), model, audio)
        : await transcribeGemini(cfg.gemini.key.trim(), model, audio);
    } catch (e: any) {
      lastError = e;
      console.warn(`[AI] ${PROVIDER_META[p].label} (voice) failed${order.length > 1 ? ', trying next provider' : ''}:`, e?.message || e);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Transcription failed.');
};

// ── Prompts shared by both providers ─────────────────────────────────────────
const MICROS_SCHEMA = `"micros": {
            "vitaminA": number (mcg), "vitaminD": number (mcg), "vitaminE": number (mg), "vitaminK": number (mcg), "vitaminC": number (mg),
            "vitaminB1": number (mg), "vitaminB2": number (mg), "vitaminB3": number (mg), "vitaminB5": number (mg), "vitaminB6": number (mg),
            "vitaminB7": number (mcg), "vitaminB9": number (mcg), "vitaminB12": number (mcg), "calcium": number (mg), "phosphorus": number (mg),
            "magnesium": number (mg), "sodium": number (mg), "potassium": number (mg), "iron": number (mg), "zinc": number (mg), "selenium": number (mcg),
            "copper": number (mg), "manganese": number (mg), "iodine": number (mcg), "chromium": number (mcg), "omega3": number (mg), "omega6": number (mg),
            "betaCarotene": number (mcg), "lutein": number (mcg), "lycopene": number (mcg), "zeaxanthin": number (mcg), "alphaLipoicAcid": number (mg), "coq10": number (mg)
          }`;

const bulkPrompt = (description: string, imageCount: number) => `Identify all food items and their nutritional content.
    ${description ? `Description of the meal: ${description}` : ''}
    ${imageCount === 1 ? 'Analyze the provided image to identify foods and their quantities.' : ''}
    ${imageCount > 1 ? `Analyze the ${imageCount} provided images together: they show the SAME meal from different angles or courses. Do not double-count a dish that appears in more than one image.` : ''}

    GROUPING INSTRUCTION: Do NOT split a single dish or drink into its basic ingredients unless they are physically separate. For example, "Coffee with milk and sugar" should be ONE single item in the "foods" array with the total combined nutrition for the whole cup. Similarly, "Roti with Dal" should be analyzed based on how they are described (if one combined portion is implied, group them).

    IMPORTANT CRITICAL INSTRUCTION: For each identified food item, you MUST calculate and proportionally scale ALL nutritional values (calories, protein, carbs, fats, fibre, and micros) SPECIFICALLY for the exact identified quantity.

    Respond ONLY with a valid JSON object. Ensure calories, protein, carbs, fats, and fibre are ROUNDED INTEGERS:
    {
      "foods": [
        {
          "name": "food name",
          "quantity": number,
          "unit": "unit (piece, bowl, cup, glass, plate, slice, g, ml ...)",
          "grams": number (integer: total weight of this exact quantity in grams, or volume in ml for liquids. ALWAYS include, estimate when needed),
          "measure": "g" or "ml" ("ml" for drinks and liquid foods such as lassi, juice, milk, tea, soup; "g" otherwise),
          "calories": number (integer),
          "protein": number (integer),
          "carbs": number (integer),
          "fats": number (integer),
          "fibre": number (integer),
          ${MICROS_SCHEMA}
        }
      ],
      "suggestions": ["suggestion 1", "suggestion 2"],
      "healthScore": number
    }`;

// ── Features ─────────────────────────────────────────────────────────────────

/** Single food, exact portion. */
export const analyzeFood = async ({ foodName, quantity, unit, imageBase64 }: AnalyzeParams) => {
  const prompt = `Act as a nutrition expert. Analyze the following and provide accurate scaled nutrition data.
                        Food: ${foodName}
                        Exact Quantity: ${quantity} ${unit}

                        SCALE ALL VALUES for exactly ${quantity} ${unit}. Do not use standard 100g portions.

                        Return JSON object with calories, protein, carbs, fats, and fibre as ROUNDED INTEGERS:
                        {
                          "name": "food name",
                          "grams": number (integer: total weight in grams of ${quantity} ${unit}, or volume in ml for liquids),
                          "measure": "g" or "ml" ("ml" for drinks and liquid foods),
                          "calories": number (integer),
                          "protein": number (integer),
                          "carbs": number (integer),
                          "fats": number (integer),
                          "fibre": number (integer),
                          ${MICROS_SCHEMA},
                          "suggestions": ["specific tip 1", "specific tip 2", "specific tip 3"],
                          "healthScore": 0-100,
                          "notes": "short summary"
                        }`;
  try {
    return await runAIJson(prompt, { task: 'food', imageBase64, maxTokens: 2048, temperature: 0.1 });
  } catch (error: any) {
    console.error('[AI] analyzeFood error:', error);
    throw new Error(error?.message || 'Failed to analyze food.');
  }
};

/** Food name suggestions for the search box. Never throws: falls back to a plain match. */
export const searchFood = async (query: string) => {
  const prompt = `Suggest up to 10 food items matching "${query}" for an Indian user's food diary.

  PRIORITY ORDER:
  1. Indian foods and dishes first (South Indian, North Indian, regional home-cooked items, Indian snacks, sweets and drinks) — e.g. for "bread" prefer Roti, Chapati, Naan, Paratha, Pav, Kulcha before Western breads.
  2. Then, only if the query clearly refers to a non-Indian food or Indian matches run out, add common global items.
  Use the names people actually use in India (e.g. "Curd" not "Yogurt", "Brinjal" not "Eggplant", "Dal" not "Lentil soup"), with the English name in brackets only if helpful.

  Respond ONLY with a valid JSON object containing an "items" array, Indian items first:
  { "items": [{"name": "food name", "category": "category", "commonUnit": "gram/piece/cup/ml/katori/bowl/plate"}, ...] }`;
  try {
    const parsed = await runAIJson<any>(prompt, { task: 'search', maxTokens: 1024, temperature: 0.3 });
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.items)) return parsed.items;
    return getFallbackSearch(query);
  } catch (error) {
    console.error('[AI] searchFood error:', error);
    return getFallbackSearch(query);
  }
};

/** Whole meal from a description and/or one or more photos. */
export const analyzeBulkFood = async (description: string, images?: string | null | (string | null | undefined)[]) => {
  const list = (Array.isArray(images) ? images : [images]).filter((b): b is string => !!b).slice(0, MAX_IMAGES_PER_REQUEST);
  try {
    return await runAIJson(bulkPrompt(description, list.length), { task: 'food', images: list, maxTokens: 8192, temperature: 0.1 });
  } catch (error: any) {
    console.error('[AI] analyzeBulkFood error:', error);
    throw error instanceof Error ? error : new Error('Bulk analysis failed.');
  }
};

export interface HealthSuggestionInput {
  periodDays: number;
  overallScore: number;
  /** Every body area with its score and the nutrients pulling it down (% of daily goal reached). */
  areas: { name: string; score: number; low: { nutrient: string; pct: number }[] }[];
  averageMacros: { calories: number; protein: number; carbs: number; fats: number; fibre: number };
  /** What was actually logged in the period, most-eaten first. */
  eaten: { name: string; times: number; calories: number }[];
}

export interface HealthSuggestions {
  advice: string;
  /** Foods to add, grouped by body area (lowest-scoring areas first). */
  focus: { area: string; foods: { name: string; why: string }[] }[];
  /** Foods to cut back on, taken only from what was eaten. */
  avoid: { food: string; why: string }[];
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Coerce whatever the model returned (or an older cached shape) into HealthSuggestions. */
const normalizeHealthSuggestions = (raw: any): HealthSuggestions => {
  const focus = Array.isArray(raw?.focus)
    ? raw.focus
      .map((f: any) => ({
        area: str(f?.area),
        foods: (Array.isArray(f?.foods) ? f.foods : [])
          .map((x: any) => (typeof x === 'string' ? { name: x.trim(), why: '' } : { name: str(x?.name), why: str(x?.why) }))
          .filter((x: any) => x.name),
      }))
      .filter((f: any) => f.area && f.foods.length)
    : [];
  // Older cache entries had flat addFoods strings.
  if (!focus.length && Array.isArray(raw?.addFoods) && raw.addFoods.length) {
    focus.push({ area: 'Overall', foods: raw.addFoods.map((x: any) => ({ name: str(x), why: '' })).filter((x: any) => x.name) });
  }
  const avoidSrc = Array.isArray(raw?.avoid) ? raw.avoid : Array.isArray(raw?.avoidFoods) ? raw.avoidFoods : [];
  const avoid = avoidSrc
    .map((x: any) => (typeof x === 'string' ? { food: x.trim(), why: '' } : { food: str(x?.food ?? x?.name), why: str(x?.why) }))
    .filter((x: any) => x.food);
  return { advice: str(raw?.advice), focus, avoid };
};

export { normalizeHealthSuggestions };

/**
 * Food advice for the Insights health score: what to add for each body area
 * that scores low, and what to cut back on among the foods actually eaten.
 */
export const getHealthScoreSuggestions = async (data: HealthSuggestionInput): Promise<HealthSuggestions | null> => {
  const areas = [...data.areas].sort((a, b) => a.score - b.score);
  const prompt = `You are a nutritionist reviewing an Indian user's food diary for the last ${data.periodDays} days.

Body-area scores (0-100) with the nutrients each area is short of, as % of the daily goal reached, lowest area first:
${JSON.stringify(areas)}

Daily averages eaten: ${JSON.stringify(data.averageMacros)}
Overall score: ${data.overallScore}/100

Foods the user actually ate in this period (times logged, total calories):
${JSON.stringify(data.eaten)}

Tasks:
1. "focus": for EVERY body area listed, in the same lowest-first order, name 2-3 specific foods that supply that area's lowest nutrients. Prefer South Indian and other Indian home foods (e.g. ragi, drumstick leaves, curd, sesame, groundnut, fish curry, eggs, amla, rajma). For each food give a 5-10 word "why" naming the nutrient(s) it adds. Do not repeat the same food for more than two areas.
2. "avoid": from the "eaten" list ONLY, pick the items worth cutting back on because they add calories, sugar, refined carbs, salt or fried fat without helping the low areas. Use the food names exactly as logged. Give a short "why" for each. If nothing in the list is a problem, return an empty array. Never name a food the user did not eat.
3. "advice": two sentences on the two lowest areas and the single most useful change.

Respond ONLY with valid JSON:
{
  "advice": "…",
  "focus": [{ "area": "Area name exactly as given", "foods": [{ "name": "Food", "why": "nutrient it adds" }] }],
  "avoid": [{ "food": "name as logged", "why": "reason" }]
}`;
  try {
    const raw = await runAIJson(prompt, { task: 'health', maxTokens: 4096, temperature: 0.2 });
    return normalizeHealthSuggestions(raw);
  } catch (error: any) {
    console.error('[AI] getHealthScoreSuggestions error:', error);
    return null;
  }
};

const getFallbackSearch = (query: string) => [
  { name: query, category: 'Food', commonUnit: 'gram' },
  { name: `${query} (cooked)`, category: 'Food', commonUnit: 'gram' },
];

// ── Backward-compatible names used by existing screens ───────────────────────
export const analyzeFoodWithGemini = analyzeFood;
export const searchFoodWithGemini = searchFood;
export const analyzeBulkFoodWithGemini = analyzeBulkFood;
export const analyzeBulkFoodWithGrok = analyzeBulkFood;
