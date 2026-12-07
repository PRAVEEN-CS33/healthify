export interface MealMacros {
    calories: number;
    protein: number;   // grams
    carbs: number;     // grams
    fats: number;       // grams
    fibre: number;     // grams
}

// Macro ratios — can be overridden per user goal
export interface MacroRatios {
    proteinRatio: number;  // default 0.20
    carbsRatio: number;    // default 0.50
    fatRatio: number;      // default 0.30
    fibreRatio: number;    // default 0.07
}

export const DEFAULT_RATIOS: MacroRatios = {
    proteinRatio: 0.20,
    carbsRatio: 0.50,
    fatRatio: 0.30,
    fibreRatio: 0.07,
};

// Goal-based ratio presets
export const MACRO_PRESETS: Record<string, MacroRatios> = {
    balanced: {
        proteinRatio: 0.20,
        carbsRatio: 0.50,
        fatRatio: 0.30,
        fibreRatio: 0.07,
    },
    muscle_gain: {
        proteinRatio: 0.30,  // higher protein
        carbsRatio: 0.45,
        fatRatio: 0.25,
        fibreRatio: 0.07,
    },
    fat_loss: {
        proteinRatio: 0.35,  // high protein, low carb
        carbsRatio: 0.30,
        fatRatio: 0.35,
        fibreRatio: 0.10,  // more fibre = more satiety
    },
    keto: {
        proteinRatio: 0.20,
        carbsRatio: 0.05,  // very low carb
        fatRatio: 0.75,  // high fat
        fibreRatio: 0.05,
    },
    high_carb: {           // endurance athletes
        proteinRatio: 0.15,
        carbsRatio: 0.60,
        fatRatio: 0.25,
        fibreRatio: 0.08,
    },
};

// CAL PER GRAM constants
export const CAL_PER_PROTEIN = 4;
export const CAL_PER_CARBS = 4;
export const CAL_PER_FAT = 9;

// Fibre is not part of the calorie split (protein + carbs + fat already sum to
// 100%). Dietary guidance is ~14 g of fibre per 1000 kcal, so we derive it from
// the calorie total directly instead of taking a share of calories.
const FIBRE_G_PER_1000_KCAL = 14;

// ── Main formula ──────────────────────────────────────────────────────────────
export const calcMealMacros = (
    mealCalories: number,
    ratios: MacroRatios = DEFAULT_RATIOS,
): MealMacros => {
    const protein = Math.round((mealCalories * ratios.proteinRatio) / CAL_PER_PROTEIN);
    const carbs = Math.round((mealCalories * ratios.carbsRatio) / CAL_PER_CARBS);
    const fats = Math.round((mealCalories * ratios.fatRatio) / CAL_PER_FAT);
    const fibre = Math.round((mealCalories / 1000) * FIBRE_G_PER_1000_KCAL);

    return { calories: mealCalories, protein, carbs, fats, fibre };
};

// Calories implied by a set of macro gram targets (fibre excluded).
export const caloriesFromMacros = (m: { protein: number; carbs: number; fats: number }) =>
    Math.round(m.protein * CAL_PER_PROTEIN + m.carbs * CAL_PER_CARBS + m.fats * CAL_PER_FAT);

// ── Meal budget distribution ──────────────────────────────────────────────────
// Default relative weights for the built-in meals (4:2:5:2:5 → 1800 = 400/200/500/200/500).
export const DEFAULT_MEAL_WEIGHTS: Record<string, number> = {
    'Breakfast': 4,
    'Morning Snack': 2,
    'Lunch': 5,
    'Evening Snack': 2,
    'Dinner': 5,
};

/**
 * Scale the enabled meals' budgets so they sum exactly to `totalCal`.
 * Each meal keeps its current share (its existing budget is used as its weight),
 * so a user-set split survives a calorie change. Meals with no budget yet fall
 * back to the default weight for their name, or 1 for a custom meal.
 * Rounding remainder is put on the largest meal so the total is exact.
 */
export const distributeMealBudgets = <T extends { name: string; enabled: boolean; budget: number }>(
    totalCal: number,
    configs: T[],
): T[] => {
    const enabled = configs.filter(m => m.enabled);
    if (enabled.length === 0 || totalCal <= 0) return configs;

    // Weights must be on one scale. When some meals already have budgets, a
    // meal without one (e.g. a just-added custom meal) takes the average of the
    // existing budgets so it gets a typical meal's share rather than ~0.
    const withBudget = enabled.filter(m => m.budget > 0);
    const avgBudget = withBudget.length
        ? withBudget.reduce((s, m) => s + m.budget, 0) / withBudget.length
        : 0;
    const weightOf = (m: T) => {
        if (m.budget > 0) return m.budget;
        if (withBudget.length) return avgBudget;
        return DEFAULT_MEAL_WEIGHTS[m.name] ?? 1;
    };
    const totalWeight = enabled.reduce((s, m) => s + weightOf(m), 0);

    const budgets = new Map<string, number>();
    enabled.forEach(m => budgets.set(m.name, Math.round((totalCal * weightOf(m)) / totalWeight)));

    const sum = Array.from(budgets.values()).reduce((a, b) => a + b, 0);
    const diff = totalCal - sum;
    if (diff !== 0) {
        const largest = enabled.reduce((a, b) => (weightOf(b) > weightOf(a) ? b : a));
        budgets.set(largest.name, (budgets.get(largest.name) || 0) + diff);
    }

    return configs.map(m => (m.enabled ? { ...m, budget: budgets.get(m.name)! } : m));
};

// ── Generate full meal plan macros ────────────────────────────────────────────
export const calcMealPlanMacros = (
    meals: Record<string, { budget: number }>,
    ratios: MacroRatios = DEFAULT_RATIOS,
): Record<string, MealMacros> => {
    return Object.fromEntries(
        Object.entries(meals).map(([name, meal]) => [
            name,
            calcMealMacros(meal.budget, ratios),
        ])
    );
};

// ── Verify totals add up correctly ────────────────────────────────────────────
export const verifyMacroTotals = (meals: Record<string, MealMacros>) => {
    const totals = Object.values(meals).reduce(
        (acc, meal) => ({
            calories: acc.calories + meal.calories,
            protein: acc.protein + meal.protein,
            carbs: acc.carbs + meal.carbs,
            fats: acc.fats + meal.fats,
            fibre: acc.fibre + meal.fibre,
        }),
        { calories: 0, protein: 0, carbs: 0, fats: 0, fibre: 0 }
    );

    // Verify cal count
    const calFromMacros =
        totals.protein * CAL_PER_PROTEIN +
        totals.carbs * CAL_PER_CARBS +
        totals.fats * CAL_PER_FAT;

    return { totals, calFromMacros, isValid: Math.abs(calFromMacros - totals.calories) < 10 };
};
