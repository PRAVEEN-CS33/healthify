import type { GoalPlan } from '@/constants/goalPlan';
import { calcMealMacros, distributeMealBudgets } from '@/constants/mealMacros';
import { DEFAULT_MICRO_GOALS, microGoalsFor } from '@/constants/microGoals';
import { refreshQuickLogWidget } from '@/widgets/updateWidget';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, ReactNode, useContext, useEffect, useRef, useState } from 'react';

interface MealItem {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  /** Weight of this portion in grams (ml for drinks); the editable measure. */
  grams?: number;
  /** 'ml' for liquids, 'g' otherwise. */
  measure?: 'g' | 'ml';
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fibre: number;
  micros?: Record<string, number>;
  suggestions?: string[];
  healthScore?: number;
  notes?: string;
  image?: string | null;
}

interface MealData {
  budget: number;
  items: MealItem[];
}

interface DayData {
  meals: Record<string, MealData>;
  water: number;
  steps: number;
  workout: number;
  weight: number | null;
  sleep: number;
  date: string;
}

interface StreakData {
  currentStreak: number;
  longestStreak: number;
  activeDays: string[];
  weekTotal: number;
  monthTotal: number;
  yearTotal: number;
}

export interface GoalsType {
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fibre: number;
  water: number;
  steps: number;
  workout: number;
  sleep: number;
  weightGoal?: number;
}

export interface MealConfig {
  name: string;
  enabled: boolean;
  budget: number;
  time: string;
  emoji: string;
  /** true for meals the user added themselves (can be deleted) */
  custom?: boolean;
}

export interface FoodPreferences {
  dietType: 'any' | 'vegetarian' | 'vegan' | 'eggetarian' | 'pescatarian';
  allergies: string[];
  favoriteFoods: string[];
  dislikedFoods: string[];
  cuisinePrefs: string[];
}

interface AppContextType {
  todayData: DayData;
  weekData: Record<string, DayData>;
  streakData: StreakData;
  DAILY_GOALS: GoalsType;
  /** The saved goal plan every daily target is derived from, or null before setup. */
  goalPlan: GoalPlan | null;
  /** Daily micronutrient targets (from the plan's sex and age once set). */
  microGoals: Record<string, number>;
  mealConfigs: MealConfig[];
  foodPreferences: FoodPreferences;
  profileName: string;
  profileImage: string | null;
  selectedDate: Date;
  setSelectedDate: (date: Date) => void;
  getDateData: (date: Date) => DayData;
  /** Current calorie budget for a meal, from meal settings (source of truth). */
  getMealBudget: (mealName: string) => number;
  getTotalCalories: (data?: DayData) => number;
  getTotalMacros: (data?: DayData) => Record<string, number>;
  getTotalMicros: (data?: DayData) => Record<string, number>;
  addFoodToMeal: (mealName: string, foodItem: Omit<MealItem, 'id'>) => void;
  /** Adds items to a meal (today's day being viewed unless `date` is given) and returns their new ids. */
  addMultipleFoodsToMeal: (mealName: string, items: Omit<MealItem, 'id'>[], date?: Date) => string[];
  updateFoodInMeal: (mealName: string, itemId: string, updatedItem: Partial<MealItem>) => void;
  removeFoodFromMeal: (mealName: string, itemId: string, date?: Date) => void;
  updateTracker: (key: string, value: any, date?: Date) => void;
  /** Records a weigh-in: adds it to the weight history (one entry per log) and sets that day's weight. */
  logWeight: (weight: number, date?: Date, opts?: { skipIfSame?: boolean }) => Promise<void>;
  updateGoals: (newGoals: Partial<GoalsType>) => void;
  /** Save a plan: sets calorie, macro, workout and weight goals, meal split and weight baseline together. */
  applyGoalPlan: (plan: GoalPlan) => Promise<void>;
  updateMealConfigs: (configs: MealConfig[]) => void;
  updateFoodPreferences: (prefs: Partial<FoodPreferences>) => void;
  updateProfile: (name: string, image: string | null) => void;
}

const DEFAULT_GOALS: GoalsType = {
  calories: 1800,
  protein: 90,
  carbs: 225,
  fats: 60,
  fibre: 25,
  water: 10,
  steps: 10000,
  workout: 365,
  sleep: 8,
};

