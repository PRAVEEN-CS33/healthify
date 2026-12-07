import { getThemeMode, themedColors, themedStyles } from '@/constants/theme';
import { useTheme } from '@/context/ThemeContext';
import BottomSheet from '@/components/bottom-sheet';
import { useApp } from '@/context/AppContext';
import { analyzeBulkFoodWithGemini, MAX_IMAGES_PER_REQUEST, searchFoodWithGemini, transcribeAudio } from '@/services/geminiService';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';

const COLORS = themedColors({ green: '#2D9B6F' });

const INPUT_MIN_H = 40;
const INPUT_MAX_H = 140;
const MAX_SUGGESTIONS = 8;
const SUGGESTIONS_STEP = 20;   // "Show 20 more" step for previously added foods
const SUGGEST_MAX_H = 320;     // list scrolls inside this once expanded

const MAX_COMBOS = 4;          // meal combos shown at once

/** Best-effort emoji for a food name (Indian-first keywords, global fallbacks). */
const FOOD_EMOJI: [RegExp, string][] = [
  [/dosa|uttapam|pancake|crepe/, '🥞'], [/idli|idly/, '🍘'], [/biryani|pulao|fried rice|rice|poha|pongal|upma|khichdi/, '🍚'],
  [/roti|chapati|chapathi|naan|paratha|phulka|kulcha|tortilla/, '🫓'], [/dal|dhal|sambar|sambhar|rasam|curry|gravy|kurma|korma|masala|stew/, '🍲'],
  [/egg|omelet/, '🥚'], [/chicken/, '🍗'], [/mutton|lamb|beef|pork|meat|kebab/, '🥩'], [/fish|prawn|shrimp|crab|seafood/, '🐟'],
  [/milk|lassi|milkshake|shake/, '🥛'], [/curd|yogurt|yoghurt|oats|porridge|cereal|muesli|dahi/, '🥣'],
  [/tea|chai|coffee|latte|cappuccino|espresso/, '☕'], [/juice|smoothie|squash/, '🧃'], [/water|soda|lemonade|nimbu/, '💧'],
  [/banana/, '🍌'], [/apple/, '🍎'], [/mango/, '🥭'], [/orange|mosambi|citrus/, '🍊'], [/grape/, '🍇'], [/watermelon|melon/, '🍉'],
  [/papaya|guava|pomegranate|berry|strawberr|fruit/, '🍓'], [/salad|vegetable|veg|sabzi|sabji|poriyal|spinach|palak|greens|cucumber|carrot/, '🥗'],
  [/paneer|cheese|tofu/, '🧀'], [/bread|toast|sandwich|bun/, '🥪'], [/burger/, '🍔'], [/pizza/, '🍕'], [/pasta|noodle|maggi|spaghetti|macaroni|chow/, '🍝'],
  [/samosa|vada|vadai|pakora|pakoda|bajji|bonda|momo|dumpling|spring roll/, '🥟'], [/honey/, '🍯'],
  [/sweet|laddu|ladoo|halwa|gulab|jamun|payasam|kheer|barfi|mysore pak|jalebi|rasgulla/, '🍮'], [/chocolate|brownie/, '🍫'],
  [/cake|pastry|muffin|donut|doughnut/, '🍰'], [/biscuit|cookie|rusk|cracker/, '🍪'], [/nut|almond|peanut|cashew|pista|walnut|badam/, '🥜'],
  [/soup|broth/, '🍜'], [/ice cream|icecream|kulfi|dessert|pudding/, '🍨'], [/potato|fries|chips|aloo|wafer/, '🍟'], [/corn/, '🌽'],
  [/coconut|tender/, '🥥'], [/chana|chole|rajma|beans|lentil|sprout|peas|legume/, '🫘'], [/protein|whey|supplement/, '🥤'],
];
const foodEmoji = (name: string) => {
  const n = (name || '').toLowerCase();
  for (const [re, e] of FOOD_EMOJI) if (re.test(n)) return e;
  return '🍽️';
};
const MEAL_EMOJI: Record<string, string> = {
  Breakfast: '🌅', 'Morning Snack': '🍎', Lunch: '🍱', 'Evening Snack': '☕', Dinner: '🌙',
};
const mealEmoji = (m: string) => MEAL_EMOJI[m] || '🍽️';

const toTitleCase = (str: string) =>
  (str || '').toLowerCase().split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/**
 * A suggestion row that grows in as it scrolls into the list and shrinks as it
 * leaves (ChatGPT-style). Driven by the list's scroll offset on the UI thread.
 */
const EDGE_FADE_PX = 44;
function SuggestRow({ scrollY, viewH, scrollable, children }: {
  scrollY: Animated.Value; viewH: number; scrollable: boolean; children: React.ReactNode;
}) {
  const [box, setBox] = useState<{ y: number; h: number } | null>(null);
  let scale: Animated.AnimatedInterpolation<number> | number = 1;
  let opacity: Animated.AnimatedInterpolation<number> | number = 1;
  if (scrollable && box && viewH > 0) {
    const enterAt = box.y + box.h - viewH;   // scrollY where the row's bottom meets the viewport bottom
    const leaveAt = box.y;                   // scrollY where the row's top meets the viewport top
    const inputRange = [enterAt - EDGE_FADE_PX, enterAt + EDGE_FADE_PX, leaveAt - EDGE_FADE_PX, leaveAt + EDGE_FADE_PX];
    if (inputRange[1] <= inputRange[2]) {
      scale = scrollY.interpolate({ inputRange, outputRange: [0.82, 1, 1, 0.82], extrapolate: 'clamp' });
      opacity = scrollY.interpolate({ inputRange, outputRange: [0.25, 1, 1, 0.25], extrapolate: 'clamp' });
    }
  }
  return (
    <Animated.View
      onLayout={e => { const { y, height } = e.nativeEvent.layout; setBox(b => (b && b.y === y && b.h === height ? b : { y, h: height })); }}
      style={{ transform: [{ scale }], opacity, transformOrigin: 'left center' } as any}
    >
      {children}
    </Animated.View>
  );
}

