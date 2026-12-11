import { getThemeMode, themedColors, themedStyles } from '@/constants/theme';
import { useTheme } from '@/context/ThemeContext';
import { useApp } from '@/context/AppContext';
import {
  ACTIVITY_META, Activity, buildPlan, dailyDeltaOf, describeWeightGoal, fmtCal, GOAL_META, GoalPlan, GoalType,
  healthyRange, LIMITS, maintenanceOf, PlanInput, RATE_OPTIONS, Sex, validateTarget,
} from '@/constants/goalPlan';
import { distributeMealBudgets } from '@/constants/mealMacros';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';

const COLORS = themedColors();

// ─── Conversation model ───────────────────────────────────────────────────────
// The transcript is derived from the answers, so "Back" just drops the last answer.
type StepId = 'sex' | 'age' | 'height' | 'weight' | 'activity' | 'goal' | 'target' | 'rate';
type Answers = Partial<PlanInput>;

const KEY_OF: Record<StepId, keyof PlanInput> = {
  sex: 'sex', age: 'age', height: 'heightCm', weight: 'weightKg',
  activity: 'activity', goal: 'goal', target: 'targetWeightKg', rate: 'weeklyRateKg',
};

const stepsFor = (a: Answers): StepId[] => [
  'sex', 'age', 'height', 'weight', 'activity', 'goal',
  ...(a.goal && a.goal !== 'maintain' ? (['target', 'rate'] as StepId[]) : []),
];

const currentStep = (a: Answers): StepId | 'summary' =>
  stepsFor(a).find(s => a[KEY_OF[s]] === undefined) ?? 'summary';

const NUMERIC: Partial<Record<StepId, { unit: string; placeholder: string; decimal: boolean; min: number; max: number; label: string }>> = {
  age: { unit: 'years', placeholder: 'e.g. 28', decimal: false, ...LIMITS.age, label: 'age' },
  height: { unit: 'cm', placeholder: 'e.g. 170', decimal: false, ...LIMITS.heightCm, label: 'height' },
  weight: { unit: 'kg', placeholder: 'e.g. 72.5', decimal: true, ...LIMITS.weightKg, label: 'weight' },
  target: { unit: 'kg', placeholder: 'e.g. 68', decimal: true, ...LIMITS.weightKg, label: 'target weight' },
};

const Bold = ({ children }: { children: React.ReactNode }) => <Text style={{ fontWeight: '800' }}>{children}</Text>;

const questionFor = (step: StepId, a: Answers): React.ReactNode => {
  switch (step) {
    case 'sex':
      return 'First, what is your sex? It changes how many calories your body burns at rest.';
    case 'age':
      return 'How old are you?';
    case 'height':
      return 'What is your height in centimetres?';
    case 'weight':
      return 'And your current weight in kg?';
    case 'activity':
      return 'How active are you outside of workouts? Leave exercise out here, I will set a separate workout goal for it.';
    case 'goal': {
      const m = maintenanceOf(a.sex!, a.age!, a.heightCm!, a.weightKg!, a.activity!);
      return (
        <Text>
          Your maintenance is about <Bold>{fmtCal(m)} Cal a day</Bold>. That is what you burn without workouts and keeps your weight steady. What is your goal?
        </Text>
      );
    }
    case 'target': {
      const [lo, hi] = healthyRange(a.heightCm!);
      return (
        <Text>
          What is your target weight? A healthy range for your height is <Bold>{lo} to {hi} kg</Bold>.
        </Text>
      );
    }
    case 'rate':
      return `How fast do you want to ${a.goal === 'gain' ? 'gain' : 'lose'} it? A faster pace means a ${a.goal === 'gain' ? 'bigger surplus' : 'bigger deficit'} every day.`;
  }
};

const answerText = (step: StepId, a: Answers): string => {
  switch (step) {
    case 'sex': return a.sex === 'male' ? 'Male' : 'Female';
    case 'age': return `${a.age} years`;
    case 'height': return `${a.heightCm} cm`;
    case 'weight': return `${a.weightKg} kg`;
    case 'activity': return ACTIVITY_META[a.activity!].label;
    case 'goal': return GOAL_META[a.goal!].label;
    case 'target': return `${a.targetWeightKg} kg`;
    case 'rate': return `${a.weeklyRateKg} kg per week`;
  }
};