const DEFAULT_MEAL_CONFIGS: MealConfig[] = [
  { name: 'Breakfast', enabled: true, budget: 400, time: '8:00 AM', emoji: '🌅' },
  { name: 'Morning Snack', enabled: true, budget: 200, time: '10:30 AM', emoji: '🍎' },
  { name: 'Lunch', enabled: true, budget: 500, time: '1:00 PM', emoji: '☀️' },
  { name: 'Evening Snack', enabled: true, budget: 200, time: '4:30 PM', emoji: '🍪' },
  { name: 'Dinner', enabled: true, budget: 500, time: '8:00 PM', emoji: '🌙' },
];

const DEFAULT_FOOD_PREFS: FoodPreferences = {
  dietType: 'any',
  allergies: [],
  favoriteFoods: [],
  dislikedFoods: [],
  cuisinePrefs: [],
};

// Keep backward compat export
export const DAILY_GOALS = DEFAULT_GOALS;

const getMealDefaults = (configs?: MealConfig[]): Record<string, MealData> => {
  const c = configs || DEFAULT_MEAL_CONFIGS;
  const result: Record<string, MealData> = {};
  c.filter(m => m.enabled).forEach(m => {
    result[m.name] = { budget: m.budget, items: [] };
  });
  return result;
};

const getInitialDayData = (): DayData => ({
  meals: getMealDefaults(),
  water: 0, steps: 0, workout: 0, weight: null, sleep: 0,
  date: new Date().toDateString(),
});