/** Soft fade at the top/bottom edge of a scrolling list (bg → transparent). */
const EdgeFade = ({ edge, height = 26, color = COLORS.bg }: { edge: 'top' | 'bottom'; height?: number; color?: string }) => (
  <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, [edge]: 0, height }}>
    <Svg width="100%" height={height}>
      <Defs>
        <LinearGradient id={`fade-${edge}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={color} stopOpacity={edge === 'top' ? 1 : 0} />
          <Stop offset="1" stopColor={color} stopOpacity={edge === 'top' ? 0 : 1} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height={height} fill={`url(#fade-${edge})`} />
    </Svg>
  </View>
);

const fmtClock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const MICRO_NUTRIENTS = [
  { id: 'vitaminA', label: 'Vitamin A', unit: 'mcg' }, { id: 'vitaminD', label: 'Vitamin D', unit: 'mcg' },
  { id: 'vitaminE', label: 'Vitamin E', unit: 'mg' }, { id: 'vitaminK', label: 'Vitamin K', unit: 'mcg' },
  { id: 'vitaminC', label: 'Vitamin C', unit: 'mg' }, { id: 'vitaminB1', label: 'Vitamin B1', unit: 'mg' },
  { id: 'vitaminB2', label: 'Vitamin B2', unit: 'mg' }, { id: 'vitaminB3', label: 'Vitamin B3', unit: 'mg' },
  { id: 'vitaminB5', label: 'Vitamin B5', unit: 'mg' }, { id: 'vitaminB6', label: 'Vitamin B6', unit: 'mg' },
  { id: 'vitaminB7', label: 'Vitamin B7', unit: 'mcg' }, { id: 'vitaminB9', label: 'Vitamin B9', unit: 'mcg' },
  { id: 'vitaminB12', label: 'Vitamin B12', unit: 'mcg' }, { id: 'calcium', label: 'Calcium', unit: 'mg' },
  { id: 'phosphorus', label: 'Phosphorus', unit: 'mg' }, { id: 'magnesium', label: 'Magnesium', unit: 'mg' },
  { id: 'sodium', label: 'Sodium', unit: 'mg' }, { id: 'potassium', label: 'Potassium', unit: 'mg' },
  { id: 'iron', label: 'Iron', unit: 'mg' }, { id: 'zinc', label: 'Zinc', unit: 'mg' },
  { id: 'selenium', label: 'Selenium', unit: 'mcg' }, { id: 'copper', label: 'Copper', unit: 'mg' },
  { id: 'manganese', label: 'Manganese', unit: 'mg' }, { id: 'iodine', label: 'Iodine', unit: 'mcg' },
  { id: 'omega3', label: 'Omega-3', unit: 'mg' }, { id: 'omega6', label: 'Omega-6', unit: 'mg' },
  { id: 'betaCarotene', label: 'Beta-Carotene', unit: 'mcg' }, { id: 'lutein', label: 'Lutein', unit: 'mcg' },
  { id: 'lycopene', label: 'Lycopene', unit: 'mcg' }, { id: 'zeaxanthin', label: 'Zeaxanthin', unit: 'mcg' },
  { id: 'alphaLipoicAcid', label: 'Alpha-Lipoic Acid', unit: 'mg' }, { id: 'coq10', label: 'CoQ10', unit: 'mg' },
];

type FoodResult = {
  name: string;
  quantity: number;
  unit: string;
  /** Portion weight in grams, or volume in ml for liquids. This is what the user edits. */
  grams: number;
  measure: 'g' | 'ml';
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fibre: number;
  micros?: Record<string, number>;
  suggestions?: string[];
  healthScore?: number;
  notes?: string;
  /** Values as analysed, so repeated edits rescale from the source instead of drifting. */
  base?: FoodResult;
};

const WEIGHT_UNIT = /^(g|gm|gms|gram|grams|ml|millilit(er|re)s?)$/i;
/** Rough per-unit weights, used only when the model didn't give grams. */
const UNIT_GRAMS: Record<string, number> = {
  piece: 50, pieces: 50, pc: 50, pcs: 50, slice: 30, slices: 30, small: 80, medium: 120, large: 180,
  cup: 200, cups: 200, bowl: 200, bowls: 200, katori: 150, glass: 250, glasses: 250, mug: 300,
  plate: 300, plates: 300, serving: 150, servings: 150, portion: 150, scoop: 60, handful: 30,
  tbsp: 15, tablespoon: 15, tsp: 5, teaspoon: 5, egg: 50, eggs: 50,
};
const estimateGrams = (quantity: number, unit: string): number => {
  const u = (unit || '').trim().toLowerCase();
  if (WEIGHT_UNIT.test(u)) return Math.round(quantity);
  const per = UNIT_GRAMS[u] ?? UNIT_GRAMS[u.replace(/s$/, '')] ?? 100;
  return Math.max(1, Math.round(quantity * per));
};
const isWeightUnit = (unit: string) => WEIGHT_UNIT.test((unit || '').trim());
const LIQUID_UNIT = /^(ml|millilit(er|re)s?|l|litres?|liters?|glass(es)?|mug|cups?|shot|bottle|can)$/i;
const LIQUID_NAME = /\b(lassi|juice|milk|tea|chai|coffee|latte|cappuccino|water|soup|rasam|shake|smoothie|buttermilk|chaas|beer|wine|whisky|vodka|cola|soda|drink|sharbat|kombucha|broth|coconut water|lemonade|squash|kefir|yogurt drink|horlicks|bournvita|boost)\b/i;
/** Which measure to edit in: the model's answer, else a unit/name heuristic. */
const measureOf = (it: any): 'g' | 'ml' => {
  if (it?.measure === 'ml' || it?.measure === 'g') return it.measure;
  const unit = String(it?.unit || '').trim();
  if (/^(ml|millilit(er|re)s?|l|litres?|liters?)$/i.test(unit)) return 'ml';
  if (WEIGHT_UNIT.test(unit)) return 'g';
  return LIQUID_UNIT.test(unit) || LIQUID_NAME.test(String(it?.name || '')) ? 'ml' : 'g';
};
const fmtQty = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(q < 1 ? 2 : 1).replace(/\.?0+$/, ''));

/** Multiply every nutrient (and the quantity + grams) by a factor. */
const scaleFood = (f: FoodResult, k: number): FoodResult => ({
  ...f,
  quantity: Math.round(f.quantity * k * 100) / 100,
  grams: Math.max(1, Math.round(f.grams * k)),
  calories: Math.round(f.calories * k),
  protein: Math.round(f.protein * k),
  carbs: Math.round(f.carbs * k),
  fats: Math.round(f.fats * k),
  fibre: Math.round(f.fibre * k),
  micros: f.micros
    ? Object.fromEntries(Object.entries(f.micros).map(([key, v]) => [key, +(((v as number) || 0) * k).toFixed(3)]))
    : undefined,
});

