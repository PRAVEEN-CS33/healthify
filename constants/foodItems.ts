/**
 * Turning an AI food answer into a MealItem: portion-weight estimates and the
 * g/ml measure. Shared by the food search screen and the voice quick log.
 */
export const WEIGHT_UNIT = /^(g|gm|gms|gram|grams|ml|millilit(er|re)s?)$/i;
/** Rough per-unit weights, used only when the model didn't give grams. */
export const UNIT_GRAMS: Record<string, number> = {
  piece: 50, pieces: 50, pc: 50, pcs: 50, slice: 30, slices: 30, small: 80, medium: 120, large: 180,
  cup: 200, cups: 200, bowl: 200, bowls: 200, katori: 150, glass: 250, glasses: 250, mug: 300,
  plate: 300, plates: 300, serving: 150, servings: 150, portion: 150, scoop: 60, handful: 30,
  tbsp: 15, tablespoon: 15, tsp: 5, teaspoon: 5, egg: 50, eggs: 50,
};
export const estimateGrams = (quantity: number, unit: string): number => {
  const u = (unit || '').trim().toLowerCase();
  if (WEIGHT_UNIT.test(u)) return Math.round(quantity);
  const per = UNIT_GRAMS[u] ?? UNIT_GRAMS[u.replace(/s$/, '')] ?? 100;
  return Math.max(1, Math.round(quantity * per));
};
export const isWeightUnit = (unit: string) => WEIGHT_UNIT.test((unit || '').trim());
export const LIQUID_UNIT = /^(ml|millilit(er|re)s?|l|litres?|liters?|glass(es)?|mug|cups?|shot|bottle|can)$/i;
export const LIQUID_NAME = /\b(lassi|juice|milk|tea|chai|coffee|latte|cappuccino|water|soup|rasam|shake|smoothie|buttermilk|chaas|beer|wine|whisky|vodka|cola|soda|drink|sharbat|kombucha|broth|coconut water|lemonade|squash|kefir|yogurt drink|horlicks|bournvita|boost)\b/i;
/** Which measure to edit in: the model's answer, else a unit/name heuristic. */
export const measureOf = (it: any): 'g' | 'ml' => {
  if (it?.measure === 'ml' || it?.measure === 'g') return it.measure;
  const unit = String(it?.unit || '').trim();
  if (/^(ml|millilit(er|re)s?|l|litres?|liters?)$/i.test(unit)) return 'ml';
  if (WEIGHT_UNIT.test(unit)) return 'g';
  return LIQUID_UNIT.test(unit) || LIQUID_NAME.test(String(it?.name || '')) ? 'ml' : 'g';
};

export interface FoodItemInput {
  name: string;
  quantity: number;
  unit: string;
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
}

/** One item from `analyzeBulkFood` → the shape stored in a meal (no id yet). */
export const aiItemToFood = (it: any): FoodItemInput => {
  const quantity = Number(it?.quantity) || 1;
  const unit = it?.unit || 'serving';
  return {
    name: it?.name || 'Food', quantity, unit,
    grams: Math.round(Number(it?.grams)) || estimateGrams(quantity, unit),
    measure: measureOf(it),
    calories: Math.round(Number(it?.calories) || 0), protein: Math.round(Number(it?.protein) || 0),
    carbs: Math.round(Number(it?.carbs) || 0), fats: Math.round(Number(it?.fats) || 0), fibre: Math.round(Number(it?.fibre) || 0),
    micros: it?.micros, suggestions: it?.suggestions, healthScore: it?.healthScore, notes: it?.notes,
  };
};