const AppContext = createContext<AppContextType | null>(null);

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const [todayData, setTodayData] = useState<DayData>(getInitialDayData());
  const [weekData, setWeekData] = useState<Record<string, DayData>>({});
  const [goals, setGoals] = useState<GoalsType>(DEFAULT_GOALS);
  const [goalPlan, setGoalPlan] = useState<GoalPlan | null>(null);
  const [mealConfigs, setMealConfigs] = useState<MealConfig[]>(DEFAULT_MEAL_CONFIGS);
  const [foodPreferences, setFoodPreferences] = useState<FoodPreferences>(DEFAULT_FOOD_PREFS);
  const [profileName, setProfileName] = useState<string>('Hero');
  const [profileImage, setProfileImage] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [streakData, setStreakData] = useState<StreakData>({
    currentStreak: 0, longestStreak: 0, activeDays: [],
    weekTotal: 0, monthTotal: 0, yearTotal: 0,
  });

  const getTodayKey = () => new Date().toDateString();

  const isSameDay = (a: Date, b: Date) =>
    a.getDate() === b.getDate() && a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();

  // Latest written data per day, updated synchronously on save. React state
  // follows asynchronously, so two mutations in the same tick (e.g. "remove
  // from Lunch" then "add to Dinner") would otherwise both start from the
  // same stale snapshot and the second would wipe out the first.
  const latestRef = useRef<Record<string, DayData>>({});

  const getDateData = (date: Date): DayData => {
    const key = date.toDateString();
    const pending = latestRef.current[key];
    if (pending) return pending;
    const isToday = isSameDay(date, new Date());
    if (isToday) return todayData;
    return weekData[key] ?? getInitialDayData();
  };

  const getMealBudget = (mealName: string) =>
    mealConfigs.find(m => m.name === mealName)?.budget ?? 0;

  const getTotalCalories = (data = todayData) =>
    Object.values(data.meals).reduce((total, meal) =>
      total + meal.items.reduce((sum, item) => sum + (item.calories || 0), 0), 0);

  const getTotalMacros = (data = todayData) => {
    const totals = { protein: 0, carbs: 0, fats: 0, fibre: 0 };
    Object.values(data.meals).forEach(meal =>
      meal.items.forEach(item => {
        totals.protein += item.protein || 0;
        totals.carbs += item.carbs || 0;
        totals.fats += item.fats || 0;
        totals.fibre += item.fibre || 0;
      })
    );
    return totals;
  };

  const getTotalMicros = (data = todayData) => {
    const totals: Record<string, number> = {};
    Object.values(data.meals).forEach(meal =>
      meal.items.forEach(item => {
        if (item.micros) {
          Object.entries(item.micros).forEach(([k, v]) => {
            totals[k] = (totals[k] || 0) + (v as number);
          });
        }
      })
    );
    return totals;
  };

  const saveDataForDate = async (date: Date, data: DayData) => {
    const isToday = isSameDay(date, new Date());
    const key = date.toDateString();
    latestRef.current[key] = data; // visible to the next mutation immediately
    try {
      if (isToday) setTodayData(prev => ({ ...prev, ...data }));
      else setWeekData(prev => ({ ...prev, [key]: data }));
      await AsyncStorage.setItem(`day_${key}`, JSON.stringify(data));
      if (isToday) refreshQuickLogWidget();
      // Streaks depend on which days have food, so any day's change can move them.
      await updateStreaks(key, data);
    } catch (e) {
      console.error('[AppContext] Failed to save data', e);
    }
  };

  const addFoodToMeal = (mealName: string, foodItem: Omit<MealItem, 'id'>) => {
    addMultipleFoodsToMeal(mealName, [foodItem]);
  };

  const addMultipleFoodsToMeal = (mealName: string, items: Omit<MealItem, 'id'>[], date: Date = selectedDate) => {
    const currentData = getDateData(date);
    const budget = currentData.meals[mealName]?.budget || mealConfigs.find(m => m.name === mealName)?.budget || 0;
    const mealData = currentData.meals[mealName] || { budget, items: [] };

    const newItems = items.map((item, idx) => ({
      ...item,
      id: (Date.now() + idx).toString()
    }));

    const updated = {
      ...currentData,
      meals: {
        ...currentData.meals,
        [mealName]: {
          ...mealData,
          items: [...mealData.items, ...newItems],
        },
      },
    };
    saveDataForDate(date, updated);
    return newItems.map(i => i.id);
  };

  const updateFoodInMeal = (mealName: string, itemId: string, updatedItem: Partial<MealItem>) => {
    const date = selectedDate;
    const currentData = getDateData(date);
    if (!currentData.meals[mealName]) return;

    const updated = {
      ...currentData,
      meals: {
        ...currentData.meals,
        [mealName]: {
          ...currentData.meals[mealName],
          items: currentData.meals[mealName].items.map(i =>
            String(i.id) === String(itemId) ? { ...i, ...updatedItem } : i
          ),
        },
      },
    };
    saveDataForDate(date, updated);
  };

  const removeFoodFromMeal = (mealName: string, itemId: string, date: Date = selectedDate) => {
    const currentData = getDateData(date);
    if (!currentData || !currentData.meals || !currentData.meals[mealName]) {
      console.warn(`[AppContext] Meal ${mealName} not found for removal`);
      return;
    }

    console.log(`[AppContext] Removing item ${itemId} from ${mealName} on ${date.toDateString()}`);

    const updated = {
      ...currentData,
      meals: {
        ...currentData.meals,
        [mealName]: {
          ...currentData.meals[mealName],
          items: currentData.meals[mealName].items.filter(i => String(i.id) !== String(itemId)),
        },
      },
    };
    saveDataForDate(date, updated);
  };

  // `date` defaults to the day being viewed; pass one explicitly when the value
  // belongs to a specific day (e.g. a workout logged "now" while viewing the past).
  const updateTracker = (key: string, value: any, date: Date = selectedDate) => {
    const currentData = getDateData(date);
    const updated = { ...currentData, [key]: value };
    saveDataForDate(date, updated);
  };

  const logWeight = async (weight: number, date: Date = new Date(), opts?: { skipIfSame?: boolean }) => {
    const dayKey = date.toDateString();
    if (opts?.skipIfSame && getDateData(date).weight === weight) return;
    try {
      const stored = await AsyncStorage.getItem('@weight_logs');
      const logs: { date: string; at?: string; weight: number }[] = stored ? JSON.parse(stored) : [];
      // Today's log carries the current time; a past day is placed at noon.
      const at = isSameDay(date, new Date())
        ? new Date().toISOString()
        : new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12).toISOString();
      logs.push({ date: dayKey, at, weight });
      await AsyncStorage.setItem('@weight_logs', JSON.stringify(logs));
    } catch { /* the day's weight below is still saved */ }
    updateTracker('weight', weight, date);
  };

  const persistMealConfigs = (configs: MealConfig[]) => {
    setMealConfigs(configs);
    AsyncStorage.setItem('meal_configs', JSON.stringify(configs)).catch(() => { });
  };

  const updateGoals = async (newGoals: Partial<GoalsType>) => {
    let updated: GoalsType = { ...goals, ...newGoals };

    const caloriesChanged = newGoals.calories !== undefined && newGoals.calories !== goals.calories;
    const macrosProvided = ['protein', 'carbs', 'fats', 'fibre'].some(k => (newGoals as any)[k] !== undefined);

    if (caloriesChanged && !macrosProvided) {
      const newCal = newGoals.calories!;
      if (goals.calories > 0) {
        // Keep the user's macro split: scale each macro by the calorie ratio.
        const r = newCal / goals.calories;
        updated = {
          ...updated,
          protein: Math.round(goals.protein * r),
          carbs: Math.round(goals.carbs * r),
          fats: Math.round(goals.fats * r),
          fibre: Math.round(goals.fibre * r),
        };
      } else {
        const m = calcMealMacros(newCal);
        updated = { ...updated, protein: m.protein, carbs: m.carbs, fats: m.fats, fibre: m.fibre };
      }
      // Meal budgets keep their share and are re-summed to the new total.
      persistMealConfigs(distributeMealBudgets(newCal, mealConfigs));
    }

    setGoals(updated);
    await AsyncStorage.setItem('daily_goals', JSON.stringify(updated)).catch(() => { });
    refreshQuickLogWidget();
  };

  const applyGoalPlan = async (plan: GoalPlan) => {
    const updated: GoalsType = {
      ...goals,
      calories: plan.calories,
      protein: plan.protein,
      carbs: plan.carbs,
      fats: plan.fats,
      fibre: plan.fibre,
      workout: plan.workout,
      weightGoal: plan.goal === 'maintain' ? undefined : plan.targetWeightKg,
    };
    setGoals(updated);
    setGoalPlan(plan);
    // Meals keep their share of the day and are re-summed to the new budget.
    persistMealConfigs(distributeMealBudgets(plan.calories, mealConfigs));
    // The weight entered in the plan is today's weight and the tracker's baseline.
    await logWeight(plan.weightKg, new Date(), { skipIfSame: true });
    try {
      await AsyncStorage.setItem('daily_goals', JSON.stringify(updated));
      await AsyncStorage.setItem('goal_plan', JSON.stringify(plan));
      refreshQuickLogWidget();
      if (plan.goal === 'maintain') {
        await AsyncStorage.removeItem('@weight_goal_config');
      } else {
        await AsyncStorage.setItem('@weight_goal_config', JSON.stringify({
          target: plan.targetWeightKg,
          weeklyRate: plan.effectiveRateKg,
          startWeight: plan.weightKg,
          startDate: plan.createdAt,
          reachedAt: null,
        }));
      }
    } catch (e) {
      console.error('[AppContext] Failed to save goal plan', e);
    }
  };

  const updateMealConfigs = async (configs: MealConfig[]) => {
    // Respect the budgets as given when they already add up to the daily goal;
    // otherwise scale them proportionally so the meals always sum to the goal.
    const enabledTotal = configs.filter(m => m.enabled).reduce((s, m) => s + (m.budget || 0), 0);
    const synced = enabledTotal === goals.calories ? configs : distributeMealBudgets(goals.calories, configs);
    persistMealConfigs(synced);
  };

  const updateFoodPreferences = async (prefs: Partial<FoodPreferences>) => {
    setFoodPreferences(prev => {
      const updated = { ...prev, ...prefs };
      AsyncStorage.setItem('food_preferences', JSON.stringify(updated)).catch(() => { });
      return updated;
    });
  };

  const updateProfile = async (name: string, image: string | null) => {
    setProfileName(name);
    setProfileImage(image);
    await AsyncStorage.setItem('@profile_name', name);
    if (image) await AsyncStorage.setItem('@profile_image', image);
    else await AsyncStorage.removeItem('@profile_image');
  };

  const loadWeekData = async () => {
    const days: Record<string, DayData> = {};
    // Load 30 days to support arbitrary date navigation
    for (let i = 0; i < 30; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toDateString();
      try {
        const stored = await AsyncStorage.getItem(`day_${key}`);
        if (stored) days[key] = JSON.parse(stored);
      } catch (e) { /* skip */ }
    }
    setWeekData(days);
  };

  // Recompute streaks after `dayKey` changed. A day counts as active when it has
  // food logged; it is added or removed accordingly (so logging a past day, or
  // deleting the only item of a day, is reflected too).
  const updateStreaks = async (dayKey: string, data: DayData) => {
    try {
      const hasData = getTotalCalories(data) > 0;
      const raw = await AsyncStorage.getItem('streaks');
      const streaks = raw ? JSON.parse(raw) : { activeDays: [] };
      const active = new Set<string>(Array.isArray(streaks.activeDays) ? streaks.activeDays : []);
      if (hasData) active.add(dayKey); else active.delete(dayKey);
      const activeDays = Array.from(active);

      // Current streak: consecutive active days ending today, or ending
      // yesterday if today isn't logged yet (the streak isn't broken until
      // the day is over).
      const countBack = (from: Date) => {
        let n = 0;
        const d = new Date(from);
        while (active.has(d.toDateString())) { n++; d.setDate(d.getDate() - 1); }
        return n;
      };
      const todayD = new Date();
      const yesterdayD = new Date(); yesterdayD.setDate(todayD.getDate() - 1);
      const current = active.has(todayD.toDateString()) ? countBack(todayD) : countBack(yesterdayD);

      // Longest streak: longest run of consecutive days anywhere in the history.
      const sorted = activeDays.map(k => new Date(k).getTime()).filter(t => !isNaN(t)).sort((a, b) => a - b);
      let longest = 0, run = 0, prev: number | null = null;
      for (const t of sorted) {
        run = prev !== null && Math.round((t - prev) / 86400000) === 1 ? run + 1 : 1;
        longest = Math.max(longest, run);
        prev = t;
      }

      const now = new Date();
      const weekStart = new Date(now); weekStart.setDate(now.getDate() - 7);
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const yearStart = new Date(now.getFullYear(), 0, 1);

      const newData: StreakData = {
        currentStreak: current,
        longestStreak: Math.max(longest, current),
        activeDays,
        weekTotal: activeDays.filter(d => new Date(d) >= weekStart).length,
        monthTotal: activeDays.filter(d => new Date(d) >= monthStart).length,
        yearTotal: activeDays.filter(d => new Date(d) >= yearStart).length,
      };
      setStreakData(newData);
      await AsyncStorage.setItem('streaks', JSON.stringify(newData));
    } catch (e) { }
  };

  useEffect(() => {
    const init = async () => {
      try {
        const stored = await AsyncStorage.getItem(`day_${getTodayKey()}`);
        if (stored) setTodayData(JSON.parse(stored));
        const storedStreaks = await AsyncStorage.getItem('streaks');
        if (storedStreaks) setStreakData(JSON.parse(storedStreaks));
        const storedGoals = await AsyncStorage.getItem('daily_goals');
        const loadedGoals: GoalsType = storedGoals ? { ...DEFAULT_GOALS, ...JSON.parse(storedGoals) } : DEFAULT_GOALS;
        setGoals(loadedGoals);
        const storedMeals = await AsyncStorage.getItem('meal_configs');
        if (storedMeals) {
          // Reconcile data saved by older versions: meal budgets must sum to the calorie goal.
          const loadedMeals: MealConfig[] = JSON.parse(storedMeals);
          const total = loadedMeals.filter(m => m.enabled).reduce((s, m) => s + (m.budget || 0), 0);
          const reconciled = total === loadedGoals.calories ? loadedMeals : distributeMealBudgets(loadedGoals.calories, loadedMeals);
          setMealConfigs(reconciled);
          if (reconciled !== loadedMeals) {
            AsyncStorage.setItem('meal_configs', JSON.stringify(reconciled)).catch(() => { });
          }
        } else if (loadedGoals.calories !== DEFAULT_GOALS.calories) {
          setMealConfigs(distributeMealBudgets(loadedGoals.calories, DEFAULT_MEAL_CONFIGS));
        }
        const storedPlan = await AsyncStorage.getItem('goal_plan');
        if (storedPlan) setGoalPlan(JSON.parse(storedPlan));
        const storedPrefs = await AsyncStorage.getItem('food_preferences');
        if (storedPrefs) setFoodPreferences(JSON.parse(storedPrefs));
        const storedName = await AsyncStorage.getItem('@profile_name');
        if (storedName) setProfileName(storedName);
        const storedImg = await AsyncStorage.getItem('@profile_image');
        if (storedImg) setProfileImage(storedImg);
      } catch (e) { }
    };
    init();
    loadWeekData();
    refreshQuickLogWidget();
  }, []);

  const microGoals = goalPlan ? microGoalsFor(goalPlan.sex, goalPlan.age) : DEFAULT_MICRO_GOALS;

  return (
    <AppContext.Provider value={{
      todayData, weekData, streakData, DAILY_GOALS: goals,
      goalPlan, microGoals,
      mealConfigs, foodPreferences,
      profileName, profileImage,
      selectedDate, setSelectedDate, getDateData, getMealBudget,
      getTotalCalories, getTotalMacros, getTotalMicros,
      addFoodToMeal, addMultipleFoodsToMeal, updateFoodInMeal, removeFoodFromMeal, updateTracker, logWeight, updateGoals,
      updateMealConfigs, updateFoodPreferences, updateProfile, applyGoalPlan,
    }}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
};
