import { themedColors, themedStyles } from '@/constants/theme';
import { ACTIVITY_META, fmtCal, GOAL_META, GoalPlan } from '@/constants/goalPlan';
import { microGoalsFor } from '@/constants/microGoals';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

const COLORS = themedColors();

/**
 * The plan shown as labelled rows, one value per line, grouped in sections.
 * Used by the chat's final summary and by the Profile settings page.
 */

/** strong = a total row (line above, bold label); accent = highlight the value only. */
type Row = { label: string; value: string; sub?: string; strong?: boolean; accent?: boolean; tone?: 'plus' | 'minus' };

export const Section = ({ icon, title, rows, footer, right }: {
  icon: string; title: string; rows: Row[]; footer?: string; right?: React.ReactNode;
}) => (
  <View style={st.section}>
    <View style={st.head}>
      <View style={st.headIcon}>
        <Ionicons name={icon as any} size={16} color={COLORS.primary} />
      </View>
      <Text style={st.headTitle}>{title}</Text>
      {right}
    </View>
    {rows.map((r, i) => (
      <View key={r.label + i} style={[st.row, i === 0 && st.rowFirst, r.strong && st.rowStrong]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[st.label, r.strong && st.labelStrong]}>{r.label}</Text>
          {r.sub ? <Text style={st.sub}>{r.sub}</Text> : null}
        </View>
        <Text
          style={[
            st.value,
            (r.strong || r.accent) && st.valueStrong,
            r.tone === 'plus' && { color: COLORS.green },
            r.tone === 'minus' && { color: COLORS.red },
          ]}
        >
          {r.value}
        </Text>
      </View>
    ))}
    {footer ? <Text style={st.footer}>{footer}</Text> : null}
  </View>
);

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
const round1 = (n: number) => Math.round(n * 10) / 10;
const pctOf = (kcal: number, total: number) => (total > 0 ? `${Math.round((kcal / total) * 100)}%` : '');

const KEY_MICROS: { id: string; label: string; unit: string; limit?: boolean }[] = [
  { id: 'vitaminA', label: 'Vitamin A', unit: 'mcg' },
  { id: 'vitaminC', label: 'Vitamin C', unit: 'mg' },
  { id: 'vitaminD', label: 'Vitamin D', unit: 'mcg' },
  { id: 'vitaminB12', label: 'Vitamin B12', unit: 'mcg' },
  { id: 'calcium', label: 'Calcium', unit: 'mg' },
  { id: 'iron', label: 'Iron', unit: 'mg' },
  { id: 'magnesium', label: 'Magnesium', unit: 'mg' },
  { id: 'potassium', label: 'Potassium', unit: 'mg' },
  { id: 'zinc', label: 'Zinc', unit: 'mg' },
  { id: 'sodium', label: 'Sodium', unit: 'mg', limit: true },
];

export const bodyRows = (p: GoalPlan): Row[] => [
  { label: 'Sex', value: p.sex === 'male' ? 'Male' : 'Female' },
  { label: 'Age', value: `${p.age} years` },
  { label: 'Height', value: `${p.heightCm} cm` },
  { label: 'Weight', value: `${p.weightKg} kg`, sub: `BMI ${p.bmi}` },
  { label: 'Daily activity', value: ACTIVITY_META[p.activity].label, sub: 'Outside of workouts' },
];

export const calorieRows = (p: GoalPlan): Row[] => [
  { label: 'Resting burn', value: `${fmtCal(p.bmr)} Cal` },
  { label: 'Maintenance', value: `${fmtCal(p.maintenance)} Cal`, sub: 'Resting burn × daily activity' },
  { label: 'Workout burn', value: `+ ${fmtCal(p.workout)} Cal`, tone: 'plus' },
  ...(p.dailyDelta !== 0
    ? [{
      label: p.dailyDelta < 0 ? 'Deficit' : 'Surplus',
      value: `${p.dailyDelta < 0 ? '−' : '+'} ${fmtCal(Math.abs(p.dailyDelta))} Cal`,
      sub: `For ${p.effectiveRateKg} kg a week`,
      tone: (p.dailyDelta < 0 ? 'minus' : 'plus') as Row['tone'],
    }]
    : []),
  { label: 'Calories to eat', value: `${fmtCal(p.calories)} Cal`, strong: true },
];

