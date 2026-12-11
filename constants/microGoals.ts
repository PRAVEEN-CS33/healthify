import type { Sex } from './goalPlan';

/**
 * Daily micronutrient targets (US Dietary Reference Intakes, adults 18+).
 * Values that differ by sex or age are picked from the plan; nutrients with no
 * official intake (beta-carotene, lutein, lycopene, CoQ10) keep common amounts.
 */
export const DEFAULT_MICRO_GOALS: Record<string, number> = {
  vitaminA: 900, vitaminC: 90, vitaminD: 20, vitaminE: 15, vitaminK: 120,
  vitaminB1: 1.2, vitaminB2: 1.3, vitaminB3: 16, vitaminB5: 5, vitaminB6: 1.7,
  vitaminB7: 30, vitaminB9: 400, vitaminB12: 2.4,
  betaCarotene: 4000, lutein: 10000, lycopene: 10000, coq10: 100,
  calcium: 1000, iron: 18, magnesium: 400, phosphorus: 700, potassium: 3500,
  sodium: 2300, zinc: 11, selenium: 55, copper: 0.9, manganese: 2.3,
  iodine: 150, chromium: 35, omega3: 1600, omega6: 17000,
};

export const microGoalsFor = (sex: Sex, age: number): Record<string, number> => {
  const m = sex === 'male';
  const over50 = age > 50;
  const over70 = age > 70;
  return {
    ...DEFAULT_MICRO_GOALS,
    vitaminA: m ? 900 : 700,
    vitaminC: m ? 90 : 75,
    vitaminD: over70 ? 20 : 15,
    vitaminE: 15,
    vitaminK: m ? 120 : 90,
    vitaminB1: m ? 1.2 : 1.1,
    vitaminB2: m ? 1.3 : 1.1,
    vitaminB3: m ? 16 : 14,
    vitaminB5: 5,
    vitaminB6: over50 ? (m ? 1.7 : 1.5) : 1.3,
    vitaminB7: 30,
    vitaminB9: 400,
    vitaminB12: 2.4,
    calcium: (!m && over50) || over70 ? 1200 : 1000,
    iron: m || over50 ? 8 : 18,
    magnesium: m ? (age > 30 ? 420 : 400) : (age > 30 ? 320 : 310),
    phosphorus: 700,
    potassium: m ? 3400 : 2600,
    sodium: 2300,
    zinc: m ? 11 : 8,
    selenium: 55,
    copper: 0.9,
    manganese: m ? 2.3 : 1.8,
    iodine: 150,
    chromium: m ? (over50 ? 30 : 35) : (over50 ? 20 : 25),
    omega3: m ? 1600 : 1100,
    omega6: m ? (over50 ? 14000 : 17000) : (over50 ? 11000 : 12000),
  };
};

export type MicroInfo = { id: string; label: string; unit: string; goal: number; limit?: boolean };

const info = (id: string, label: string, unit: string, limit?: boolean): MicroInfo =>
  ({ id, label, unit, goal: DEFAULT_MICRO_GOALS[id], ...(limit ? { limit } : {}) });

/** Every vitamin tracked in Insights, in display order. */
export const VITAMINS: MicroInfo[] = [
  info('vitaminA', 'Vitamin A', 'mcg'), info('vitaminC', 'Vitamin C', 'mg'), info('vitaminD', 'Vitamin D', 'mcg'),
  info('vitaminE', 'Vitamin E', 'mg'), info('vitaminK', 'Vitamin K', 'mcg'), info('vitaminB1', 'Vitamin B1', 'mg'),
  info('vitaminB2', 'Vitamin B2', 'mg'), info('vitaminB3', 'Vitamin B3', 'mg'), info('vitaminB5', 'Vitamin B5', 'mg'),
  info('vitaminB6', 'Vitamin B6', 'mg'), info('vitaminB7', 'Vitamin B7', 'mcg'), info('vitaminB9', 'Vitamin B9', 'mcg'),
  info('vitaminB12', 'Vitamin B12', 'mcg'), info('betaCarotene', 'Beta-Carotene', 'mcg'), info('lutein', 'Lutein', 'mcg'),
  info('lycopene', 'Lycopene', 'mcg'), info('coq10', 'CoQ10', 'mg'),
];

/** Every mineral (and fatty acid) tracked in Insights, in display order. */
export const MINERALS: MicroInfo[] = [
  info('calcium', 'Calcium', 'mg'), info('iron', 'Iron', 'mg'), info('magnesium', 'Magnesium', 'mg'),
  info('phosphorus', 'Phosphorus', 'mg'), info('potassium', 'Potassium', 'mg'), info('sodium', 'Sodium', 'mg', true),
  info('zinc', 'Zinc', 'mg'), info('selenium', 'Selenium', 'mcg'), info('copper', 'Copper', 'mg'),
  info('manganese', 'Manganese', 'mg'), info('iodine', 'Iodine', 'mcg'), info('chromium', 'Chromium', 'mcg'),
  info('omega3', 'Omega-3', 'mg'), info('omega6', 'Omega-6', 'mg'),
];