type Chip = { label: string; hint?: string; value: any; icon?: string };

const chipsFor = (step: StepId, a: Answers): Chip[] => {
  switch (step) {
    case 'sex':
      return [
        { label: 'Male', value: 'male' as Sex, icon: 'male' },
        { label: 'Female', value: 'female' as Sex, icon: 'female' },
      ];
    case 'activity':
      return (Object.keys(ACTIVITY_META) as Activity[]).map(k => ({ label: ACTIVITY_META[k].label, hint: ACTIVITY_META[k].hint, value: k }));
    case 'goal':
      return (Object.keys(GOAL_META) as GoalType[]).map(k => ({ label: GOAL_META[k].label, value: k, icon: GOAL_META[k].icon }));
    case 'rate':
      return RATE_OPTIONS[a.goal === 'gain' ? 'gain' : 'lose'].map(o => ({
        label: `${o.rate} kg / week`,
        hint: `${o.label} · ${a.goal === 'gain' ? '+' : '−'}${dailyDeltaOf(o.rate)} Cal a day`,
        value: o.rate,
      }));
    default:
      return [];
  }
};

// ─── Pieces ───────────────────────────────────────────────────────────────────
const BotBubble = ({ children }: { children: React.ReactNode }) => (
  <View style={st.botRow}>
    <View style={st.botAvatar}>
      <Ionicons name="sparkles" size={14} color={COLORS.primary} />
    </View>
    <View style={st.botBubble}>
      <Text style={st.botText}>{children}</Text>
    </View>
  </View>
);

const UserBubble = ({ text }: { text: string }) => (
  <View style={st.userRow}>
    <View style={st.userBubble}>
      <Text style={st.userText}>{text}</Text>
    </View>
  </View>
);

const TypingBubble = () => (
  <View style={st.botRow}>
    <View style={st.botAvatar}>
      <Ionicons name="sparkles" size={14} color={COLORS.primary} />
    </View>
    <View style={[st.botBubble, { flexDirection: 'row', gap: 5, paddingVertical: 14 }]}>
      {[0.35, 0.6, 0.85].map(o => <View key={o} style={[st.dot, { opacity: o }]} />)}
    </View>
  </View>
);

const SummaryRow = ({ icon, title, value, sub }: { icon: string; title: string; value: string; sub?: string }) => (
  <View style={st.sumRow}>
    <View style={st.sumIcon}>
      <Ionicons name={icon as any} size={16} color={COLORS.primary} />
    </View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={st.sumTitle}>{title}</Text>
      <Text style={st.sumValue}>{value}</Text>
      {sub ? <Text style={st.sumSub}>{sub}</Text> : null}
    </View>
  </View>
);

const PlanSummary = ({ plan, meals }: { plan: GoalPlan; meals: { name: string; budget: number }[] }) => {
  const deltaText = plan.dailyDelta < 0
    ? ` − ${fmtCal(-plan.dailyDelta)} deficit`
    : plan.dailyDelta > 0 ? ` + ${fmtCal(plan.dailyDelta)} surplus` : '';
  const eta = plan.targetDate
    ? new Date(plan.targetDate).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;
  return (
    <View style={st.sumCard}>
      <Text style={st.sumHeading}>Your plan</Text>
      <SummaryRow icon="speedometer-outline" title="Maintenance" value={`${fmtCal(plan.maintenance)} Cal / day`} sub={`Resting burn ${fmtCal(plan.bmr)} Cal × ${ACTIVITY_META[plan.activity].label.toLowerCase()}`} />
      <SummaryRow icon="flag-outline" title="Weight goal" value={describeWeightGoal(plan)} sub={eta ? `About ${plan.weeksToGoal} week${plan.weeksToGoal === 1 ? '' : 's'} · around ${eta}` : 'Stay within about 1 kg of this weight'} />
      <SummaryRow icon="flame-outline" title="Workout goal" value={`${fmtCal(plan.workout)} cal burned / day`} />
      <SummaryRow icon="restaurant-outline" title="Calories to eat" value={`${fmtCal(plan.calories)} Cal / day`} sub={`${fmtCal(plan.maintenance)} maintenance + ${fmtCal(plan.workout)} workout${deltaText}`} />
      <SummaryRow icon="pie-chart-outline" title="Macros" value={`Protein ${plan.protein} g · Carbs ${plan.carbs} g · Fats ${plan.fats} g · Fibre ${plan.fibre} g`} />
      <SummaryRow icon="leaf-outline" title="Vitamins & minerals" value={`Daily targets for a ${plan.age}-year-old ${plan.sex}`} />
      <SummaryRow icon="time-outline" title="Meal split" value={meals.map(m => `${m.name} ${m.budget}`).join(' · ')} sub="You can change meals and times later in Meals & Schedule" />
      {plan.floorApplied && (
        <View style={st.noteBox}>
          <Ionicons name="information-circle" size={16} color={COLORS.amber} />
          <Text style={st.noteText}>
            I kept calories at a safe minimum of {fmtCal(plan.calories)} Cal, so your pace is {plan.effectiveRateKg} kg a week instead of {plan.weeklyRateKg}.
          </Text>
        </View>
      )}
    </View>
  );
};

