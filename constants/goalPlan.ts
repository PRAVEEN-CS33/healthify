/**
 * Goal plan: every daily target in the app is derived from one set of answers
 * (sex, age, height, weight, daily activity, goal and pace), so calories,
 * macros, micros, workout and weight goals always agree with each other.
 *
 * Energy model
 *   BMR          Mifflin-St Jeor equation.
 *   Maintenance  BMR × activity factor for life *outside* workouts.
 *   Workout      a separate daily burn goal, scaled to body weight and goal.
 *   Food budget  maintenance + workout ± the daily change needed for the pace
 *                (7700 kcal ≈ 1 kg of body weight).
 * Hitting both the food budget and the workout goal therefore moves weight at
 * the chosen pace.
 */

export type Sex = 'male' | 'female';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active';
export type GoalType = 'lose' | 'maintain' | 'gain';

export interface PlanInput {
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  activity: Activity;
  goal: GoalType;
  /** Required for lose/gain; equals weightKg for maintain. */
  targetWeightKg?: number;
  /** kg per week; required for lose/gain. */
  weeklyRateKg?: number;
}

export interface PlanResult {
  bmr: number;
  maintenance: number;
  workout: number;
  /** Daily energy change from the pace: negative = deficit, positive = surplus. */
  dailyDelta: number;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fibre: number;
  /** Pace actually reachable after the minimum-intake floor is applied. */
  effectiveRateKg: number;
  weeksToGoal: number;
  /** ISO date the target is expected, or null for maintain. */
  targetDate: string | null;
  /** True when the food budget was raised to the safe minimum. */
  floorApplied: boolean;
  bmi: number;
}

export interface GoalPlan extends PlanInput, PlanResult {
  targetWeightKg: number;
  weeklyRateKg: number;
  /** toDateString() of the day the plan was saved. */
  createdAt: string;
}

export const KCAL_PER_KG = 7700;

export const ACTIVITY_META: Record<Activity, { label: string; hint: string; factor: number }> = {
  sedentary: { label: 'Mostly sitting', hint: 'Desk job, little walking', factor: 1.2 },
  light: { label: 'Lightly active', hint: 'On your feet part of the day', factor: 1.375 },
  moderate: { label: 'Moderately active', hint: 'Walking or standing most of the day', factor: 1.55 },
  active: { label: 'Very active', hint: 'Physical job, on the move all day', factor: 1.725 },
};

export const GOAL_META: Record<GoalType, { label: string; verb: string; icon: string }> = {
  lose: { label: 'Lose weight', verb: 'lose', icon: 'trending-down' },
  maintain: { label: 'Maintain weight', verb: 'maintain', icon: 'remove' },
  gain: { label: 'Gain weight', verb: 'gain', icon: 'trending-up' },
};

export const RATE_OPTIONS: Record<'lose' | 'gain', { rate: number; label: string }[]> = {
  lose: [
    { rate: 0.25, label: 'Gentle' },
    { rate: 0.5, label: 'Steady' },
    { rate: 0.75, label: 'Faster' },
    { rate: 1, label: 'Aggressive' },
  ],
  gain: [
    { rate: 0.25, label: 'Lean' },
    { rate: 0.5, label: 'Steady' },
  ],
};

/** Protein grams per kg of reference body weight, by goal. */
const PROTEIN_G_PER_KG: Record<GoalType, number> = { lose: 2.0, maintain: 1.6, gain: 1.8 };
/** Share of calories from fat, by goal. */
const FAT_SHARE: Record<GoalType, number> = { lose: 0.25, maintain: 0.3, gain: 0.25 };
/** Daily workout burn per kg of body weight, by goal. */
const WORKOUT_KCAL_PER_KG: Record<GoalType, number> = { lose: 5, maintain: 4, gain: 3 };
const FIBRE_G_PER_1000_KCAL = 14;

export const LIMITS = {
  age: { min: 18, max: 90 },
  heightCm: { min: 120, max: 230 },
  weightKg: { min: 30, max: 250 },
};

const round = (n: number, step = 1) => Math.round(n / step) * step;
const round1 = (n: number) => Math.round(n * 10) / 10;

export const bmiOf = (weightKg: number, heightCm: number) => {
  const m = heightCm / 100;
  return m > 0 ? round1(weightKg / (m * m)) : 0;
};

/** Weight range for a BMI of 18.5 to 24.9 at this height. */
export const healthyRange = (heightCm: number): [number, number] => {
  const m2 = (heightCm / 100) ** 2;
  return [round1(18.5 * m2), round1(24.9 * m2)];
};

export const bmrOf = (sex: Sex, age: number, heightCm: number, weightKg: number) =>
  10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161);

export const maintenanceOf = (sex: Sex, age: number, heightCm: number, weightKg: number, activity: Activity) =>
  round(bmrOf(sex, age, heightCm, weightKg) * ACTIVITY_META[activity].factor, 10);