export const weightRows = (p: GoalPlan): Row[] => {
  if (p.goal === 'maintain') {
    return [
      { label: 'Goal', value: GOAL_META.maintain.label },
      { label: 'Weight', value: `${p.weightKg} kg` },
      { label: 'Stay between', value: `${round1(p.weightKg - 1)} – ${round1(p.weightKg + 1)} kg` },
    ];
  }
  return [
    { label: 'Goal', value: GOAL_META[p.goal].label },
    { label: 'Start', value: `${p.weightKg} kg` },
    { label: 'Target', value: `${p.targetWeightKg} kg`, accent: true },
    { label: p.goal === 'lose' ? 'To lose' : 'To gain', value: `${round1(Math.abs(p.targetWeightKg - p.weightKg))} kg` },
    { label: 'Pace', value: `${p.effectiveRateKg} kg / week` },
    { label: 'Time', value: `${p.weeksToGoal} week${p.weeksToGoal === 1 ? '' : 's'}` },
    ...(p.targetDate ? [{ label: 'Expected by', value: fmtDate(p.targetDate) }] : []),
  ];
};

export const macroRows = (g: { calories: number; protein: number; carbs: number; fats: number; fibre: number }): Row[] => [
  { label: 'Protein', value: `${g.protein} g`, sub: pctOf(g.protein * 4, g.calories) + ' of calories' },
  { label: 'Carbs', value: `${g.carbs} g`, sub: pctOf(g.carbs * 4, g.calories) + ' of calories' },
  { label: 'Fats', value: `${g.fats} g`, sub: pctOf(g.fats * 9, g.calories) + ' of calories' },
  { label: 'Fibre', value: `${g.fibre} g` },
];

export const mealRows = (meals: { name: string; budget: number; time?: string; enabled?: boolean }[]): Row[] =>
  meals.filter(m => m.enabled !== false).map(m => ({
    label: m.name,
    sub: m.time && m.time !== '—' ? m.time : undefined,
    value: `${fmtCal(m.budget)} Cal`,
  }));

export const microRows = (p: GoalPlan): Row[] => {
  const goals = microGoalsFor(p.sex, p.age);
  return KEY_MICROS.map(m => ({ label: m.label, value: `${m.limit ? 'max ' : ''}${goals[m.id]} ${m.unit}` }));
};

/** The whole plan, section by section. */
export default function PlanDetails({ plan, meals, mealsRight }: {
  plan: GoalPlan;
  meals: { name: string; budget: number; time?: string; enabled?: boolean }[];
  /** Optional control beside the Meals title (e.g. an edit button on Profile). */
  mealsRight?: React.ReactNode;
}) {
  return (
    <View style={{ gap: 12 }}>
      <Section icon="person-outline" title="Body" rows={bodyRows(plan)} />
      <Section icon="speedometer-outline" title="Calories" rows={calorieRows(plan)} />
      <Section icon="flag-outline" title="Weight goal" rows={weightRows(plan)} />
      <Section icon="pie-chart-outline" title="Macros" rows={macroRows(plan)} />
      <Section icon="flame-outline" title="Workout" rows={[{ label: 'Daily burn goal', value: `${fmtCal(plan.workout)} cal` }]} />
      <Section icon="time-outline" title="Meals" rows={mealRows(meals)} right={mealsRight} />
      <Section
        icon="leaf-outline"
        title="Vitamins & minerals"
        rows={microRows(plan)}
        footer={`Set for a ${plan.age}-year-old ${plan.sex}. All targets are in Insights.`}
      />
    </View>
  );
}

const st = themedStyles(() => StyleSheet.create({
  section: {
    backgroundColor: COLORS.surface, borderRadius: 16, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4,
    borderWidth: 1, borderColor: COLORS.borderLight,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  headIcon: { width: 28, height: 28, borderRadius: 14, backgroundColor: COLORS.lightPurple, alignItems: 'center', justifyContent: 'center' },
  headTitle: { flex: 1, fontSize: 15, fontWeight: '800', color: COLORS.text },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.border,
  },
  rowFirst: { borderTopWidth: 0 },
  rowStrong: { borderTopWidth: 1, borderTopColor: COLORS.text },
  label: { fontSize: 14, color: COLORS.subtext, fontWeight: '500' },
  labelStrong: { color: COLORS.text, fontWeight: '800' },
  sub: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  value: { fontSize: 14, color: COLORS.text, fontWeight: '700', textAlign: 'right' },
  valueStrong: { fontSize: 16, fontWeight: '800', color: COLORS.primary },
  footer: { fontSize: 11, color: COLORS.subtext, paddingTop: 4, paddingBottom: 10, lineHeight: 16 },
}));