export default function FoodSearchScreen() {
  useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { meal, editItem } = useLocalSearchParams<{ meal: string; editItem?: string }>();
  const { addMultipleFoodsToMeal, updateFoodInMeal, removeFoodFromMeal, todayData, weekData, mealConfigs } = useApp();
  const mealOptions = useMemo(() => mealConfigs.filter(m => m.enabled).map(m => m.name), [mealConfigs]);
  // Where new turns go; starts from the meal tapped on Home, changeable from the header.
  const [targetMeal, setTargetMeal] = useState<string>(meal || '');
  // Which meal picker is open: 'header' (for new turns) or a turn index.
  const [mealPicker, setMealPicker] = useState<'header' | number | null>(null);

  const editing = useMemo(() => {
    if (!editItem) return null;
    try { return JSON.parse(editItem); } catch { return null; }
  }, [editItem]);

  // Composer
  const [text, setText] = useState('');
  const [images, setImages] = useState<{ uri: string; base64: string | null }[]>([]);
  const [showAttach, setShowAttach] = useState(false);
  const [inputHeight, setInputHeight] = useState(INPUT_MIN_H);
  const inputRef = useRef<TextInput>(null);

  // The conversation: every exchange this visit, each fully editable with its
  // own Add button. The last one is the "live" turn the composer feeds.
  type Turn = {
    sent: { text: string; images: string[] };
    meal: string; // where this turn's foods go; editable per turn until added
    results: FoodResult[];
    tips: string[];
    healthScore: number | null;
    expanded: Record<number, boolean>;
    added: boolean; // this turn's results already logged → button disabled
  };
  const [turns, setTurns] = useState<Turn[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const live = turns.length ? turns[turns.length - 1] : null;
  const sent = live?.sent ?? null;
  const patchTurn = (ti: number, fn: (t: Turn) => Partial<Turn>) =>
    setTurns(ts => ts.map((t, i) => (i === ti ? { ...t, ...fn(t) } : t)));
  const patchLive = (fn: (t: Turn) => Partial<Turn>) =>
    setTurns(ts => (ts.length ? ts.map((t, i) => (i === ts.length - 1 ? { ...t, ...fn(t) } : t)) : ts));
  const [suggestHidden, setSuggestHidden] = useState(false); // tapped outside the list
  // Suggestion list geometry: drives the edge scale effect and the intro's centring.
  const suggestScrollY = useRef(new Animated.Value(0)).current;
  const [suggestViewH, setSuggestViewH] = useState(0);
  const [suggestContentH, setSuggestContentH] = useState(0);
  const [suggestDockH, setSuggestDockH] = useState(0);
  const scrollRef = useRef<ScrollView>(null);

  // Editing an existing item: prefill the composer so a re-send re-analyzes it.
  useEffect(() => {
    if (editing) {
      // Open with just this food as an editable result card, so the portion can
      // be adjusted and saved without re-describing or re-analysing it.
      const item = toResult(editing);
      setTurns([{
        sent: { text: `${fmtQty(item.quantity)} ${item.unit} ${toTitleCase(item.name)}`, images: editing.image ? [editing.image] : [] },
        meal: meal || '',
        results: [item], tips: [], healthScore: typeof editing.healthScore === 'number' ? editing.healthScore : null, expanded: {}, added: false,
      }]);
    }
  }, [editing, meal]);

  // Recently added foods (deduped by name) for one-tap re-adding, plus
  // "meal combos": sets of 2+ foods you logged together in one meal, so a
  // routine breakfast can be staged again in a single tap.
  type Combo = { key: string; mealName: string; items: any[]; count: number; lastMs: number };
  const { recentFoods, mealCombos } = useMemo(() => {
    const foods = new Map<string, any>();
    const combos = new Map<string, Combo>();
    const days: { data: any; ms: number }[] = [
      { data: todayData, ms: Date.now() },
      ...Object.entries(weekData).map(([k, d]) => ({ data: d, ms: new Date(k).getTime() || 0 })),
    ].sort((a, b) => b.ms - a.ms); // newest first → first-seen wins for dedupe
    days.forEach(({ data, ms }) => {
      Object.entries(data?.meals || {}).forEach(([mealName, m]: [string, any]) => {
        const items: any[] = m?.items || [];
        items.forEach(it => {
          const k = it.name?.toLowerCase();
          if (k && !foods.has(k)) foods.set(k, it);
        });
        if (items.length >= 2) {
          const key = items.map(it => it.name?.toLowerCase()).filter(Boolean).sort().join('|');
          const prev = combos.get(key);
          if (prev) prev.count += 1;
          else combos.set(key, { key, mealName, items, count: 1, lastMs: ms });
        }
      });
    });
    const sortedCombos = Array.from(combos.values()).sort((a, b) =>
      (b.mealName === meal ? 1 : 0) - (a.mealName === meal ? 1 : 0) || b.count - a.count || b.lastMs - a.lastMs);
    return { recentFoods: Array.from(foods.values()), mealCombos: sortedCombos };
  }, [todayData, weekData, meal]);

  // Staged foods: tapped suggestions wait here (chips above the input) until you send.
  const [staged, setStaged] = useState<FoodResult[]>([]);
  const toResult = (it: any): FoodResult => {
    const quantity = Number(it.quantity) || 1;
    const unit = it.unit || 'serving';
    const f: FoodResult = {
      name: it.name || 'Food', quantity, unit,
      grams: Math.round(Number(it.grams)) || estimateGrams(quantity, unit),
      measure: measureOf(it),
      calories: Math.round(Number(it.calories) || 0), protein: Math.round(Number(it.protein) || 0),
      carbs: Math.round(Number(it.carbs) || 0), fats: Math.round(Number(it.fats) || 0), fibre: Math.round(Number(it.fibre) || 0),
      micros: it.micros, suggestions: it.suggestions, healthScore: it.healthScore, notes: it.notes,
    };
    return { ...f, base: f };
  };
  const stageItems = (items: any[]) => {
    setStaged(prev => {
      const have = new Set(prev.map(f => f.name.toLowerCase()));
      const fresh = items.filter(it => it?.name && !have.has(it.name.toLowerCase())).map(toResult);
      return [...prev, ...fresh];
    });
    if (text) { setText(''); setInputHeight(INPUT_MIN_H); }
  };
  const unstage = (i: number) => setStaged(prev => prev.filter((_, idx) => idx !== i));

  const hasSendableImage = images.some(i => !!i.base64);
  const canSend = (text.trim().length > 0 || hasSendableImage || staged.length > 0) && !analyzing;
  const slotsLeft = MAX_IMAGES_PER_REQUEST - images.length;

  // ── Suggestions (vertical list above the composer, only while typing) ──────
  // 1) Foods you've logged before that match, with their measurement (routine
  //    meals: tap the + to add the saved item again, no AI call needed).
  // 2) Only if none of yours match: AI food-name search, names only.
  const query = text.trim().toLowerCase();

  const [suggestLimit, setSuggestLimit] = useState(MAX_SUGGESTIONS);
  useEffect(() => { setSuggestLimit(MAX_SUGGESTIONS); }, [query]); // typing resets the expansion

  const recentFiltered = useMemo(
    // Empty box → show previously added foods by default; typing filters them.
    () => (query ? recentFoods.filter(it => it.name?.toLowerCase().includes(query)) : recentFoods),
    [query, recentFoods],
  );
  const recentMatches = useMemo(() => recentFiltered.slice(0, suggestLimit), [recentFiltered, suggestLimit]);
  const recentHidden = recentFiltered.length - recentMatches.length;
  const comboMatches = useMemo(() => {
    const list = query
      ? mealCombos.filter(c => c.mealName.toLowerCase().includes(query) || c.items.some(it => it.name?.toLowerCase().includes(query)))
      : mealCombos;
    return list.slice(0, MAX_COMBOS);
  }, [query, mealCombos]);

  const [aiNames, setAiNames] = useState<string[]>([]);
  const [aiSearching, setAiSearching] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeq = useRef(0);

  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    // AI only as a fallback: nothing of the user's own matched.
    if (query.length < 2 || analyzing || recentMatches.length > 0) {
      setAiNames([]); setAiSearching(false); return;
    }
    const seq = ++searchSeq.current;
    searchTimer.current = setTimeout(async () => {
      setAiSearching(true);
      try {
        const items = await searchFoodWithGemini(query);
        if (seq !== searchSeq.current) return; // stale
        const names = (items || [])
          .map((it: any) => toTitleCase(String(it.name || '').trim()))
          .filter((n: string) => n && n.toLowerCase() !== query);
        setAiNames(Array.from(new Set<string>(names)).slice(0, MAX_SUGGESTIONS));
      } catch {
        if (seq === searchSeq.current) setAiNames([]);
      } finally {
        if (seq === searchSeq.current) setAiSearching(false);
      }
    }, 450);
    return () => { if (searchTimer.current) clearTimeout(searchTimer.current); };
  }, [query, analyzing, recentMatches.length]);

  // Default (empty box) list only before the first send, so results aren't pushed up by it.
  const showSuggestions = !analyzing && !suggestHidden
    && (query.length > 0 || !sent)
    && (recentMatches.length > 0 || comboMatches.length > 0 || aiNames.length > 0 || aiSearching);

  // ── Input auto-grow (shrinks too) ──────────────────────────────────────────
  const resizeInput = (nextText: string) => {
    if (!nextText) { setInputHeight(INPUT_MIN_H); return; }
    if (Platform.OS === 'web') {
      // On web, scrollHeight never reports smaller than the current fixed height,
      // so reset to the minimum first, then read the natural content height.
      const el = inputRef.current as unknown as HTMLTextAreaElement | null;
      if (el && typeof el.scrollHeight === 'number') {
        el.style.height = `${INPUT_MIN_H}px`;
        const h = el.scrollHeight;
        const clamped = Math.min(INPUT_MAX_H, Math.max(INPUT_MIN_H, h));
        el.style.height = `${clamped}px`;
        setInputHeight(clamped);
      }
    }
    // Native: onContentSizeChange handles growth and shrink.
  };

  const onChangeText = (t: string) => {
    setText(t);
    setSuggestHidden(false);
    // Measure after React has rendered the new value.
    requestAnimationFrame(() => resizeInput(t));
  };

  // ── Attachments ────────────────────────────────────────────────────────────
  const addAssets = (assets: ImagePicker.ImagePickerAsset[]) => {
    setImages(prev => {
      const next = [...prev, ...assets.map(a => ({ uri: a.uri, base64: a.base64 || null }))];
      if (next.length > MAX_IMAGES_PER_REQUEST) {
        Toast.show({ type: 'info', text1: `Up to ${MAX_IMAGES_PER_REQUEST} photos per analysis` });
      }
      return next.slice(0, MAX_IMAGES_PER_REQUEST);
    });
  };

  const pickFromLibrary = async () => {
    setShowAttach(false);
    if (slotsLeft <= 0) { Toast.show({ type: 'info', text1: `Up to ${MAX_IMAGES_PER_REQUEST} photos per analysis` }); return; }
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') { Alert.alert('Permission needed', 'Please allow photo access.'); return; }
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: slotsLeft,
      quality: 0.7,
      base64: true,
    });
    if (!r.canceled) addAssets(r.assets);
  };

  const takePhoto = async () => {
    setShowAttach(false);
    if (slotsLeft <= 0) { Toast.show({ type: 'info', text1: `Up to ${MAX_IMAGES_PER_REQUEST} photos per analysis` }); return; }
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') { Alert.alert('Permission needed', 'Please allow camera access.'); return; }
    const r = await ImagePicker.launchCameraAsync({ quality: 0.7, base64: true });
    if (!r.canceled) addAssets(r.assets);
  };

  const removeImage = (idx: number) => setImages(prev => prev.filter((_, i) => i !== idx));
  const clearImages = () => setImages([]);

  // ── Voice input: record, transcribe with the routed voice provider, fill the box ──
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recState = useAudioRecorderState(recorder, 250);
  const [voice, setVoice] = useState<'idle' | 'recording' | 'transcribing'>('idle');

  const startVoice = async () => {
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) { Toast.show({ type: 'error', text1: 'Microphone access needed', text2: 'Allow the mic to talk your meal in.' }); return; }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setVoice('recording');
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Could not start recording', text2: e?.message });
      setVoice('idle');
    }
  };

  const stopVoice = async () => {
    if (voice !== 'recording') return;
    setVoice('transcribing');
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false }).catch(() => { });
      const uri = recorder.uri;
      if (!uri) throw new Error('No audio was captured.');
      const blob = await (await fetch(uri)).blob();
      if (blob.size < 1200) throw new Error('That was too short. Hold on a moment and describe your meal.');
      const base64 = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onloadend = () => resolve(String(r.result || '').split(',')[1] || '');
        r.onerror = () => reject(new Error('Could not read the recording.'));
        r.readAsDataURL(blob);
      });
      const mimeType = blob.type || (uri.endsWith('.m4a') ? 'audio/m4a' : uri.endsWith('.webm') ? 'audio/webm' : 'audio/mp4');
      const ext = mimeType.includes('webm') ? 'webm' : mimeType.includes('wav') ? 'wav' : mimeType.includes('mp4') || mimeType.includes('m4a') ? 'm4a' : 'ogg';
      const spoken = await transcribeAudio({ uri, base64, mimeType, fileName: `voice.${ext}` });
      const next = text.trim() ? `${text.trim()} ${spoken}` : spoken;
      onChangeText(next);
      inputRef.current?.focus();
      Toast.show({ type: 'success', text1: 'Heard you', text2: 'Check the text, then tap ↑ to analyse.', visibilityTime: 1800 });
    } catch (e: any) {
      Toast.show({ type: 'error', text1: e?.message || 'Transcription failed' });
    } finally {
      setVoice('idle');
    }
  };

  const toggleVoice = () => (voice === 'recording' ? stopVoice() : voice === 'idle' ? startVoice() : undefined);

  // ── Send → analyze ─────────────────────────────────────────────────────────
  const handleSend = async () => {
    if (!canSend) return;
    const payload = { text: text.trim(), images: images.map(i => i.uri) };
    const b64s = images.map(i => i.base64).filter((b): b is string => !!b);
    const stagedNow = staged;
    const needsAI = payload.text.length > 0 || b64s.length > 0;
    const shownText = payload.text || (stagedNow.length ? stagedNow.map(f => `${f.quantity} ${f.unit} ${toTitleCase(f.name)}`).join(', ') : '');
    // Append a new turn; earlier ones stay on screen, still editable.
    setTurns(ts => [...ts, { sent: { ...payload, text: shownText }, meal: targetMeal, results: stagedNow, tips: [], healthScore: null, expanded: {}, added: false }]);
    setStaged([]);
    setText('');
    setInputHeight(INPUT_MIN_H);
    clearImages();
    if (!needsAI) {
      // Only staged foods: they already carry their nutrition, no analysis needed.
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
      return;
    }
    setAnalyzing(true);
    try {
      const data = await analyzeBulkFoodWithGemini(payload.text, b64s);
      const foods: FoodResult[] = (data?.foods || []).map(toResult);
      if (foods.length === 0 && stagedNow.length === 0) {
        Toast.show({ type: 'info', text1: 'Nothing identified — try adding quantities.' });
      }
      patchLive(() => ({
        results: [...stagedNow, ...foods],
        tips: Array.isArray(data?.suggestions) ? data.suggestions : [],
        healthScore: typeof data?.healthScore === 'number' ? data.healthScore : null,
      }));
    } catch (e: any) {
      Toast.show({ type: 'error', text1: e?.message || 'Analysis failed' });
      // Drop the failed turn and put the text and staged foods back so the user can retry.
      setTurns(ts => ts.slice(0, -1));
      setText(payload.text);
      setStaged(stagedNow);
    } finally {
      setAnalyzing(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
    }
  };

  // Portions are edited in grams. Everything (quantity, macros, micros) is
  // rescaled from the analysed `base` so repeated edits never drift.
  // Draft text per gram field, keyed "turn:item" so typing "12" doesn't snap to 12 g mid-edit.
  const [gramText, setGramText] = useState<Record<string, string>>({});
  const gk = (ti: number, i: number) => `${ti}:${i}`;
  const setGrams = (ti: number, i: number, grams: number) => {
    const g = Math.max(1, Math.round(grams));
    patchTurn(ti, t => ({
      added: false,
      results: t.results.map((f, idx) => {
        if (idx !== i) return f;
        const base = f.base ?? f;
        return { ...scaleFood(base, g / base.grams), base };
      }),
    }));
  };
  const gramStep = (g: number) => (g < 50 ? 5 : g < 200 ? 10 : 25);
  const adjust = (ti: number, i: number, dir: 1 | -1) => {
    const f = turns[ti]?.results[i];
    if (!f) return;
    const next = f.grams + dir * gramStep(f.grams);
    if (next < 1) return;
    setGramText(t => ({ ...t, [gk(ti, i)]: String(next) }));
    setGrams(ti, i, next);
  };
  const onGramInput = (ti: number, i: number, raw: string) => {
    const clean = raw.replace(/[^\d]/g, '');
    setGramText(t => ({ ...t, [gk(ti, i)]: clean }));
    const n = Number(clean);
    if (n > 0) setGrams(ti, i, n);
  };
  const onGramBlur = (ti: number, i: number) => setGramText(t => { const c = { ...t }; delete c[gk(ti, i)]; return c; });

  const removeResult = (ti: number, i: number) =>
    patchTurn(ti, t => ({ added: false, results: t.results.filter((_, idx) => idx !== i) }));
  const toggleExpanded = (ti: number, i: number) =>
    patchTurn(ti, t => ({ expanded: { ...t.expanded, [i]: !t.expanded[i] } }));

  const totalsOf = (results: FoodResult[]) => results.reduce(
    (a, f) => ({ cal: a.cal + f.calories, p: a.p + f.protein, c: a.c + f.carbs, f: a.f + f.fats, fi: a.fi + f.fibre }),
    { cal: 0, p: 0, c: 0, f: 0, fi: 0 },
  );

  // ── Add / update ───────────────────────────────────────────────────────────
  const toItem = (f: FoodResult, image: string | null) => ({
    name: f.name, quantity: f.quantity, unit: f.unit, grams: f.grams, measure: f.measure,
    calories: f.calories, protein: f.protein, carbs: f.carbs, fats: f.fats, fibre: f.fibre,
    micros: f.micros, suggestions: f.suggestions, healthScore: f.healthScore, notes: f.notes,
    image,
  });

  const handleConfirm = (ti: number) => {
    const turn = turns[ti];
    const target = turn?.meal;
    if (!target || !turn || turn.results.length === 0 || turn.added) return;
    const { results } = turn;
    const image = turn.sent.images[0] ?? null;
    patchTurn(ti, () => ({ added: true }));
    // Only the first turn of an edit session replaces the original item; later turns add.
    if (editing && ti === 0 && meal) {
      if (target === meal) {
        updateFoodInMeal(meal, editing.id, toItem(results[0], image));
      } else {
        // Moved to another meal: drop the original and add the edited copy there.
        removeFoodFromMeal(meal, editing.id);
        addMultipleFoodsToMeal(target, [toItem(results[0], image)]);
      }
      if (results.length > 1) addMultipleFoodsToMeal(target, results.slice(1).map(f => toItem(f, image)));
      Toast.show({ type: 'success', text1: target === meal ? `${toTitleCase(results[0].name)} updated` : `${toTitleCase(results[0].name)} moved to ${target}`, visibilityTime: 1500 });
    } else {
      addMultipleFoodsToMeal(target, results.map(f => toItem(f, image)));
      Toast.show({
        type: 'success',
        text1: results.length === 1 ? `${toTitleCase(results[0].name)} added to ${target}` : `${results.length} items added to ${target}`,
        visibilityTime: 1500,
      });
    }
    // Stay here: the button becomes a disabled "Added" state; use ← to go back.
  };


  const startOver = () => { setTurns([]); setGramText({}); };

  const showIntro = turns.length === 0 && !analyzing;

  // Back: pop when there is history; otherwise (deep link, web reload, or a
  // stale stack) fall back to Home so the button never dead-ends.
  const goBack = () => {
    Keyboard.dismiss();
    setShowAttach(false);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <StatusBar barStyle={getThemeMode() === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={COLORS.bg} />

      {/* ── Header ── */}
      <View style={styles.header}>
        <TouchableOpacity onPress={goBack} style={styles.backBtn} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12, minWidth: 0 }}>
          {/* Title doubles as the meal picker for new turns */}
          <TouchableOpacity style={styles.headerMealBtn} onPress={() => setMealPicker('header')} hitSlop={6} accessibilityRole="button" accessibilityLabel="Change meal">
            <Text style={styles.headerTitle} numberOfLines={1}>{editing ? 'Edit in ' : 'Add to '}{targetMeal || 'meal'}</Text>
            <Ionicons name="chevron-down" size={18} color={COLORS.subtext} style={{ marginTop: 3 }} />
          </TouchableOpacity>
          <Text style={styles.headerSub}>Describe it, add a photo, or both</Text>
        </View>
        {sent && (
          <TouchableOpacity onPress={startOver} style={styles.resetBtn} hitSlop={8}>
            <Ionicons name="refresh-outline" size={18} color={COLORS.subtext} />
          </TouchableOpacity>
        )}
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={{ flex: 1 }}>
        <View style={{ flex: 1 }}>
        {/* ── Conversation area ── */}
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {showIntro && (
            /* Empty by design: just keeps the conversation anchored above the suggestion dock */
            <View style={[styles.introCard, showSuggestions && suggestDockH > 0 && { marginBottom: suggestDockH }]} />
          )}

          {turns.map((turn, ti) => {
            const isLive = ti === turns.length - 1;
            const results = turn.results;
            const totals = totalsOf(results);
            const { sent, tips, healthScore, expanded, added } = turn;
            return (
            <View key={`turn-${ti}`}>
          {/* What was sent */}
          {sent && (
            <View style={styles.sentWrap}>
              <View style={styles.sentBubble}>
                {sent.images.length > 0 && (
                  <View style={styles.sentImages}>
                    {sent.images.map((uri, i) => (
                      <Image
                        key={`${uri}-${i}`}
                        source={{ uri }}
                        style={[styles.sentImage, sent.images.length === 1 ? styles.sentImageSingle : styles.sentImageGrid]}
                      />
                    ))}
                  </View>
                )}
                {!!sent.text && <Text style={styles.sentText}>{sent.text}</Text>}
                {!sent.text && sent.images.length > 0 && (
                  <Text style={styles.sentTextMuted}>{sent.images.length === 1 ? 'Photo' : `${sent.images.length} photos`}</Text>
                )}
              </View>
            </View>
          )}

          {/* Analyzing */}
          {analyzing && isLive && (
            <View style={styles.replyWrap}>
              <View style={styles.replyAvatar}><Ionicons name="sparkles" size={14} color={COLORS.primary} /></View>
              <View style={styles.replyBubble}>
                <ActivityIndicator color={COLORS.primary} size="small" />
                <Text style={styles.analyzingText}>Identifying foods and portions…</Text>
              </View>
            </View>
          )}

          {/* Results */}
          {!(analyzing && isLive) && results.length > 0 && (
            <View style={styles.replyWrap}>
              <View style={styles.replyAvatar}><Ionicons name="sparkles" size={14} color={COLORS.primary} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.replyIntro}>
                  Found {results.length} item{results.length > 1 ? 's' : ''}. Adjust portions, then add.
                </Text>

                {results.map((f, i) => (
                  <View key={`${f.name}-${i}`} style={styles.resultCard}>
                    {/* Remove: ✕ in the top-right corner */}
                    <TouchableOpacity style={styles.cardClose} onPress={() => removeResult(ti, i)} hitSlop={8}>
                      <Ionicons name="close" size={14} color={COLORS.subtext} />
                    </TouchableOpacity>

                    <View style={styles.resultTop}>
                      <View style={styles.resultEmojiWrap}>
                        <Text style={styles.resultEmoji}>{foodEmoji(f.name)}</Text>
                      </View>
                      <View style={{ flex: 1, paddingRight: 28 }}>
                        <Text style={styles.resultName}>{toTitleCase(f.name)}</Text>
                        <Text style={styles.resultMeta}>
                          {isWeightUnit(f.unit) ? `${f.grams} ${f.measure}` : `${fmtQty(f.quantity)} ${f.unit} · ${f.grams} ${f.measure}`}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.resultCal}>{f.calories} <Text style={styles.resultCalUnit}>Cal</Text></Text>

                    <View style={styles.macroGrid}>
                      {([
                        ['Protein', f.protein, 'barbell-outline'],
                        ['Carbs', f.carbs, 'flash-outline'],
                        ['Fat', f.fats, 'water-outline'],
                        ['Fibre', f.fibre, 'leaf-outline'],
                      ] as const).map(([label, v, icon]) => (
                        <View key={label} style={styles.macroCell}>
                          <Ionicons name={icon} size={14} color={COLORS.subtext} />
                          <Text style={styles.macroLabel}>{label}</Text>
                          <Text style={styles.macroVal}>{v} g</Text>
                        </View>
                      ))}
                    </View>

                    <View style={styles.resultActions}>
                      <View style={styles.stepper}>
                        <TouchableOpacity style={styles.stepBtn} onPress={() => adjust(ti, i, -1)} hitSlop={6}>
                          <Ionicons name="remove" size={16} color={COLORS.text} />
                        </TouchableOpacity>
                        <View style={styles.gramField}>
                          <TextInput
                            style={styles.gramInput}
                            value={gramText[gk(ti, i)] ?? String(f.grams)}
                            onChangeText={v => onGramInput(ti, i, v)}
                            onBlur={() => onGramBlur(ti, i)}
                            keyboardType="number-pad"
                            inputMode="numeric"
                            selectTextOnFocus
                            maxLength={5}
                            accessibilityLabel={`${toTitleCase(f.name)} portion in grams`}
                          />
                          <Text style={styles.gramUnit}>{f.measure}</Text>
                        </View>
                        <TouchableOpacity style={styles.stepBtn} onPress={() => adjust(ti, i, 1)} hitSlop={6}>
                          <Ionicons name="add" size={16} color={COLORS.text} />
                        </TouchableOpacity>
                      </View>
                      {f.micros && (
                        <TouchableOpacity style={styles.linkBtn} onPress={() => toggleExpanded(ti, i)}>
                          <Text style={styles.linkText}>{expanded[i] ? 'Hide details' : 'Micronutrients'}</Text>
                          <Ionicons name={expanded[i] ? 'chevron-up' : 'chevron-down'} size={14} color={COLORS.primary} />
                        </TouchableOpacity>
                      )}
                    </View>

                    {expanded[i] && f.micros && (
                      <View style={styles.microGrid}>
                        {MICRO_NUTRIENTS.map(m => {
                          const v = f.micros?.[m.id];
                          if (v === undefined || v === null || Number(v) === 0) return null;
                          return (
                            <View key={m.id} style={styles.microItem}>
                              <Text style={styles.microLabel} numberOfLines={1}>{m.label}</Text>
                              <Text style={styles.microVal}>{Number(v) < 1 ? Number(v).toFixed(2) : Math.round(Number(v))} {m.unit}</Text>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>
                ))}

                {/* Totals + tips */}
                <View style={styles.totalsCard}>
                  <View style={styles.totalsHead}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.totalsLabel}>Total</Text>
                      <Text style={styles.totalsCal}>{totals.cal} Cal</Text>
                    </View>
                    {healthScore !== null && (
                      <View style={styles.scoreBadge}>
                        <Ionicons name="heart" size={14} color={COLORS.green} />
                        <View>
                          <Text style={styles.scoreLabel}>Health score</Text>
                          <Text style={styles.scoreText}>{Math.round(healthScore)} / 100</Text>
                        </View>
                      </View>
                    )}
                  </View>
                  <View style={styles.totalsDivider} />
                  {([
                    ['Protein', totals.p, 'barbell-outline'],
                    ['Carbs', totals.c, 'flash-outline'],
                    ['Fat', totals.f, 'water-outline'],
                    ['Fibre', totals.fi, 'leaf-outline'],
                  ] as const).map(([label, v, icon]) => (
                    <View key={label} style={styles.totalsRow}>
                      <Ionicons name={icon} size={15} color={COLORS.primary} />
                      <Text style={styles.totalsRowLabel}>{label}</Text>
                      <Text style={styles.totalsRowVal}>{v} g</Text>
                    </View>
                  ))}
                </View>
                {tips.length > 0 && (
                  <View style={styles.tipsBox}>
                    {tips.slice(0, 3).map((t, i) => <Text key={i} style={styles.tipText}>• {t}</Text>)}
                  </View>
                )}

                {/* Meal chip (per turn, locked once added) + Add button */}
                <View style={styles.confirmRow}>
                  <TouchableOpacity
                    style={[styles.mealChip, added && styles.mealChipDone]}
                    onPress={() => setMealPicker(ti)}
                    disabled={added}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Meal: ${turn.meal}. Change`}
                  >
                    <Text style={styles.mealChipText} numberOfLines={1}>{turn.meal || 'Meal'}</Text>
                    {!added && <Ionicons name="chevron-down" size={14} color={COLORS.primary} />}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.confirmBtn, added && styles.confirmBtnDone]}
                    onPress={() => handleConfirm(ti)}
                    disabled={added}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name={added ? 'checkmark-circle' : editing ? 'checkmark-circle' : 'add-circle'}
                      size={20}
                      color={added ? COLORS.green : COLORS.white}
                    />
                    <Text style={[styles.confirmText, added && styles.confirmTextDone]} numberOfLines={1}>
                      {added
                        ? (editing && ti === 0 && turn.meal === meal ? 'Updated' : 'Added')
                        : (editing && ti === 0 && turn.meal === meal ? 'Update' : `Add${results.length > 1 ? ` ${results.length} items` : ''}`)}
                    </Text>
                  </TouchableOpacity>
                </View>
                {isLive && (
                  <Text style={styles.refineHint}>
                    {added ? 'Tap ← to go back, or describe something else below.' : 'Not quite right? Describe it again below.'}
                  </Text>
                )}
              </View>
            </View>
          )}

          {!(analyzing && isLive) && results.length === 0 && (
            <View style={styles.replyWrap}>
              <View style={styles.replyAvatar}><Ionicons name="sparkles" size={14} color={COLORS.primary} /></View>
              <View style={styles.replyBubble}>
                <Text style={styles.analyzingText}>{'I couldn\'t identify anything there. Try adding quantities, e.g. "2 rotis, 1 bowl dal".'}</Text>
              </View>
            </View>
          )}
            </View>
            );
          })}
        </ScrollView>

        {/* ── Suggestions: docked above the composer; only this region is veiled. Tap outside to dismiss ── */}
        {showSuggestions && (
          <View style={StyleSheet.absoluteFill}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => { setSuggestHidden(true); Keyboard.dismiss(); }} accessibilityLabel="Hide suggestions" />
            <View style={styles.suggestDock} pointerEvents="box-none">
          <View style={[styles.suggestList, styles.scrim]} onLayout={e => setSuggestDockH(e.nativeEvent.layout.height)}>
            <View style={{ position: 'relative' }}>
            <Animated.ScrollView
              style={{ maxHeight: SUGGEST_MAX_H }}
              contentContainerStyle={{ paddingTop: 10, paddingBottom: 12, paddingHorizontal: 4 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              nestedScrollEnabled
              scrollEventThrottle={16}
              onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: suggestScrollY } } }], { useNativeDriver: true })}
              onLayout={e => setSuggestViewH(e.nativeEvent.layout.height)}
              onContentSizeChange={(_w, h) => setSuggestContentH(h)}
            >
              {/* Meal combos: foods you logged together */}
              {comboMatches.length > 0 && (
                <>
                  <Text style={styles.suggestHeader}>Meal combos</Text>
                  {comboMatches.map(c => (
                    <SuggestRow key={`combo-${c.key}`} scrollY={suggestScrollY} viewH={suggestViewH} scrollable={suggestContentH > suggestViewH + 2}>
                    <TouchableOpacity style={styles.pill} onPress={() => stageItems(c.items)} activeOpacity={0.7}>
                      <Text style={styles.pillEmoji}>{mealEmoji(c.mealName)}</Text>
                      <View style={{ flexShrink: 1 }}>
                        <Text style={styles.pillText} numberOfLines={1}>
                          {c.items.map(it => toTitleCase(it.name)).join(' + ')}
                        </Text>
                        <Text style={styles.pillMeta} numberOfLines={1}>
                          {c.mealName} · {c.items.length} items · {Math.round(c.items.reduce((a, it) => a + (it.calories || 0), 0))} Cal{c.count > 1 ? ` · ${c.count}×` : ''}
                        </Text>
                      </View>
                    </TouchableOpacity>
                    </SuggestRow>
                  ))}
                </>
              )}

              {/* Your previously logged foods, with measurement */}
              {recentMatches.length > 0 && (
                <Text style={styles.suggestHeader}>
                  {query ? 'From your foods' : 'Previously added'}
                  {recentFiltered.length > MAX_SUGGESTIONS ? `  ·  ${recentMatches.length} of ${recentFiltered.length}` : ''}
                </Text>
              )}
              {recentMatches.map((it, i) => (
                <SuggestRow key={`recent-${it.name}-${i}`} scrollY={suggestScrollY} viewH={suggestViewH} scrollable={suggestContentH > suggestViewH + 2}>
                <TouchableOpacity style={styles.pill} onPress={() => stageItems([it])} activeOpacity={0.7}>
                  <Text style={styles.pillEmoji}>{foodEmoji(it.name)}</Text>
                  <Text style={styles.pillText} numberOfLines={1}>{toTitleCase(it.name)}</Text>
                  <Text style={styles.pillMetaInline}>{it.quantity} {it.unit} · {Math.round(it.calories || 0)} Cal</Text>
                </TouchableOpacity>
                </SuggestRow>
              ))}
              {recentHidden > 0 && (
                <TouchableOpacity style={styles.suggestMore} onPress={() => setSuggestLimit(l => l + SUGGESTIONS_STEP)} activeOpacity={0.7}>
                  <Ionicons name="chevron-down" size={15} color={COLORS.primary} />
                  <Text style={styles.suggestMoreText}>Show {Math.min(SUGGESTIONS_STEP, recentHidden)} more</Text>
                </TouchableOpacity>
              )}

              {/* AI names, only when nothing of yours matched: tap fills the box so you add a quantity */}
              {recentMatches.length === 0 && aiNames.length > 0 && <Text style={styles.suggestHeader}>Suggestions</Text>}
              {recentMatches.length === 0 && aiNames.map(name => (
                <SuggestRow key={`ai-${name}`} scrollY={suggestScrollY} viewH={suggestViewH} scrollable={suggestContentH > suggestViewH + 2}>
                <TouchableOpacity style={styles.pill} onPress={() => { onChangeText(name); inputRef.current?.focus(); }} activeOpacity={0.7}>
                  <Text style={styles.pillEmoji}>{foodEmoji(name)}</Text>
                  <Text style={styles.pillText} numberOfLines={1}>{name}</Text>
                </TouchableOpacity>
                </SuggestRow>
              ))}

              {aiSearching && (
                <View style={[styles.pill, { borderStyle: 'dashed' }]}>
                  <ActivityIndicator size="small" color={COLORS.primary} />
                  <Text style={[styles.pillText, { color: COLORS.subtext }]}>Searching foods…</Text>
                </View>
              )}
            </Animated.ScrollView>
            <EdgeFade edge="top" />
            <EdgeFade edge="bottom" />
            </View>
          </View>
            </View>
          </View>
        )}
        </View>

        {/* ── Composer ── */}
        <View style={[styles.composerWrap, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={styles.composer}>
            {/* Staged foods from suggestions: remove any with ✕ before sending */}
            {staged.length > 0 && (
              <View style={styles.stageRow}>
                {staged.map((f, idx) => (
                  <View key={`${f.name}-${idx}`} style={styles.stageChip}>
                    <Text style={styles.stageEmoji}>{foodEmoji(f.name)}</Text>
                    <View style={{ flexShrink: 1 }}>
                      <Text style={styles.stageName} numberOfLines={1}>{toTitleCase(f.name)}</Text>
                      <Text style={styles.stageMeta} numberOfLines={1}>{f.quantity} {f.unit} · {f.calories} Cal</Text>
                    </View>
                    <TouchableOpacity onPress={() => unstage(idx)} hitSlop={8} style={styles.stageRemove}>
                      <Ionicons name="close" size={13} color={COLORS.white} />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}

            {/* Attached photos: thumbnails only, inside the composer like ChatGPT */}
            {images.length > 0 && (
              <View style={styles.thumbRow}>
                {images.map((img, idx) => (
                  <View key={`${img.uri}-${idx}`} style={styles.thumbWrap}>
                    <Image source={{ uri: img.uri }} style={styles.thumb} />
                    <TouchableOpacity style={styles.thumbRemove} onPress={() => removeImage(idx)} hitSlop={8}>
                      <Ionicons name="close" size={12} color={COLORS.white} />
                    </TouchableOpacity>
                  </View>
                ))}
                {slotsLeft > 0 && (
                  <TouchableOpacity style={styles.thumbAdd} onPress={() => setShowAttach(true)}>
                    <Ionicons name="add" size={20} color={COLORS.subtext} />
                  </TouchableOpacity>
                )}
              </View>
            )}

            <View style={styles.composerRow}>
              <TouchableOpacity style={styles.plusBtn} onPress={() => setShowAttach(true)} hitSlop={6}>
                <Ionicons name="add" size={24} color={COLORS.text} />
              </TouchableOpacity>
              <TextInput
                ref={inputRef}
                style={[styles.composerInput, { height: inputHeight }]}
                placeholder={voice === 'recording' ? `Listening… ${fmtClock(recState.durationMillis || 0)} · tap ■ to stop` : voice === 'transcribing' ? 'Transcribing…' : staged.length ? 'Add more…' : images.length ? 'Add a note…' : 'Describe your food…'}
                placeholderTextColor={COLORS.muted}
                value={text}
                onChangeText={onChangeText}
                onContentSizeChange={e => {
                  // Native: grow with content (like ChatGPT), capped at ~6 lines, then scroll inside.
                  if (Platform.OS === 'web') return;
                  const h = e.nativeEvent.contentSize.height;
                  setInputHeight(Math.min(INPUT_MAX_H, Math.max(INPUT_MIN_H, Math.ceil(h))));
                }}
                multiline
                scrollEnabled={inputHeight >= INPUT_MAX_H}
                maxLength={600}
                returnKeyType="send"
                submitBehavior="blurAndSubmit"
                onSubmitEditing={handleSend}
                autoFocus={!editing}
              />
            <TouchableOpacity
              style={[styles.micBtn, voice === 'recording' && styles.micBtnOn]}
              onPress={toggleVoice}
              disabled={voice === 'transcribing' || analyzing}
              hitSlop={6}
              accessibilityLabel={voice === 'recording' ? 'Stop recording' : 'Speak your meal'}
            >
              {voice === 'transcribing'
                ? <ActivityIndicator size="small" color={COLORS.primary} />
                : <Ionicons name={voice === 'recording' ? 'stop' : 'mic-outline'} size={voice === 'recording' ? 18 : 22} color={voice === 'recording' ? COLORS.white : COLORS.text} />}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sendBtn, !canSend && styles.sendBtnDisabled]}
              onPress={handleSend}
              disabled={!canSend}
              hitSlop={6}
            >
              {analyzing
                ? <ActivityIndicator size="small" color={COLORS.white} />
                : <Ionicons name="arrow-up" size={20} color={COLORS.white} />}
            </TouchableOpacity>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* ── Attach menu ── */}
      {/* Meal picker: for new turns (header) or to redirect one turn */}
      <BottomSheet visible={mealPicker !== null} onClose={() => setMealPicker(null)}>
        <Text style={styles.sheetTitle}>{mealPicker === 'header' ? 'Add new foods to' : 'Add these foods to'}</Text>
        {mealOptions.map(name => {
          const current = mealPicker === 'header' ? targetMeal : typeof mealPicker === 'number' ? turns[mealPicker]?.meal : '';
          const on = name === current;
          return (
            <TouchableOpacity
              key={name}
              style={styles.mealOption}
              onPress={() => {
                if (mealPicker === 'header') {
                  setTargetMeal(name);
                  // Also retarget the live turn if it hasn't been added yet, so the header and button agree.
                  setTurns(ts => ts.map((t, i) => (i === ts.length - 1 && !t.added ? { ...t, meal: name } : t)));
                } else if (typeof mealPicker === 'number') {
                  patchTurn(mealPicker, () => ({ meal: name }));
                }
                setMealPicker(null);
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.mealOptionEmoji}>{mealEmoji(name)}</Text>
              <Text style={[styles.mealOptionText, on && { color: COLORS.primary }]}>{name}</Text>
              {on && <Ionicons name="checkmark-circle" size={20} color={COLORS.primary} />}
            </TouchableOpacity>
          );
        })}
      </BottomSheet>

      <BottomSheet visible={showAttach} onClose={() => setShowAttach(false)}>
        <Text style={styles.sheetTitle}>Add photos</Text>
        <Text style={styles.sheetSub}>
          {images.length > 0 ? `${images.length} of ${MAX_IMAGES_PER_REQUEST} attached` : `Up to ${MAX_IMAGES_PER_REQUEST} photos of the same meal`}
        </Text>
        <TouchableOpacity style={styles.sheetRow} onPress={takePhoto}>
          <View style={styles.sheetIcon}><Ionicons name="camera-outline" size={20} color={COLORS.primary} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.sheetRowTitle}>Take photo</Text>
            <Text style={styles.sheetRowSub}>Snap your plate with the camera</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.subtext} />
        </TouchableOpacity>
        <View style={styles.sep} />
        <TouchableOpacity style={styles.sheetRow} onPress={pickFromLibrary}>
          <View style={styles.sheetIcon}><Ionicons name="images-outline" size={20} color={COLORS.primary} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.sheetRowTitle}>Choose from library</Text>
            <Text style={styles.sheetRowSub}>Upload a photo from this device</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.subtext} />
        </TouchableOpacity>
      </BottomSheet>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, backgroundColor: COLORS.bg },
  backBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  resetBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  headerTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text, flexShrink: 1 },
  headerSub: { fontSize: 13, fontWeight: '700', color: COLORS.primary, marginTop: 4 },

  body: { padding: 16, paddingBottom: 24, flexGrow: 1 },

  // Intro
  introCard: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 40 },
  sectionLabel: { fontSize: 12, fontWeight: '700', color: COLORS.subtext, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 10, marginTop: 4 },
  sep: { height: 1, backgroundColor: COLORS.surface3 },

  // Sent bubble
  sentWrap: { alignItems: 'flex-end', marginBottom: 14 },
  sentBubble: { maxWidth: '82%', backgroundColor: COLORS.primary, borderRadius: 18, borderBottomRightRadius: 6, padding: 12 },
  sentImages: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  sentImage: { borderRadius: 12 },
  sentImageSingle: { width: 200, height: 150 },
  sentImageGrid: { width: 96, height: 96 },
  sentText: { fontSize: 15, color: COLORS.white, lineHeight: 21 },
  sentTextMuted: { fontSize: 13, color: 'rgba(255,255,255,0.8)' },

  // Reply
  replyWrap: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 14 },
  replyAvatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: COLORS.lightOrange, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  replyBubble: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: COLORS.surface, borderRadius: 18, borderTopLeftRadius: 6, padding: 14 },
  analyzingText: { flex: 1, fontSize: 14, color: COLORS.subtext, lineHeight: 20 },
  replyIntro: { fontSize: 13, color: COLORS.subtext, marginBottom: 10, marginTop: 6 },

  resultCard: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 14, marginBottom: 10, position: 'relative' },
  cardClose: {
    position: 'absolute', top: 10, right: 10, zIndex: 2,
    width: 24, height: 24, borderRadius: 12, backgroundColor: COLORS.surface3, alignItems: 'center', justifyContent: 'center',
  },
  resultTop: { flexDirection: 'row', alignItems: 'flex-start' },
  resultName: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  resultEmojiWrap: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.lightOrange, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  resultEmoji: { fontSize: 20 },
  resultMeta: { fontSize: 12, color: COLORS.subtext, marginTop: 2 },
  resultCal: { fontSize: 20, fontWeight: '800', color: COLORS.text, marginTop: 6 },
  resultCalUnit: { fontSize: 12, fontWeight: '600', color: COLORS.subtext },
  macroGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  macroCell: {
    width: '48.8%', flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: COLORS.surface2, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10,
  },
  macroLabel: { flex: 1, fontSize: 12, fontWeight: '600', color: COLORS.subtext },
  macroVal: { fontSize: 13, fontWeight: '800', color: COLORS.text },
  resultActions: { flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 12 },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface3, borderRadius: 12, padding: 3 },
  stepBtn: { width: 30, height: 30, borderRadius: 9, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center' },
  stepLabel: { fontSize: 12, fontWeight: '600', color: COLORS.subtext, paddingHorizontal: 10 },
  gramField: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, width: 78 },
  gramInput: {
    width: 46, fontSize: 14, fontWeight: '700', color: COLORS.text, textAlign: 'right',
    paddingVertical: 0, paddingHorizontal: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  gramUnit: { fontSize: 12, fontWeight: '600', color: COLORS.subtext, marginLeft: 3, width: 18 },
  linkBtn: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  linkText: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  microGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12, borderTopWidth: 1, borderTopColor: COLORS.surface3, paddingTop: 10 },
  microItem: { width: '50%', flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, paddingRight: 10 },
  microLabel: { fontSize: 11, color: COLORS.subtext, flex: 1 },
  microVal: { fontSize: 11, fontWeight: '700', color: COLORS.text, marginLeft: 6 },

  totalsCard: { backgroundColor: COLORS.lightOrange, borderRadius: 16, padding: 14, marginTop: 4 },
  totalsHead: { flexDirection: 'row', alignItems: 'center' },
  totalsLabel: { fontSize: 11, fontWeight: '700', color: COLORS.primary, textTransform: 'uppercase', letterSpacing: 0.4 },
  totalsCal: { fontSize: 22, fontWeight: '800', color: COLORS.text, marginTop: 2 },
  scoreBadge: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: COLORS.surface, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14 },
  scoreLabel: { fontSize: 10, fontWeight: '600', color: COLORS.subtext, textTransform: 'uppercase', letterSpacing: 0.3 },
  scoreText: { fontSize: 14, fontWeight: '800', color: COLORS.green },
  totalsDivider: { height: 1, backgroundColor: 'rgba(149, 14, 219, 0.15)', marginVertical: 12 },
  totalsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  totalsRowLabel: { flex: 1, fontSize: 14, fontWeight: '600', color: COLORS.text },
  totalsRowVal: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  tipsBox: { marginTop: 10, paddingHorizontal: 4 },
  tipText: { fontSize: 12, color: COLORS.subtext, lineHeight: 18 },
  headerMealBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', maxWidth: '100%' },
  confirmRow: { flexDirection: 'row', alignItems: 'stretch', gap: 10, marginTop: 14 },
  mealChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '46%',
    paddingHorizontal: 14, borderRadius: 14, borderWidth: 1.5, borderColor: COLORS.primary, backgroundColor: COLORS.lightPurple,
  },
  mealChipDone: { borderColor: COLORS.border, backgroundColor: COLORS.surface3 },
  mealChipText: { flexShrink: 1, fontSize: 14, fontWeight: '700', color: COLORS.primary },
  mealOption: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: COLORS.borderLight },
  mealOptionEmoji: { fontSize: 20 },
  mealOptionText: { flex: 1, fontSize: 16, fontWeight: '600', color: COLORS.text },
  confirmBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: COLORS.primary, borderRadius: 14, paddingVertical: 15 },
  confirmText: { fontSize: 15, fontWeight: '700', color: COLORS.white },
  confirmBtnDone: { backgroundColor: COLORS.greenBg, borderWidth: 1.5, borderColor: COLORS.greenBorder },
  confirmTextDone: { color: COLORS.green },
  refineHint: { fontSize: 12, color: COLORS.subtext, textAlign: 'center', marginTop: 10 },

  // Suggestions: overlay docked above the composer; the scrim keeps the chat visible but quiet
  scrim: { backgroundColor: COLORS.scrim },
  suggestDock: { flex: 1, justifyContent: 'flex-end' },
  suggestList: { paddingHorizontal: 12, paddingTop: 0, paddingBottom: 2, backgroundColor: 'transparent' },
  suggestHeader: { fontSize: 11, fontWeight: '700', color: COLORS.subtext, textTransform: 'uppercase', letterSpacing: 0.5, paddingTop: 8, paddingBottom: 6, paddingLeft: 4 },
  pill: {
    alignSelf: 'flex-start', maxWidth: '100%',
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: COLORS.surface, borderRadius: 26, borderWidth: 1, borderColor: COLORS.gray300,
    paddingLeft: 14, paddingRight: 16, paddingVertical: 10, marginBottom: 8,
  },
  pillEmoji: { fontSize: 18 },
  pillText: { flexShrink: 1, fontSize: 15, color: COLORS.text, fontWeight: '500' },
  pillMeta: { fontSize: 11, color: COLORS.subtext, marginTop: 1 },
  pillMetaInline: { fontSize: 11, color: COLORS.subtext },
  suggestMore: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingLeft: 6, marginBottom: 4 },
  suggestMoreText: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  stageRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 8, paddingTop: 8, paddingBottom: 2 },
  stageChip: {
    flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%',
    backgroundColor: COLORS.lightPurple, borderRadius: 18, paddingLeft: 10, paddingRight: 6, paddingVertical: 6,
  },
  stageEmoji: { fontSize: 16 },
  stageName: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  stageMeta: { fontSize: 10, color: COLORS.subtext },
  stageRemove: { width: 22, height: 22, borderRadius: 11, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },

  // Composer
  composerWrap: { backgroundColor: COLORS.bg, paddingHorizontal: 12, paddingTop: 6 },
  composer: {
    backgroundColor: COLORS.surface, borderRadius: 24, borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: 6, paddingVertical: 6,
    shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 2 }, elevation: 3,
  },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end' },
  thumbRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 6, paddingTop: 6, paddingBottom: 4 },
  thumbWrap: { width: 64, height: 64 },
  thumb: { width: 64, height: 64, borderRadius: 12, backgroundColor: COLORS.surface3 },
  thumbRemove: {
    position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.78)', alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: COLORS.surface,
  },
  thumbAdd: {
    width: 64, height: 64, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.border, borderStyle: 'dashed',
    alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surface2,
  },
  plusBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  composerInput: {
    flex: 1, fontSize: 15, lineHeight: 20, color: COLORS.text, paddingHorizontal: 6,
    paddingTop: 10, paddingBottom: 10, textAlignVertical: 'center',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  micBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginRight: 2 },
  micBtnOn: { backgroundColor: COLORS.danger },
  sendBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  sendBtnDisabled: { backgroundColor: COLORS.gray300 },

  // Attach sheet
  sheetTitle: { fontSize: 18, fontWeight: '700', color: COLORS.text, marginBottom: 2 },
  sheetSub: { fontSize: 12, color: COLORS.subtext, marginBottom: 8 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  sheetIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.lightOrange, alignItems: 'center', justifyContent: 'center' },
  sheetRowTitle: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  sheetRowSub: { fontSize: 12, color: COLORS.subtext, marginTop: 2 },
}));