export const workoutGoalOf = (weightKg: number, goal: GoalType) =>
  Math.min(600, Math.max(150, round(weightKg * WORKOUT_KCAL_PER_KG[goal], 25)));

/** Daily kcal change implied by a weekly pace. */
export const dailyDeltaOf = (rateKg: number) => round((rateKg * KCAL_PER_KG) / 7, 5);

/** The lowest daily food budget the plan will set. */
export const minimumIntake = (sex: Sex, bmr: number) => Math.max(round(bmr, 10), sex === 'male' ? 1500 : 1200);

/**
 * Check a target weight for the chosen goal. Returns an error message, or null
 * when the target is fine.
 */
export const validateTarget = (input: Pick<PlanInput, 'goal' | 'weightKg' | 'heightCm'>, target: number): string | null => {
  const [low] = healthyRange(input.heightCm);
  const high30 = round1(30 * (input.heightCm / 100) ** 2);
  if (!isFinite(target) || target <= 0) return 'Enter your target weight in kg, e.g. 68.';
  if (input.goal === 'lose') {
    if (target >= input.weightKg - 0.4) return `To lose weight, the target must be below ${input.weightKg} kg.`;
    if (target < low) return `That is below a healthy weight for your height. The lowest target I can plan is ${low} kg.`;
  }
  if (input.goal === 'gain') {
    if (target <= input.weightKg + 0.4) return `To gain weight, the target must be above ${input.weightKg} kg.`;
    if (target > high30) return `That is above a healthy weight for your height. The highest target I can plan is ${high30} kg.`;
  }
  return null;
};

export const calculatePlan = (input: PlanInput): PlanResult => {
  const { sex, age, heightCm, weightKg, activity, goal } = input;
  const target = goal === 'maintain' ? weightKg : input.targetWeightKg ?? weightKg;
  const rate = goal === 'maintain' ? 0 : input.weeklyRateKg ?? 0.5;

  const bmr = round(bmrOf(sex, age, heightCm, weightKg));
  const maintenance = maintenanceOf(sex, age, heightCm, weightKg, activity);
  const workout = workoutGoalOf(weightKg, goal);
  const base = maintenance + workout;

  let dailyDelta = goal === 'lose' ? -dailyDeltaOf(rate) : goal === 'gain' ? dailyDeltaOf(rate) : 0;
  let calories = round(base + dailyDelta, 10);
  let floorApplied = false;
  const floor = minimumIntake(sex, bmr);
  if (calories < floor) {
    calories = floor;
    dailyDelta = calories - base;
    floorApplied = true;
  }
  const effectiveRateKg = goal === 'maintain' ? 0 : Math.round(((Math.abs(dailyDelta) * 7) / KCAL_PER_KG) * 100) / 100;

  // Macros: protein by body weight, fat by share of calories, carbs fill the rest.
  const refWeight = goal === 'lose' ? (weightKg + target) / 2 : weightKg;
  let protein = round(refWeight * PROTEIN_G_PER_KG[goal]);
  protein = Math.min(protein, round((calories * 0.35) / 4));
  const fats = round((calories * FAT_SHARE[goal]) / 9);
  const carbs = Math.max(50, round((calories - protein * 4 - fats * 9) / 4));
  const fibre = Math.max(25, round((calories / 1000) * FIBRE_G_PER_1000_KCAL));

  const toChange = Math.abs(target - weightKg);
  const weeksToGoal = goal === 'maintain' || effectiveRateKg <= 0 ? 0 : Math.ceil(toChange / effectiveRateKg);
  const targetDate = weeksToGoal > 0 ? new Date(Date.now() + weeksToGoal * 7 * 86400000).toISOString() : null;

  return {
    bmr, maintenance, workout, dailyDelta, calories,
    protein, carbs, fats, fibre,
    effectiveRateKg, weeksToGoal, targetDate, floorApplied,
    bmi: bmiOf(weightKg, heightCm),
  };
};

export const buildPlan = (input: PlanInput): GoalPlan => {
  const result = calculatePlan(input);
  return {
    ...input,
    ...result,
    targetWeightKg: input.goal === 'maintain' ? input.weightKg : input.targetWeightKg ?? input.weightKg,
    weeklyRateKg: input.goal === 'maintain' ? 0 : input.weeklyRateKg ?? 0.5,
    createdAt: new Date().toDateString(),
  };
};

export const fmtCal = (n: number) => Math.round(n).toLocaleString('en-US');

/** One-line description of the weight goal, e.g. "Lose 4 kg · 72 → 68 kg · 0.5 kg/week". */
export const describeWeightGoal = (p: GoalPlan) => {
  if (p.goal === 'maintain') return `Maintain ${p.weightKg} kg`;
  const diff = round1(Math.abs(p.targetWeightKg - p.weightKg));
  return `${p.goal === 'lose' ? 'Lose' : 'Gain'} ${diff} kg · ${p.weightKg} → ${p.targetWeightKg} kg · ${p.effectiveRateKg} kg/week`;
};
