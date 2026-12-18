import { themedColors, themedStyles } from '@/constants/theme';
import { useTheme } from '@/context/ThemeContext';
import { useApp } from '@/context/AppContext';
import { STATUS, statusColor } from '@/constants/status';
import { MINERALS, VITAMINS } from '@/constants/microGoals';
import { getHealthScoreSuggestions, HealthSuggestions, normalizeHealthSuggestions } from '@/services/geminiService';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
const COLORS = themedColors({ green: '#2D9B6F' });

const StatusLegend = () => (
  <View style={styles.legendRow}>
    {[['Low', STATUS.low], ['Medium', STATUS.medium], ['Good', STATUS.good]].map(([l, c]) => (
      <View key={l} style={styles.legendItem}>
        <View style={[styles.legendDot, { backgroundColor: c }]} />
        <Text style={styles.legendText}>{l}</Text>
      </View>
    ))}
  </View>
);

const ProgressBar = ({ label, current, goal, unit, limit }: any) => {
  const rawPct = goal > 0 ? (current / goal) * 100 : 0;
  const color = statusColor(rawPct, limit);
  return (
    <View style={styles.progressRow}>
      <View style={styles.progressLabelRow}>
        <Text style={styles.progressLabel}>{label}</Text>
        <Text style={styles.progressValues}>{current.toFixed(1)}{unit} / {goal}{unit}</Text>
        <Text style={[styles.progressPct, { color }]}>{Math.round(rawPct)}%</Text>
      </View>
      <View style={styles.progressBg}>
        <View style={[styles.progressFill, { width: `${Math.min(rawPct, 100)}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
};

const isSameDay = (a: Date, b: Date) =>
  a.getDate() === b.getDate() &&
  a.getMonth() === b.getMonth() &&
  a.getFullYear() === b.getFullYear();

const HEALTH_CATEGORIES = [
  { name: 'Hair & Nails', icon: 'color-wand-outline', keys: ['vitaminB7', 'vitaminB5', 'iron', 'zinc', 'selenium', 'copper', 'vitaminB12', 'vitaminE'] },
  { name: 'Skin', icon: 'sparkles-outline', keys: ['vitaminC', 'vitaminA', 'vitaminE', 'zinc', 'betaCarotene', 'omega3', 'vitaminB2', 'lutein'] },
  { name: 'Brain & Mood', icon: 'happy-outline', keys: ['vitaminB12', 'vitaminB6', 'vitaminB9', 'omega3', 'magnesium', 'iodine', 'vitaminD', 'vitaminB1'] },
  { name: 'Bones & Joints', icon: 'body-outline', keys: ['calcium', 'vitaminD', 'vitaminK', 'magnesium', 'phosphorus', 'manganese'] },
  { name: 'Heart', icon: 'heart-outline', keys: ['potassium', 'magnesium', 'omega3', 'coq10', 'lycopene', 'vitaminK'] },
  { name: 'Energy', icon: 'flash-outline', keys: ['iron', 'vitaminB12', 'vitaminB1', 'vitaminB2', 'vitaminB3', 'magnesium', 'coq10'] },
  { name: 'Immune', icon: 'shield-checkmark-outline', keys: ['vitaminC', 'vitaminD', 'zinc', 'selenium', 'vitaminA', 'vitaminB6'] },
  { name: 'Eyes', icon: 'eye-outline', keys: ['lutein', 'zeaxanthin', 'vitaminA', 'betaCarotene', 'omega3'] },
  { name: 'Thyroid', icon: 'medkit-outline', keys: ['iodine', 'selenium', 'zinc', 'vitaminD'] },
  { name: 'Blood Sugar', icon: 'water-outline', keys: ['chromium', 'magnesium', 'vitaminB3', 'alphaLipoicAcid'] }
];

type CategoryScore = { name: string; icon: string; score: number };
/** One logged day in the period, scored on its own. */
type DayScore = { key: string; label: string; overall: number; calories: number; categoryScores: CategoryScore[] };
type HealthScores = {
  overall: number;
  categoryScores: CategoryScore[];
  daysWithData: number;
  period: 7 | 30 | 90;
  /** Newest first; only days with food logged. */
  days: DayScore[];
};

const dayLabel = (d: Date, today: Date) => {
  const diff = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString('en', { weekday: 'short', day: 'numeric' });
};

export default function TodayInsightsScreen() {
  useTheme();
  const router = useRouter();
  const {
    DAILY_GOALS, getTotalCalories, getTotalMacros, getTotalMicros,
    todayData, mealConfigs, selectedDate, getDateData, microGoals,
  } = useApp();
  // Micronutrient targets follow the plan's sex and age; the table holds the fallbacks.
  const goalOf = (info: { id: string; goal: number }) => microGoals[info.id] ?? info.goal;

  // `at` is a nonce Home sends with each tap, so re-opening with the same tab still re-selects it.
  const { tab, at } = useLocalSearchParams<{ tab?: string; at?: string }>();
  const TABS = ['All', ...mealConfigs.filter(m => m.enabled).map(m => m.name), 'Health Score'];
  const [activeTab, setActiveTab] = useState('All');
  const [scorePeriod, setScorePeriod] = useState<7 | 30 | 90>(7);
  const [healthScores, setHealthScores] = useState<HealthScores | null>(null);
  const [aiSuggestions, setAiSuggestions] = useState<HealthSuggestions | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  // Which entry the Body Focus Areas grid shows: null = the period average.
  const [selectedEntry, setSelectedEntry] = useState<string | null>(null);
  const entryStrip = useRef<ScrollView>(null);

  useEffect(() => {
    if (tab && TABS.includes(tab)) {
      setActiveTab(tab);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, at]);

  // Use selectedDate data instead of always todayData
  const isToday = isSameDay(selectedDate, new Date());
  const dayData = getDateData(selectedDate);

  const displayDate = isToday
    ? 'Today'
    : selectedDate.toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' });

  // Get data based on active tab — using selectedDate's dayData
  const getTabData = () => {
    if (activeTab === 'All') {
      return {
        calories: getTotalCalories(dayData),
        macros: getTotalMacros(dayData),
        micros: getTotalMicros(dayData),
      };
    }
    const mealData = dayData.meals[activeTab];
    if (!mealData || !mealData.items.length) {
      return { calories: 0, macros: { protein: 0, carbs: 0, fats: 0, fibre: 0 }, micros: {} };
    }
    const macros = { protein: 0, carbs: 0, fats: 0, fibre: 0 };
    const micros: Record<string, number> = {};
    let cal = 0;
    mealData.items.forEach((item: any) => {
      cal += item.calories || 0;
      macros.protein += item.protein || 0;
      macros.carbs += item.carbs || 0;
      macros.fats += item.fats || 0;
      macros.fibre += item.fibre || 0;
      if (item.micros) {
        Object.entries(item.micros).forEach(([k, v]) => {
          micros[k] = (micros[k] || 0) + (v as number);
        });
      }
    });
    return { calories: cal, macros, micros };
  };

  const { calories: totalCal, macros, micros } = getTabData();
  const currentGoal = activeTab === 'All' ? DAILY_GOALS.calories : (mealConfigs.find(m => m.name === activeTab)?.budget || 1);
  const calPct = currentGoal > 0 ? Math.round((totalCal / currentGoal) * 100) : 0;

  // Meal tabs: each meal's macro targets are its share of YOUR daily macro goals
  // (meal budget ÷ daily calories), so the meal tabs always add up to the All tab.
  const mealShare = activeTab === 'All' ? 1 : currentGoal / (DAILY_GOALS.calories || 1);
  const mealMacros = activeTab === 'All'
    ? { protein: DAILY_GOALS.protein, carbs: DAILY_GOALS.carbs, fats: DAILY_GOALS.fats, fibre: DAILY_GOALS.fibre }
    : {
      protein: Math.round(DAILY_GOALS.protein * mealShare),
      carbs: Math.round(DAILY_GOALS.carbs * mealShare),
      fats: Math.round(DAILY_GOALS.fats * mealShare),
      fibre: Math.round(DAILY_GOALS.fibre * mealShare),
    };

  const currentMacroGoals = {
    protein: mealMacros.protein,
    fats: mealMacros.fats,
    carbs: mealMacros.carbs,
    fibre: mealMacros.fibre,
  };

  // For pro-rating micros, we still use the standard calorie ratio
  const macroRatio = activeTab === 'All' ? 1 : (currentGoal / (DAILY_GOALS.calories || 1));

  const getMoodEmoji = () => {
    if (calPct < 30) return '😓';
    if (calPct < 70) return '😊';
    if (calPct <= 100) return '😄';
    return '😰';
  };

  // Top contributors — sort items by calories using selectedDate's dayData
  const getTopContributors = () => {
    const items: { name: string; meal: string; calories: number; protein: number; carbs: number; fats: number; fibre: number }[] = [];
    if (activeTab === 'All') {
      Object.entries(dayData.meals).forEach(([mealName, meal]) => {
        (meal.items || []).forEach((item: any) => {
          items.push({
            name: item.name, meal: mealName,
            calories: item.calories || 0, protein: item.protein || 0,
            carbs: item.carbs || 0, fats: item.fats || 0, fibre: item.fibre || 0,
          });
        });
      });
    } else {
      const meal = dayData.meals[activeTab];
      if (meal) {
        (meal.items || []).forEach((item: any) => {
          items.push({
            name: item.name, meal: activeTab,
            calories: item.calories || 0, protein: item.protein || 0,
            carbs: item.carbs || 0, fats: item.fats || 0, fibre: item.fibre || 0,
          });
        });
      }
    }
    return items.sort((a, b) => b.calories - a.calories).slice(0, 5);
  };

  const topItems = getTopContributors();

  useEffect(() => {
    if (activeTab === 'Health Score' && (!healthScores || healthScores.period !== scorePeriod)) {
      loadHealthScore(scorePeriod);
    }
  }, [activeTab, scorePeriod]);

  const scoreCacheKey = (period: number) => `@health_score_data_${period}`;
  const LATEST_SCORE_KEY = '@health_score_latest'; // read by Home's "Overall Health Score" card

  // Show the last analysis for this period if there is one (no time-based expiry);
  // the refresh button next to the period tabs re-runs it on demand.
  const loadHealthScore = async (period: 7 | 30 | 90) => {
    try {
      const stored = await AsyncStorage.getItem(scoreCacheKey(period));
      if (stored) {
        const parsed = JSON.parse(stored);
        // Entries before per-day scores were added have no `days`: score again.
        if (parsed.scores?.period === period && Array.isArray(parsed.scores.days)) {
          setHealthScores(parsed.scores);
          setSelectedEntry(null);
          setAiSuggestions(parsed.suggestions ? normalizeHealthSuggestions(parsed.suggestions) : null);
          return;
        }
      }
      calculateHealthScore(period);
    } catch (e) {
      console.error('Failed to load health score', e);
      calculateHealthScore(period);
    }
  };

  const refreshHealthScore = () => {
    if (aiLoading) return;
    calculateHealthScore(scorePeriod);
  };

  type Totals = { calories: number; protein: number; carbs: number; fats: number; fibre: number };
  const ALL_GOALS = [...VITAMINS, ...MINERALS];
  const goalMap = new Map(ALL_GOALS.map(g => [g.id, goalOf(g)]));
  const labelOf = new Map(ALL_GOALS.map(g => [g.id, g.label]));

  /** % of the daily goal reached for one nutrient (capped at 100). */
  const pctOf = (micros: Record<string, number>, key: string) => {
    const goal = goalMap.get(key);
    return goal ? Math.min(((micros[key] || 0) / goal) * 100, 100) : null;
  };

  /** The same scoring for a period average and for a single day. */
  const scoreFrom = (totals: Totals, micros: Record<string, number>) => {
    const categoryScores: CategoryScore[] = HEALTH_CATEGORIES.map(cat => {
      let catTotal = 0;
      cat.keys.forEach(k => { catTotal += pctOf(micros, k) ?? 0; });
      return { name: cat.name, icon: cat.icon, score: cat.keys.length ? Math.round(catTotal / cat.keys.length) : 0 };
    });
    const macroTotal = Math.min((totals.protein / DAILY_GOALS.protein) * 100, 100) +
      Math.min((totals.fibre / DAILY_GOALS.fibre) * 100, 100) +
      Math.min((totals.calories / DAILY_GOALS.calories) * 100, 100);
    const macroScore = Math.round(macroTotal / 3) || 0;
    const totalCatAvg = categoryScores.reduce((a, b) => a + b.score, 0) / (categoryScores.length || 1);
    const overall = Math.round((macroScore + totalCatAvg) / 2) || 0;
    return { overall, categoryScores };
  };

  const calculateHealthScore = (period: 7 | 30 | 90) => {
    setHealthScores(null);
    setAiSuggestions(null);
    setSelectedEntry(null);
    const totals: Totals = { calories: 0, protein: 0, carbs: 0, fats: 0, fibre: 0 };
    const microsTot: Record<string, number> = {};
    const days: DayScore[] = [];
    const eatenMap = new Map<string, { name: string; times: number; calories: number }>();
    const today = new Date();

    for (let i = 0; i < period; i++) {
      const d = new Date(selectedDate);
      d.setDate(d.getDate() - i);
      const day = getDateData(d);
      const dayCals = getTotalCalories(day);
      if (dayCals <= 0) continue;

      const mac = getTotalMacros(day);
      const mic = getTotalMicros(day);
      totals.calories += dayCals;
      totals.protein += mac.protein;
      totals.carbs += mac.carbs;
      totals.fats += mac.fats;
      totals.fibre += mac.fibre;
      Object.entries(mic).forEach(([k, v]) => { microsTot[k] = (microsTot[k] || 0) + v; });

      const own = scoreFrom({ calories: dayCals, protein: mac.protein, carbs: mac.carbs, fats: mac.fats, fibre: mac.fibre }, mic);
      days.push({ key: d.toDateString(), label: dayLabel(d, today), overall: own.overall, calories: Math.round(dayCals), categoryScores: own.categoryScores });

      Object.values(day.meals).forEach(meal => meal.items.forEach(item => {
        const name = (item.name || '').trim();
        if (!name) return;
        const k = name.toLowerCase();
        const e = eatenMap.get(k) ?? { name, times: 0, calories: 0 };
        e.times += 1;
        e.calories += item.calories || 0;
        eatenMap.set(k, e);
      }));
    }

    // Average over the days that actually have food logged, so an unlogged day
    // doesn't drag the score down; the card says how many days were used.
    const daysWithData = days.length;
    const divisor = daysWithData || 1;
    (Object.keys(totals) as (keyof Totals)[]).forEach(k => { totals[k] = totals[k] / divisor; });
    Object.keys(microsTot).forEach(k => { microsTot[k] /= divisor; });

    const avg = scoreFrom(totals, microsTot);
    const scores: HealthScores = { ...avg, daysWithData, period, days };
    setHealthScores(scores);
    persistScore(scores, null);
    if (daysWithData > 0) {
      const areas = HEALTH_CATEGORIES.map((cat, i) => ({
        name: cat.name,
        score: avg.categoryScores[i].score,
        low: cat.keys
          .map(k => ({ nutrient: labelOf.get(k) ?? k, pct: pctOf(microsTot, k) }))
          .filter((x): x is { nutrient: string; pct: number } => x.pct !== null && x.pct < 70)
          .sort((a, b) => a.pct - b.pct)
          .slice(0, 4)
          .map(x => ({ nutrient: x.nutrient, pct: Math.round(x.pct) })),
      }));
      const eaten = Array.from(eatenMap.values())
        .sort((a, b) => b.calories - a.calories)
        .slice(0, 30)
        .map(e => ({ ...e, calories: Math.round(e.calories) }));
      fetchAiSuggestions(scores, {
        periodDays: period,
        overallScore: avg.overall,
        areas,
        averageMacros: {
          calories: Math.round(totals.calories), protein: Math.round(totals.protein), carbs: Math.round(totals.carbs),
          fats: Math.round(totals.fats), fibre: Math.round(totals.fibre),
        },
        eaten,
      });
    }
  };

  // Save the per-period analysis, and a small "latest" record that Home shows.
  const persistScore = (scores: HealthScores, suggestions: HealthSuggestions | null) => {
    const timestamp = Date.now();
    AsyncStorage.setItem(scoreCacheKey(scores.period), JSON.stringify({ scores, suggestions, timestamp })).catch(console.error);
    AsyncStorage.setItem(LATEST_SCORE_KEY, JSON.stringify({ overall: scores.overall, period: scores.period, daysWithData: scores.daysWithData, timestamp })).catch(console.error);
  };

  const fetchAiSuggestions = async (scores: HealthScores, input: Parameters<typeof getHealthScoreSuggestions>[0]) => {
    setAiLoading(true);
    const response = await getHealthScoreSuggestions(input);
    if (response) {
      setAiSuggestions(response);
      persistScore(scores, response);
    }
    setAiLoading(false);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Insights</Text>
        <Text style={styles.headerDate}>{displayDate}</Text>
      </View>
      <View style={styles.headerBorder}>
        <View style={styles.headerLineLight} />
        <View style={styles.headerLineDark} />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsScroll} contentContainerStyle={styles.tabsContainer}>
        {TABS.map(tab => (
          <TouchableOpacity key={tab} style={[styles.tab, activeTab === tab && styles.tabActive]} onPress={() => setActiveTab(tab)}>
            <Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>{tab}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {activeTab !== 'Health Score' ? (
        <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
          {/* Calorie Budget */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Your Calorie Budget</Text>
            <View style={styles.calRow}>
              <View style={styles.moodCircle}>
                <Text style={styles.moodEmoji}>{getMoodEmoji()}</Text>
              </View>
              <View style={{ flex: 1, marginLeft: 16 }}>
                <Text style={styles.calNumbers}>{totalCal} / {currentGoal} Cal</Text>
                <View style={styles.progressBgFull}>
                  <View style={[styles.progressFillFull, {
                    width: `${Math.min(calPct, 100)}%`,
                    backgroundColor: statusColor(calPct, true),
                  }]} />
                </View>
              </View>
              <Text style={[styles.calPctBig, { color: statusColor(calPct, true) }]}>{calPct}%</Text>
            </View>
            <Text style={styles.calHint}>
              {totalCal < currentGoal
                ? `You haven't reached your ${activeTab.toLowerCase()} budget. Track your ${activeTab.toLowerCase()} items carefully.`
                : `You've reached your ${activeTab.toLowerCase()} calorie budget!`}
            </Text>
          </View>

          {/* Macronutrients */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Macronutrients Breakup</Text>
            <StatusLegend />
            <View style={{ marginTop: 8 }}>
              <ProgressBar label="Proteins" current={macros.protein} goal={currentMacroGoals.protein} unit="g" />
              <ProgressBar label="Fats" current={macros.fats} goal={currentMacroGoals.fats} unit="g" limit />
              <ProgressBar label="Carbs" current={macros.carbs} goal={currentMacroGoals.carbs} unit="g" limit />
              <ProgressBar label="Fibre" current={macros.fibre} goal={currentMacroGoals.fibre} unit="g" />
            </View>
          </View>

          {/* ── Top Contributors (separate container with table) ── */}
          {topItems.length > 0 && (
            <View style={styles.topCard}>
              <Text style={styles.cardTitle}>Top Contributors</Text>

              {/* Table Header */}
              <View style={styles.tableHeader}>
                <Text style={[styles.tableHeaderText, { width: 24 }]}>#</Text>
                <Text style={[styles.tableHeaderText, { flex: 1 }]}>Food</Text>
                <Text style={[styles.tableHeaderText, styles.tableColNum]}>Pro</Text>
                <Text style={[styles.tableHeaderText, styles.tableColNum]}>Fat</Text>
                <Text style={[styles.tableHeaderText, styles.tableColNum]}>Carb</Text>
                <Text style={[styles.tableHeaderText, styles.tableColNum]}>Fib</Text>
                <Text style={[styles.tableHeaderText, styles.tableColCal]}>Cal</Text>
              </View>

              {/* Table Rows */}
              {topItems.map((item, i) => (
                <View key={i} style={[styles.tableRow, i % 2 === 0 && styles.tableRowAlt]}>
                  <View style={styles.tableRankWrap}>
                    <Text style={styles.tableRankText}>{i + 1}</Text>
                  </View>
                  <View style={{ flex: 1, paddingRight: 4 }}>
                    <Text style={styles.tableFoodName} numberOfLines={1}>{item.name}</Text>
                    <Text style={styles.tableFoodMeal}>{item.meal}</Text>
                  </View>
                  <Text style={[styles.tableCell, styles.tableColNum]}>{item.protein.toFixed(1)}</Text>
                  <Text style={[styles.tableCell, styles.tableColNum]}>{item.fats.toFixed(1)}</Text>
                  <Text style={[styles.tableCell, styles.tableColNum]}>{item.carbs.toFixed(1)}</Text>
                  <Text style={[styles.tableCell, styles.tableColNum]}>{item.fibre.toFixed(1)}</Text>
                  <Text style={[styles.tableCellCal, styles.tableColCal]}>{Math.round(item.calories)}</Text>
                </View>
              ))}

              {/* Units hint */}
              <Text style={styles.tableHint}>Values in grams (g) • Calories in Cal</Text>
            </View>
          )}

          {/* Micronutrients */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Micronutrient Analysis</Text>
            <StatusLegend />

            <Text style={styles.subCardTitle}>Vitamins</Text>
            <View style={{ marginTop: 8 }}>
              {VITAMINS.map(info => {
                const proratedGoal = activeTab === 'All' ? goalOf(info) : Math.max(1, Math.round(goalOf(info) * macroRatio));
                return (
                  <ProgressBar
                    key={info.id}
                    label={info.label}
                    current={(micros as any)[info.id] || 0}
                    goal={proratedGoal}
                    unit={info.unit}
                  />
                );
              })}
            </View>
            <Text style={styles.subCardTitle}>Minerals & Others</Text>
            <View style={{ marginTop: 8 }}>
              {MINERALS.map(info => {
                const proratedGoal = activeTab === 'All' ? goalOf(info) : Math.max(1, Math.round(goalOf(info) * macroRatio));
                return (
                  <ProgressBar
                    key={info.id}
                    label={info.label}
                    current={(micros as any)[info.id] || 0}
                    goal={proratedGoal}
                    unit={info.unit}
                    limit={info.id === 'sodium'}
                  />
                );
              })}
            </View>
          </View>
          <View style={{ height: 110 }} />
        </ScrollView>
      ) : (
        <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
          <View style={styles.periodTabsRow}>
            <View style={styles.periodTabs}>
              {([7, 30, 90] as const).map(p => (
                <TouchableOpacity
                  key={p}
                  style={[styles.periodTab, scorePeriod === p && styles.periodTabActive]}
                  onPress={() => setScorePeriod(p)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.periodTabText, scorePeriod === p && styles.periodTabTextActive]}>{p} days</Text>
                </TouchableOpacity>
              ))}
            </View>
            {/* Re-analyse on demand (no automatic 24h recalculation) */}
            <TouchableOpacity
              style={[styles.refreshBtn, aiLoading && { opacity: 0.6 }]}
              onPress={refreshHealthScore}
              disabled={aiLoading}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Recalculate health score"
            >
              {aiLoading
                ? <ActivityIndicator size="small" color={COLORS.primary} />
                : <Ionicons name="refresh" size={18} color={COLORS.primary} />}
            </TouchableOpacity>
          </View>
          {healthScores ? (
            <>
              <View style={styles.scoreCard}>
                <Text style={styles.scoreTitle}>Overall Health Score</Text>
                <View style={styles.scoreCircle}>
                  <Svg width={140} height={140} style={{ position: 'absolute' }}>
                    <Circle
                      cx="70"
                      cy="70"
                      r="62"
                      stroke={COLORS.surface3}
                      strokeWidth="12"
                      fill="none"
                    />
                    <Circle
                      cx="70"
                      cy="70"
                      r="62"
                      stroke={healthScores.overall > 70 ? COLORS.green : COLORS.primary}
                      strokeWidth="12"
                      fill="none"
                      strokeDasharray={`${2 * Math.PI * 62}`}
                      strokeDashoffset={`${2 * Math.PI * 62 * (1 - (healthScores.overall / 100))}`}
                      strokeLinecap="round"
                      transform="rotate(-90 70 70)"
                    />
                  </Svg>
                  <Text style={[styles.scoreNumber, { color: healthScores.overall > 70 ? COLORS.green : COLORS.primary }]}>
                    {healthScores.overall}
                  </Text>
                  <Text style={styles.scoreMax}>/ 100</Text>
                </View>
                <Text style={styles.scoreHint}>
                  {healthScores.daysWithData > 0
                    ? `Based on ${healthScores.daysWithData} of the last ${healthScores.period ?? scorePeriod} days logged`
                    : `No food logged in the last ${healthScores.period ?? scorePeriod} days`}
                </Text>
              </View>

              {healthScores.days.length > 0 && (
                <ScrollView
                  ref={entryStrip}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.entryStrip}
                  contentContainerStyle={styles.entryStripContent}
                >
                  {[
                    { key: null as string | null, label: 'Average', overall: healthScores.overall, sub: `${healthScores.daysWithData} day${healthScores.daysWithData === 1 ? '' : 's'}` },
                    ...healthScores.days.map(d => ({ key: d.key as string | null, label: d.label, overall: d.overall, sub: `${d.calories} cal` })),
                  ].map(e => {
                    const on = selectedEntry === e.key;
                    const tint = e.overall > 70 ? COLORS.green : COLORS.primary;
                    return (
                      <TouchableOpacity
                        key={e.key ?? 'avg'}
                        style={[styles.entryChip, on && styles.entryChipOn]}
                        onPress={() => setSelectedEntry(e.key)}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={`${e.label}: score ${e.overall}`}
                      >
                        <Text style={[styles.entryLabel, on && styles.entryLabelOn]} numberOfLines={1}>{e.label}</Text>
                        <Text style={[styles.entryScore, { color: tint }]}>{e.overall}</Text>
                        <View style={styles.entryBarBg}>
                          <View style={[styles.entryBarFill, { width: `${e.overall}%`, backgroundColor: tint }]} />
                        </View>
                        <Text style={styles.entrySub} numberOfLines={1}>{e.sub}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              {(() => {
                const entry = selectedEntry ? healthScores.days.find(d => d.key === selectedEntry) : null;
                const shown = entry ? entry.categoryScores : healthScores.categoryScores;
                return (
                  <>
              <Text style={[styles.cardTitle, { marginTop: 8 }]}>
                Body Focus Areas
                <Text style={styles.cardTitleSub}>{entry ? ` · ${entry.label}` : ` · ${healthScores.period}-day average`}</Text>
              </Text>
              <View style={styles.catGrid}>
                {shown.map((cat, i: number) => (
                  <View key={i} style={styles.catBox}>
                    <View style={styles.catIconRow}>
                      <View style={styles.catIconWrap}>
                        <Ionicons name={cat.icon as any} size={18} color={cat.score > 70 ? COLORS.green : COLORS.subtext} />
                      </View>
                      <Text style={[styles.catScore, { color: cat.score > 70 ? COLORS.green : COLORS.text }]}>{cat.score}%</Text>
                    </View>
                    <Text style={styles.catName}>{cat.name}</Text>
                    <View style={styles.catProgressBg}>
                      <View style={[styles.catProgressFill, { width: `${cat.score}%`, backgroundColor: cat.score > 70 ? COLORS.green : COLORS.primary }]} />
                    </View>
                  </View>
                ))}
              </View>
                  </>
                );
              })()}

              {aiLoading ? (
                <View style={styles.aiLoadingBox}>
                  <ActivityIndicator size="large" color={COLORS.primary} />
                  <Text style={styles.aiLoadingText}>AI assessing your health...</Text>
                </View>
              ) : aiSuggestions ? (
                <View style={styles.aiCard}>
                  <Text style={styles.aiCardTitle}>✨ AI Health Suggestions</Text>
                  {aiSuggestions.advice ? <Text style={styles.aiAdvice}>{aiSuggestions.advice}</Text> : null}

                  <View style={styles.aiSection}>
                    <Text style={styles.aiHeadingAdd}>Foods to add, by body area</Text>
                    {aiSuggestions.focus.map((f, i) => {
                      const cat = HEALTH_CATEGORIES.find(c => c.name.toLowerCase() === f.area.toLowerCase());
                      const score = healthScores.categoryScores.find(c => c.name === cat?.name)?.score;
                      return (
                        <View key={f.area + i} style={styles.focusBlock}>
                          <View style={styles.focusHead}>
                            <Ionicons name={(cat?.icon ?? 'ellipse-outline') as any} size={15} color={COLORS.primary} />
                            <Text style={styles.focusArea}>{f.area}</Text>
                            {score !== undefined && (
                              <Text style={[styles.focusScore, { color: score > 70 ? COLORS.green : COLORS.subtext }]}>{score}%</Text>
                            )}
                          </View>
                          {f.foods.map((food, j) => (
                            <View key={food.name + j} style={styles.aiListItem}>
                              <Text style={styles.aiBullet}>•</Text>
                              <Text style={styles.aiItemText}>
                                <Text style={styles.aiFood}>{food.name}</Text>
                                {food.why ? <Text style={styles.aiWhy}> — {food.why}</Text> : null}
                              </Text>
                            </View>
                          ))}
                        </View>
                      );
                    })}
                  </View>

                  <View style={styles.aiSection}>
                    <Text style={styles.aiHeadingAvoid}>Cut back on, from what you ate</Text>
                    {aiSuggestions.avoid.length === 0 ? (
                      <Text style={styles.aiEmpty}>Nothing you logged in this period stands out. Keep it up.</Text>
                    ) : aiSuggestions.avoid.map((a, i) => (
                      <View key={a.food + i} style={styles.aiListItem}>
                        <Text style={styles.aiBullet}>•</Text>
                        <Text style={styles.aiItemText}>
                          <Text style={styles.aiFood}>{a.food}</Text>
                          {a.why ? <Text style={styles.aiWhy}> — {a.why}</Text> : null}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}
              <View style={{ height: 110 }} />
            </>
          ) : (
            <ActivityIndicator size="large" color={COLORS.primary} style={{ marginTop: 40 }} />
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg, paddingTop: StatusBar.currentHeight ?? 0 },
  header: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 10,
    backgroundColor: COLORS.bg,
  },
  headerBorder: { height: 3 },
  headerLineLight: { height: 2, backgroundColor: 'rgba(149, 14, 219, 0.15)' },
  headerLineDark: { height: 1, backgroundColor: COLORS.primary },
  headerTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  headerDate: { fontSize: 13, fontWeight: '700', color: COLORS.primary, marginTop: 4 },

  // Tabs — modern pill style
  tabsScroll: { backgroundColor: COLORS.surface, borderBottomWidth: 1.5, borderBottomColor: COLORS.surface3, maxHeight: 68 },
  tabsContainer: { paddingHorizontal: 16, paddingVertical: 14, alignItems: 'center' },
  tab: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    marginRight: 10,
    justifyContent: 'center',
    alignItems: 'center'
  },
  tabActive: {
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.primary,
    paddingHorizontal: 15.5,
    paddingVertical: 7.5,
  },
  tabText: { fontSize: 13, color: COLORS.text, fontWeight: '600' },
  tabTextActive: { color: COLORS.primary, fontWeight: '700' },

  container: { flex: 1, padding: 16 },
  card: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 16, marginBottom: 16, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginBottom: 8 },
  legendRow: { flexDirection: 'row', gap: 14, marginBottom: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 11, color: COLORS.subtext, fontWeight: '600' },

  calRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  moodCircle: { width: 54, height: 54, borderRadius: 27, backgroundColor: COLORS.surface3, alignItems: 'center', justifyContent: 'center' },
  moodEmoji: { fontSize: 28 },
  calNumbers: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginBottom: 8 },
  progressBgFull: { height: 8, backgroundColor: COLORS.surface3, borderRadius: 4, overflow: 'hidden' },
  progressFillFull: { height: 8, borderRadius: 4 },
  calPctBig: { fontSize: 22, fontWeight: '800', marginLeft: 12 },
  calHint: { fontSize: 13, color: COLORS.subtext, lineHeight: 20 },

  progressRow: { marginBottom: 14 },
  progressLabelRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  progressLabel: { flex: 1, fontSize: 14, fontWeight: '600', color: COLORS.text },
  progressValues: { fontSize: 12, color: COLORS.subtext, marginRight: 8 },
  progressPct: { fontSize: 13, fontWeight: '700', minWidth: 40, textAlign: 'right' },
  progressBg: { height: 8, backgroundColor: COLORS.surface3, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4 },

  // Top Contributors — separate card with table layout
  topCard: {
    backgroundColor: COLORS.surface, borderRadius: 16, padding: 16, marginBottom: 16,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, elevation: 2,
  },
  tableHeader: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 10, paddingHorizontal: 4,
    borderBottomWidth: 1.5, borderBottomColor: COLORS.border,
    marginBottom: 2,
  },
  tableHeaderText: {
    fontSize: 11, fontWeight: '700', color: COLORS.subtext, textTransform: 'uppercase', letterSpacing: 0.3,
  },
  tableColNum: { width: 40, textAlign: 'right' },
  tableColCal: { width: 44, textAlign: 'right' },
  tableRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 10, paddingHorizontal: 4,
    borderBottomWidth: 1, borderBottomColor: COLORS.surface2,
  },
  tableRowAlt: { backgroundColor: COLORS.surface2 },
  tableRankWrap: {
    width: 24, height: 24, borderRadius: 12,
    backgroundColor: COLORS.lightPurple, alignItems: 'center', justifyContent: 'center', marginRight: 10
  },
  tableRankText: { fontSize: 11, fontWeight: '800', color: COLORS.primary },
  tableFoodName: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  tableFoodMeal: { fontSize: 10, color: COLORS.subtext, marginTop: 1 },
  tableCell: { fontSize: 12, fontWeight: '500', color: COLORS.text },
  tableCellCal: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  tableHint: { fontSize: 10, color: COLORS.subtext, marginTop: 10, textAlign: 'center' },
  subCardTitle: { fontSize: 14, fontWeight: '700', color: COLORS.subtext, marginTop: 12, marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 },

  scoreCard: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 24, marginBottom: 16, alignItems: 'center' },
  scoreTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginBottom: 16 },
  periodTabsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  refreshBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surface },
  periodTabs: { flexDirection: 'row', backgroundColor: COLORS.surface3, borderRadius: 12, padding: 3, gap: 2 },
  periodTab: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10 },
  periodTabActive: { backgroundColor: COLORS.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, elevation: 1 },
  periodTabText: { fontSize: 13, fontWeight: '600', color: COLORS.subtext },
  periodTabTextActive: { color: COLORS.primary, fontWeight: '700' },
  scoreCircle: { width: 140, height: 140, borderRadius: 70, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' },
  scoreNumber: { fontSize: 42, fontWeight: '800' },
  scoreMax: { fontSize: 20, fontWeight: '700', color: COLORS.subtext, marginTop: 14, marginLeft: 2 },
  scoreHint: { fontSize: 13, color: COLORS.subtext, marginTop: 16 },
  cardTitleSub: { fontSize: 13, fontWeight: '600', color: COLORS.subtext },

  // One chip per logged day (plus the period average), scrolled sideways.
  entryStrip: { marginHorizontal: -16, marginBottom: 12 },
  entryStripContent: { paddingHorizontal: 16, gap: 8 },
  entryChip: {
    width: 92, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 14,
    backgroundColor: COLORS.surface, borderWidth: 1.5, borderColor: 'transparent',
  },
  entryChipOn: { borderColor: COLORS.primary, backgroundColor: COLORS.surface2 },
  entryLabel: { fontSize: 11, fontWeight: '600', color: COLORS.subtext },
  entryLabelOn: { color: COLORS.primary },
  entryScore: { fontSize: 20, fontWeight: '800', marginTop: 2 },
  entryBarBg: { height: 4, borderRadius: 2, backgroundColor: COLORS.surface3, marginTop: 6, overflow: 'hidden' },
  entryBarFill: { height: '100%', borderRadius: 2 },
  entrySub: { fontSize: 10, color: COLORS.muted, marginTop: 6 },

  catGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 16 },
  catBox: { width: '48%', backgroundColor: COLORS.surface, borderRadius: 16, padding: 14, marginBottom: 12 },
  catIconRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  catIconWrap: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: COLORS.surface,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 6, elevation: 0,
    borderWidth: 1, borderColor: COLORS.borderLight,
  },
  catIcon: { fontSize: 22 },
  catScore: { fontSize: 16, fontWeight: '700' },
  catName: { fontSize: 13, fontWeight: '600', color: COLORS.text, marginBottom: 8 },
  catProgressBg: { height: 6, backgroundColor: COLORS.surface3, borderRadius: 3, overflow: 'hidden' },
  catProgressFill: { height: 6, borderRadius: 3 },

  aiLoadingBox: { alignItems: 'center', padding: 30, backgroundColor: COLORS.surface, borderRadius: 16 },
  aiLoadingText: { fontSize: 14, color: COLORS.subtext, marginTop: 12, fontWeight: '500' },

  aiCard: { backgroundColor: COLORS.surface2, borderRadius: 16, padding: 20, borderWidth: 1, borderColor: COLORS.surface3 },
  aiCardTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text, marginBottom: 10 },
  aiAdvice: { fontSize: 14, color: COLORS.slate, lineHeight: 22, fontStyle: 'italic', marginBottom: 16 },
  aiSection: { marginBottom: 12 },
  aiHeadingAdd: { fontSize: 14, fontWeight: '700', color: COLORS.green, marginBottom: 6 },
  aiHeadingAvoid: { fontSize: 14, fontWeight: '700', color: COLORS.danger, marginBottom: 6 },
  aiListItem: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 4 },
  aiBullet: { fontSize: 15, color: COLORS.subtext, marginRight: 6, lineHeight: 20 },
  aiItemText: { fontSize: 14, color: COLORS.slate, lineHeight: 20, flex: 1 },
  aiFood: { fontWeight: '700', color: COLORS.text },
  aiWhy: { color: COLORS.subtext },
  aiEmpty: { fontSize: 13, color: COLORS.subtext, lineHeight: 19 },
  focusBlock: { marginTop: 8 },
  focusHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  focusArea: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  focusScore: { fontSize: 12, fontWeight: '700', marginLeft: 'auto' },
}));