// ─── Screen ───────────────────────────────────────────────────────────────────
export default function GoalSetupScreen() {
  useTheme();
  const router = useRouter();
  const { profileName, goalPlan, mealConfigs, applyGoalPlan } = useApp();

  const [answers, setAnswers] = useState<Answers>({});
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState(true);
  const [saving, setSaving] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  const step = currentStep(answers);
  const answered = stepsFor(answers).filter(s => answers[KEY_OF[s]] !== undefined);
  // Lose/gain add two questions; count them until "Maintain" is picked so the total doesn't jump.
  const totalSteps = answers.goal === 'maintain' ? 6 : 8;

  // Short "typing" pause before each new question, then keep the latest message in view.
  useEffect(() => {
    setTyping(true);
    setError(null);
    const t = setTimeout(() => setTyping(false), 450);
    return () => clearTimeout(t);
  }, [step]);
  useEffect(() => {
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(t);
  }, [answers, typing, error]);

  // Prefill the input with the answer from the current plan, so redoing it is quick.
  useEffect(() => {
    const prev: Partial<Record<StepId, number | undefined>> = goalPlan
      ? { age: goalPlan.age, height: goalPlan.heightCm, weight: undefined, target: undefined }
      : {};
    const v = step !== 'summary' ? prev[step] : undefined;
    setInput(v !== undefined ? String(v) : '');
  }, [step, goalPlan]);

  const plan = useMemo(() => (step === 'summary' ? buildPlan(answers as PlanInput) : null), [step, answers]);
  const previewMeals = useMemo(
    () => (plan ? distributeMealBudgets(plan.calories, mealConfigs).filter(m => m.enabled) : []),
    [plan, mealConfigs],
  );

  const setAnswer = (s: StepId, value: any) => {
    setAnswers(prev => {
      const next: Answers = { ...prev, [KEY_OF[s]]: value };
      // Changing the goal invalidates a target and pace chosen for another goal.
      if (s === 'goal') { delete next.targetWeightKg; delete next.weeklyRateKg; }
      return next;
    });
  };

  const submitNumber = () => {
    if (step === 'summary') return;
    const spec = NUMERIC[step];
    if (!spec) return;
    const n = parseFloat(input.replace(',', '.'));
    if (!isFinite(n)) { setError(`Enter your ${spec.label} as a number.`); return; }
    if (n < spec.min || n > spec.max) {
      setError(step === 'age'
        ? `This plan is for adults aged ${spec.min} to ${spec.max}.`
        : `Enter a ${spec.label} between ${spec.min} and ${spec.max} ${spec.unit}.`);
      return;
    }
    const value = spec.decimal ? Math.round(n * 10) / 10 : Math.round(n);
    if (step === 'target') {
      const msg = validateTarget(answers as PlanInput, value);
      if (msg) { setError(msg); return; }
    }
    setAnswer(step, value);
  };

  const goBack = () => {
    const last = answered[answered.length - 1];
    if (!last) return;
    setAnswers(prev => {
      const next = { ...prev };
      delete next[KEY_OF[last]];
      return next;
    });
  };

  const startOver = () => setAnswers({});

  // Opened from a deep link there is no screen behind this one: land on Profile instead.
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/profile'));

  const save = async () => {
    if (!plan || saving) return;
    setSaving(true);
    await applyGoalPlan(plan);
    Toast.show({ type: 'success', text1: 'Plan saved', text2: `${fmtCal(plan.calories)} Cal a day`, visibilityTime: 1800 });
    leave();
  };

  const name = profileName && profileName !== 'Hero' ? ` ${profileName}` : '';
  const numeric = step !== 'summary' ? NUMERIC[step] : undefined;
  const chips = step !== 'summary' ? chipsFor(step, answers) : [];

  return (
    <SafeAreaView style={st.safe} edges={['top', 'bottom']}>
      <StatusBar barStyle={getThemeMode() === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={COLORS.bg} />
      <View style={st.header}>
        <TouchableOpacity onPress={leave} style={st.backBtn} accessibilityLabel="Close">
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 4 }}>
          <Text style={st.headerTitle}>{goalPlan ? 'Redo your plan' : 'Set up your plan'}</Text>
          <Text style={st.headerSub}>
            {step === 'summary' ? 'Review and save' : `Question ${answered.length + 1} of ${totalSteps}`}
          </Text>
        </View>
        {answered.length > 0 && (
          <TouchableOpacity onPress={startOver} style={st.restartBtn}>
            <Ionicons name="refresh" size={15} color={COLORS.subtext} />
            <Text style={st.restartText}>Start over</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={st.progressTrack}>
        <View style={[st.progressFill, { width: `${(step === 'summary' ? 1 : answered.length / totalSteps) * 100}%` }]} />
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={{ flex: 1 }}>
        <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={st.chat} keyboardShouldPersistTaps="handled">
          <BotBubble>
            {`Hi${name} 👋 I will work out your calorie, macro, workout and weight goals from a few details. They all stay connected, so your tracking stays accurate.`}
          </BotBubble>

          {answered.map(s => (
            <React.Fragment key={s}>
              <BotBubble>{questionFor(s, answers)}</BotBubble>
              <UserBubble text={answerText(s, answers)} />
            </React.Fragment>
          ))}

          {typing ? (
            <TypingBubble />
          ) : step === 'summary' && plan ? (
            <>
              <BotBubble>All set. Here is your plan. Saving it replaces your current goals.</BotBubble>
              <PlanSummary plan={plan} meals={previewMeals} />
            </>
          ) : step !== 'summary' ? (
            <BotBubble>{questionFor(step, answers)}</BotBubble>
          ) : null}

          {error && !typing && (
            <View style={st.errorRow}>
              <Ionicons name="alert-circle" size={15} color={COLORS.red} />
              <Text style={st.errorText}>{error}</Text>
            </View>
          )}
        </ScrollView>

        {/* Composer: chips, a number field, or the save actions */}
        <View style={st.composer}>
          {!typing && chips.length > 0 && (
            <View style={st.chipWrap}>
              {chips.map(c => (
                <TouchableOpacity key={String(c.value)} style={[st.chip, c.hint ? st.chipTall : null]} onPress={() => setAnswer(step as StepId, c.value)} activeOpacity={0.75}>
                  {c.icon ? <Ionicons name={c.icon as any} size={16} color={COLORS.primary} /> : null}
                  <View style={{ flexShrink: 1 }}>
                    <Text style={st.chipText}>{c.label}</Text>
                    {c.hint ? <Text style={st.chipHint}>{c.hint}</Text> : null}
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {!typing && numeric && (
            <View style={st.inputRow}>
              <View style={st.inputBox}>
                <TextInput
                  style={st.input}
                  value={input}
                  onChangeText={t => { setInput(t.replace(numeric.decimal ? /[^0-9.,]/g : /[^0-9]/g, '')); setError(null); }}
                  placeholder={numeric.placeholder}
                  placeholderTextColor={COLORS.muted}
                  keyboardType={numeric.decimal ? 'decimal-pad' : 'number-pad'}
                  returnKeyType="send"
                  onSubmitEditing={submitNumber}
                  autoFocus
                />
                <Text style={st.inputUnit}>{numeric.unit}</Text>
              </View>
              <TouchableOpacity style={[st.sendBtn, !input && { opacity: 0.45 }]} onPress={submitNumber} disabled={!input} accessibilityLabel="Send">
                <Ionicons name="arrow-up" size={20} color={COLORS.white} />
              </TouchableOpacity>
            </View>
          )}

          {!typing && step === 'summary' && (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity style={st.secondaryBtn} onPress={goBack}>
                <Text style={st.secondaryText}>Change pace</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[st.primaryBtn, saving && { opacity: 0.6 }]} onPress={save} disabled={saving}>
                <Ionicons name="checkmark" size={18} color={COLORS.white} />
                <Text style={st.primaryText}>Save plan</Text>
              </TouchableOpacity>
            </View>
          )}

          {!typing && step !== 'summary' && answered.length > 0 && (
            <TouchableOpacity onPress={goBack} style={st.undoBtn}>
              <Ionicons name="arrow-undo-outline" size={14} color={COLORS.subtext} />
              <Text style={st.undoText}>Change previous answer</Text>
            </TouchableOpacity>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const st = themedStyles(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 16, paddingBottom: 10 },
  backBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  headerSub: { fontSize: 13, fontWeight: '700', color: COLORS.primary, marginTop: 4 },
  restartBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: COLORS.surface3 },
  restartText: { fontSize: 12, fontWeight: '700', color: COLORS.subtext },
  progressTrack: { height: 3, backgroundColor: 'rgba(149, 14, 219, 0.15)' },
  progressFill: { height: 3, backgroundColor: COLORS.primary },

  chat: { padding: 16, paddingBottom: 24, gap: 10 },
  botRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, maxWidth: '88%' },
  botAvatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: COLORS.lightPurple, alignItems: 'center', justifyContent: 'center' },
  botBubble: { flexShrink: 1, backgroundColor: COLORS.surface, borderRadius: 18, borderBottomLeftRadius: 6, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: COLORS.borderLight },
  botText: { fontSize: 15, lineHeight: 21, color: COLORS.text },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.primary },
  userRow: { flexDirection: 'row', justifyContent: 'flex-end' },
  userBubble: { maxWidth: '80%', backgroundColor: COLORS.primary, borderRadius: 18, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 10 },
  userText: { fontSize: 15, fontWeight: '600', color: COLORS.white },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginLeft: 36, maxWidth: '85%' },
  errorText: { flex: 1, fontSize: 13, lineHeight: 18, color: COLORS.red, fontWeight: '600' },

  sumCard: { backgroundColor: COLORS.surface, borderRadius: 18, padding: 16, borderWidth: 1, borderColor: COLORS.border, gap: 12, marginLeft: 36 },
  sumHeading: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  sumRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  sumIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: COLORS.lightPurple, alignItems: 'center', justifyContent: 'center' },
  sumTitle: { fontSize: 12, fontWeight: '700', color: COLORS.subtext },
  sumValue: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 2, lineHeight: 19 },
  sumSub: { fontSize: 12, color: COLORS.subtext, marginTop: 2, lineHeight: 17 },
  noteBox: { flexDirection: 'row', gap: 6, backgroundColor: COLORS.amberBg, borderRadius: 12, padding: 10 },
  noteText: { flex: 1, fontSize: 12, lineHeight: 17, color: COLORS.text },

  composer: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: COLORS.borderLight, backgroundColor: COLORS.bg, gap: 10 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, backgroundColor: COLORS.surface, borderWidth: 1.5, borderColor: COLORS.purple300 },
  chipTall: { borderRadius: 14, flexBasis: '47%', flexGrow: 1 },
  chipText: { fontSize: 14, fontWeight: '700', color: COLORS.primary },
  chipHint: { fontSize: 11, color: COLORS.subtext, marginTop: 2 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inputBox: { flex: 1, minWidth: 0, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', height: 50, borderRadius: 25, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.surface, paddingHorizontal: 18 },
  input: {
    flex: 1, minWidth: 0, width: '100%', fontSize: 17, fontWeight: '700', color: COLORS.text, height: '100%',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  inputUnit: { fontSize: 14, fontWeight: '600', color: COLORS.subtext, marginLeft: 8 },
  sendBtn: { width: 50, height: 50, borderRadius: 25, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  primaryBtn: { flex: 1, flexDirection: 'row', gap: 6, height: 50, borderRadius: 14, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 15, fontWeight: '700', color: COLORS.white },
  secondaryBtn: { flex: 1, height: 50, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontSize: 15, fontWeight: '600', color: COLORS.subtext },
  undoBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'center', paddingVertical: 2 },
  undoText: { fontSize: 12, fontWeight: '600', color: COLORS.subtext },
}));
