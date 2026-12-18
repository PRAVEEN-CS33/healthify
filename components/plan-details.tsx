import { themedColors, themedStyles } from '@/constants/theme';
import { ACTIVITY_META, fmtCal, GOAL_META, GoalPlan } from '@/constants/goalPlan';
import { MicroInfo, MINERALS, microGoalsFor, VITAMINS } from '@/constants/microGoals';
import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { LayoutAnimation, Platform, StyleSheet, Text, TouchableOpacity, UIManager, View } from 'react-native';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const COLORS = themedColors();

/**
 * The plan shown as labelled rows, one value per line, grouped in sections.
 * Used by the chat's final summary and by the Profile settings page.
 */

/** strong = a total row (line above, bold label); accent = highlight the value only. */
type Row = { label: string; value: string; sub?: string; strong?: boolean; accent?: boolean; tone?: 'plus' | 'minus' };

export const Section = ({ icon, title, rows, footer, right, collapsible, summary, defaultOpen = false }: {
  icon: string; title: string; rows: Row[]; footer?: string; right?: React.ReactNode;
  /** Show a chevron and let the card fold to just its title row. */
  collapsible?: boolean;
  /** One-line value shown beside the title while folded, e.g. "2,260 Cal". */
  summary?: string;
  defaultOpen?: boolean;
}) => {
  const [open, setOpen] = useState(!collapsible || defaultOpen);
  const toggle = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen(o => !o);
  };
  const head = (
    <>
      <View style={st.headIcon}>
        <Ionicons name={icon as any} size={16} color={COLORS.primary} />
      </View>
      <Text style={st.headTitle}>{title}</Text>
      {right}
      {collapsible && (
        <>
          {!open && summary ? <Text style={st.headSummary} numberOfLines={1}>{summary}</Text> : null}
          <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={18} color={COLORS.subtext} />
        </>
      )}
    </>
  );
  return (
    <View style={[st.section, collapsible && !open && st.sectionClosed]}>
      {collapsible ? (
        <TouchableOpacity
          style={st.head}
          onPress={toggle}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${title}, ${open ? 'collapse' : 'expand'}`}
        >
          {head}
        </TouchableOpacity>
      ) : (
        <View style={st.head}>{head}</View>
      )}
      {open && rows.map((r, i) => (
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
      {open && footer ? <Text style={st.footer}>{footer}</Text> : null}
    </View>
  );
};

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
const round1 = (n: number) => Math.round(n * 10) / 10;
const pctOf = (kcal: number, total: number) => (total > 0 ? `${Math.round((kcal / total) * 100)}%` : '');

export const bodyRows = (p: GoalPlan): Row[] => [
  { label: 'Sex', value: p.sex === 'male' ? 'Male' : 'Female' },
  { label: 'Age', value: `${p.age} years` },
  { label: 'Height', value: `${p.heightCm} cm` },
  { label: 'Weight', value: `${p.weightKg} kg`, sub: `BMI ${p.bmi}` },
  { label: 'Daily activity', value: ACTIVITY_META[p.activity].label, sub: 'Outside of workouts' },
];

const signed = (n: number) => `${n < 0 ? '−' : n > 0 ? '+' : ''} ${fmtCal(Math.abs(n))} Cal`.trim();
const toneOf = (n: number): Row['tone'] => (n < 0 ? 'minus' : n > 0 ? 'plus' : undefined);

/**
 * Maintenance − workout burn ± food difference = total deficit/surplus.
 * Worked from the final numbers so the rows always add up exactly.
 */
export const calorieRows = (p: GoalPlan): Row[] => {
  const food = p.calories - p.maintenance;        // eating below (−) or above (+) maintenance
  const total = food - p.workout;                 // what actually moves the weight
  const pace = p.effectiveRateKg > 0 ? `For ${p.effectiveRateKg} kg a week` : undefined;
  return [
    { label: 'Maintenance', value: `${fmtCal(p.maintenance)} Cal`, sub: `Resting burn ${fmtCal(p.bmr)} × daily activity` },
    { label: 'Workout burn', value: signed(p.workout), sub: 'Your daily workout goal' },
    food === 0
      ? { label: 'Food', value: '0 Cal', sub: 'Eat the same as maintenance' }
      : {
        label: food < 0 ? 'Food deficit' : 'Food surplus',
        value: signed(food),
        sub: food < 0 ? 'Eat less than maintenance' : p.goal === 'maintain' ? 'Eat back your workout' : 'Eat more than maintenance',
      },
    // Only the total is coloured: red for a deficit, green for a surplus.
    total === 0
      ? { label: 'Total balance', value: '0 Cal', sub: 'Weight stays the same', accent: true }
      : { label: total < 0 ? 'Total deficit' : 'Total surplus', value: signed(total), tone: toneOf(total), sub: pace },
    {
      label: 'Calories to eat',
      value: `${fmtCal(p.calories)} Cal`,
      strong: true,
      sub: food === 0 ? 'Maintenance' : `Maintenance ${food < 0 ? '−' : '+'} food ${food < 0 ? 'deficit' : 'surplus'}`,
    },
  ];
};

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
  { label: 'Fibre', value: `${g.fibre} g`, sub: g.carbs > 0 ? `${Math.round((g.fibre / g.carbs) * 100)}% of carbs` : undefined },
];

export const mealRows = (meals: { name: string; budget: number; time?: string; enabled?: boolean }[]): Row[] =>
  meals.filter(m => m.enabled !== false).map(m => ({
    label: m.name,
    sub: m.time && m.time !== '—' ? m.time : undefined,
    value: `${fmtCal(m.budget)} Cal`,
  }));

export const microRows = (p: Pick<GoalPlan, 'sex' | 'age'>, list: MicroInfo[]): Row[] => {
  const goals = microGoalsFor(p.sex, p.age);
  return list.map(m => ({ label: m.label, value: `${m.limit ? 'max ' : ''}${goals[m.id] ?? m.goal} ${m.unit}` }));
};

/** The whole plan, section by section. */
export default function PlanDetails({ plan, meals, mealsRight, collapsible }: {
  plan: GoalPlan;
  meals: { name: string; budget: number; time?: string; enabled?: boolean }[];
  /** Optional control beside the Meals title (e.g. an edit button on Profile). */
  mealsRight?: React.ReactNode;
  /** Fold every section to its title with a chevron (Profile); the chat summary shows them open. */
  collapsible?: boolean;
}) {
  const c = collapsible;
  const enabledMeals = meals.filter(m => m.enabled !== false).length;
  const weightSummary = plan.goal === 'maintain' ? `Stay at ${plan.weightKg} kg` : `${plan.weightKg} → ${plan.targetWeightKg} kg`;
  return (
    <View style={{ gap: 12 }}>
      <Section icon="person-outline" title="Body" rows={bodyRows(plan)} collapsible={c} summary={`${plan.weightKg} kg · BMI ${plan.bmi}`} />
      <Section icon="speedometer-outline" title="Calories" rows={calorieRows(plan)} collapsible={c} summary={`${fmtCal(plan.calories)} Cal`} />
      <Section icon="flag-outline" title="Weight goal" rows={weightRows(plan)} collapsible={c} summary={weightSummary} />
      <Section icon="pie-chart-outline" title="Macros" rows={macroRows(plan)} collapsible={c} summary={`P ${plan.protein} · C ${plan.carbs} · F ${plan.fats} g`} />
      <Section icon="flame-outline" title="Workout" rows={[{ label: 'Daily burn goal', value: `${fmtCal(plan.workout)} cal` }]} collapsible={c} summary={`${fmtCal(plan.workout)} cal`} />
      <Section icon="time-outline" title="Meals" rows={mealRows(meals)} right={mealsRight} collapsible={c} summary={`${enabledMeals} a day`} />
      <Section icon="leaf-outline" title="Vitamins" rows={microRows(plan, VITAMINS)} collapsible={c} summary={`${VITAMINS.length} targets`} />
      <Section
        icon="diamond-outline"
        title="Minerals"
        rows={microRows(plan, MINERALS)}
        footer={`Set for a ${plan.age}-year-old ${plan.sex}. Track them in Insights.`}
        collapsible={c}
        summary={`${MINERALS.length} targets`}
      />
    </View>
  );
}

const st = themedStyles(() => StyleSheet.create({
  section: {
    backgroundColor: COLORS.surface, borderRadius: 16, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4,
    borderWidth: 1, borderColor: COLORS.borderLight,
  },
  sectionClosed: { paddingBottom: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  headSummary: { fontSize: 13, fontWeight: '600', color: COLORS.subtext, maxWidth: '45%' },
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
