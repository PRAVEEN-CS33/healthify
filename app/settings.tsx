import { themedColors, themedStyles } from '@/constants/theme';
import { useTheme } from '@/context/ThemeContext';
import {
  AIConfig,
  AIProvider,
  AITask,
  DEFAULT_TASK_MODELS,
  DEFAULT_TASKS,
  getAIConfig,
  isProviderReady,
  loadAIConfig,
  PROVIDER_META,
  saveAIConfig,
  TASK_META,
  TASK_MODEL_PRESETS,
} from '@/services/aiConfig';
import { testProviderKey } from '@/services/geminiService';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Toast from 'react-native-toast-message';

const COLORS = themedColors({ green: '#2D9B6F' });

type TestState = { status: 'idle' | 'testing' | 'ok' | 'fail'; message?: string };
const PROVIDERS: AIProvider[] = ['gemini', 'groq'];
const TASKS: AITask[] = ['text', 'vision', 'voice'];

/** Free-text model id input with preset chips and a reset-to-default link. */
const ModelField = ({
  value, defaultValue, presets, editable, onChange,
}: {
  value: string;
  defaultValue: string;
  presets: string[];
  editable: boolean;
  onChange: (v: string) => void;
}) => {
  const isDefault = value.trim() === '' || value.trim() === defaultValue;
  return (
    <View style={styles.modelField}>
      <View style={styles.modelLabelRow}>
        <Text style={styles.inputLabel}>Model{isDefault ? ' · default' : ' · custom'}</Text>
        {!isDefault && (
          <TouchableOpacity onPress={() => onChange('')} hitSlop={8}>
            <Text style={styles.resetText}>Reset to default</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={[styles.modelInputWrap, !editable && { opacity: 0.5 }]}>
        <Ionicons name="cube-outline" size={16} color={COLORS.subtext} style={{ marginRight: 8 }} />
        <TextInput
          style={styles.modelInput}
          value={value}
          onChangeText={onChange}
          placeholder={defaultValue}
          placeholderTextColor={COLORS.muted}
          autoCapitalize="none"
          autoCorrect={false}
          editable={editable}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} keyboardShouldPersistTaps="handled">
        {presets.map(p => {
          const active = (value.trim() || defaultValue) === p;
          return (
            <TouchableOpacity key={p} style={[styles.chip, active && styles.chipActive]} onPress={() => onChange(p === defaultValue ? '' : p)} disabled={!editable}>
              {active && <Ionicons name="checkmark" size={12} color={COLORS.primary} style={{ marginRight: 4 }} />}
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{p.replace(/^[^/]+\//, '')}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

/** API key + on/off for one provider. */
const ProviderCard = ({
  provider, config, onChange,
}: {
  provider: AIProvider;
  config: AIConfig[AIProvider];
  onChange: (next: AIConfig[AIProvider]) => void;
}) => {
  const meta = PROVIDER_META[provider];
  const [showKey, setShowKey] = useState(false);
  const [test, setTest] = useState<TestState>({ status: 'idle' });
  const ready = config.enabled && config.key.trim().length > 0;

  const runTest = async () => {
    setTest({ status: 'testing' });
    const res = await testProviderKey(provider, config.key);
    setTest({ status: res.ok ? 'ok' : 'fail', message: res.message });
  };

  return (
    <View style={[styles.card, ready && styles.cardReady]}>
      <View style={styles.cardHeader}>
        <View style={styles.cardIcon}>
          <Ionicons name={provider === 'gemini' ? 'sparkles-outline' : 'flash-outline'} size={20} color={COLORS.primary} />
        </View>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.cardTitle}>{meta.label}</Text>
          <Text style={styles.cardHint}>{meta.hint}</Text>
        </View>
        <Switch
          value={config.enabled}
          onValueChange={enabled => onChange({ ...config, enabled })}
          trackColor={{ false: COLORS.gray300, true: COLORS.purple300 }}
          thumbColor={config.enabled ? COLORS.primary : COLORS.surface2}
        />
      </View>

      <Text style={[styles.inputLabel, { marginBottom: 6 }]}>API key</Text>
      <View style={styles.keyRow}>
        <TextInput
          style={[styles.keyInput, !config.enabled && { opacity: 0.5 }]}
          value={config.key}
          onChangeText={key => { onChange({ ...config, key }); setTest({ status: 'idle' }); }}
          placeholder={`${meta.keyPrefix}…`}
          placeholderTextColor={COLORS.muted}
          secureTextEntry={!showKey}
          autoCapitalize="none"
          autoCorrect={false}
          editable={config.enabled}
        />
        <TouchableOpacity onPress={() => setShowKey(s => !s)} style={styles.eyeBtn} hitSlop={8}>
          <Ionicons name={showKey ? 'eye-off-outline' : 'eye-outline'} size={18} color={COLORS.subtext} />
        </TouchableOpacity>
      </View>

      <View style={styles.cardActions}>
        <TouchableOpacity style={[styles.testBtn, !ready && { opacity: 0.5 }]} onPress={runTest} disabled={!ready || test.status === 'testing'}>
          {test.status === 'testing'
            ? <ActivityIndicator size="small" color={COLORS.primary} />
            : <Ionicons name="pulse-outline" size={14} color={COLORS.primary} />}
          <Text style={styles.testBtnText}>Test key</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => Linking.openURL(meta.consoleUrl)} style={{ marginLeft: 'auto' }}>
          <Text style={styles.linkText}>Get a key ↗</Text>
        </TouchableOpacity>
      </View>

      {(test.status === 'ok' || test.status === 'fail') && (
        <View style={[styles.testResult, test.status === 'ok' ? styles.testOk : styles.testFail]}>
          <Ionicons name={test.status === 'ok' ? 'checkmark-circle' : 'alert-circle'} size={14} color={test.status === 'ok' ? COLORS.green : COLORS.danger} />
          <Text style={[styles.testResultText, { color: test.status === 'ok' ? COLORS.green : COLORS.danger }]} numberOfLines={3}>{test.message}</Text>
        </View>
      )}
    </View>
  );
};

/** Which provider + model handles one task (text / image / voice). */
const TaskCard = ({
  task, cfg, onChange,
}: {
  task: AITask;
  cfg: AIConfig;
  onChange: (route: AIConfig['tasks'][AITask]) => void;
}) => {
  const meta = TASK_META[task];
  const route = cfg.tasks[task];
  const routedReady = isProviderReady(cfg, route.provider);
  const fallback = PROVIDERS.find(p => p !== route.provider && isProviderReady(cfg, p));

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.cardIcon}>
          <Ionicons name={meta.icon as any} size={20} color={COLORS.primary} />
        </View>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.cardTitle}>{meta.label}</Text>
          <Text style={styles.cardHint}>{meta.hint}</Text>
        </View>
      </View>

      <Text style={[styles.inputLabel, { marginBottom: 6 }]}>Provider</Text>
      <View style={styles.segment}>
        {PROVIDERS.map(p => {
          const on = route.provider === p;
          const ready = isProviderReady(cfg, p);
          return (
            <TouchableOpacity
              key={p}
              style={[styles.segmentItem, on && styles.segmentItemOn, !ready && { opacity: 0.45 }]}
              onPress={() => onChange({ provider: p, model: '' })}
              activeOpacity={0.7}
            >
              <Ionicons name={p === 'gemini' ? 'sparkles-outline' : 'flash-outline'} size={14} color={on ? COLORS.primary : COLORS.subtext} />
              <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{PROVIDER_META[p].short}</Text>
              {!ready && <Text style={styles.segmentOff}>off</Text>}
            </TouchableOpacity>
          );
        })}
      </View>

      <ModelField
        value={route.model}
        defaultValue={DEFAULT_TASK_MODELS[route.provider][task]}
        presets={TASK_MODEL_PRESETS[route.provider][task]}
        editable
        onChange={model => onChange({ ...route, model })}
      />

      <Text style={styles.routeNote}>
        {!routedReady && fallback
          ? `${PROVIDER_META[route.provider].short} is off, so ${PROVIDER_META[fallback].short} (${DEFAULT_TASK_MODELS[fallback][task]}) will handle ${meta.label.toLowerCase()} until you switch it on.`
          : fallback
            ? `If ${PROVIDER_META[route.provider].short} fails, ${PROVIDER_META[fallback].short} (${DEFAULT_TASK_MODELS[fallback][task]}) is used as fallback.`
            : 'No fallback: switch on the other provider to get one.'}
      </Text>
    </View>
  );
};

export default function SettingsScreen() {
  useTheme();
  const router = useRouter();
  const [cfg, setCfg] = useState<AIConfig>(getAIConfig());
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadAIConfig().then(c => { setCfg(c); setLoaded(true); });
  }, []);

  const anyReady = isProviderReady(cfg, 'gemini') || isProviderReady(cfg, 'groq');
  const isDefaultRouting = TASKS.every(t => cfg.tasks[t].provider === DEFAULT_TASKS[t].provider && cfg.tasks[t].model.trim() === '');

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveAIConfig({ ...cfg, preferred: cfg.tasks.text.provider });
      Toast.show({ type: 'success', text1: 'AI settings saved' });
      router.back();
    } catch (e: any) {
      Toast.show({ type: 'error', text1: e?.message || 'Could not save settings' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>AI Provider</Text>
          <Text style={styles.headerSub}>Keys and what handles text, image and voice</Text>
        </View>
      </View>
      <View style={styles.headerBorder}>
        <View style={styles.headerLineLight} />
        <View style={styles.headerLineDark} />
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={{ flex: 1 }}>
        <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {!loaded ? (
            <ActivityIndicator color={COLORS.primary} style={{ marginTop: 40 }} />
          ) : (
            <>
              <Text style={styles.sectionTitle}>Providers & API keys</Text>
              <Text style={styles.intro}>Keys are stored only on this device. Switch a provider off to stop using it anywhere.</Text>
              <ProviderCard provider="gemini" config={cfg.gemini} onChange={gemini => setCfg(c => ({ ...c, gemini }))} />
              <ProviderCard provider="groq" config={cfg.groq} onChange={groq => setCfg(c => ({ ...c, groq }))} />

              {!anyReady && (
                <View style={styles.warnBox}>
                  <Ionicons name="warning-outline" size={16} color={COLORS.amber} />
                  <Text style={styles.warnText}>
                    No provider is active. AI features (search, analysis, voice, suggestions) will not work until one is switched on with a key.
                  </Text>
                </View>
              )}

              <View style={styles.sectionRow}>
                <Text style={styles.sectionTitle}>Routing</Text>
                {!isDefaultRouting && (
                  <TouchableOpacity onPress={() => setCfg(c => ({ ...c, tasks: { ...DEFAULT_TASKS } }))} hitSlop={8}>
                    <Text style={styles.resetText}>Reset all to default</Text>
                  </TouchableOpacity>
                )}
              </View>
              <Text style={styles.intro}>Pick the provider and model for each kind of request. Leave the model blank to use the provider&apos;s default.</Text>
              {TASKS.map(t => (
                <TaskCard key={t} task={t} cfg={cfg} onChange={route => setCfg(c => ({ ...c, tasks: { ...c.tasks, [t]: route } }))} />
              ))}

              <TouchableOpacity style={[styles.saveBtn, saving && { opacity: 0.6 }]} onPress={handleSave} disabled={saving}>
                {saving ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.saveBtnText}>Save Settings</Text>}
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg, paddingTop: StatusBar.currentHeight ?? 0 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 16, paddingBottom: 10, backgroundColor: COLORS.bg },
  backBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', marginRight: 4 },
  headerBorder: { height: 3 },
  headerLineLight: { height: 2, backgroundColor: 'rgba(149, 14, 219, 0.15)' },
  headerLineDark: { height: 1, backgroundColor: COLORS.primary },
  headerTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  headerSub: { fontSize: 13, fontWeight: '700', color: COLORS.primary, marginTop: 4 },
  container: { flex: 1, padding: 16 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: COLORS.subtext, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 8, marginBottom: 4 },
  intro: { fontSize: 13, color: COLORS.subtext, lineHeight: 19, marginBottom: 12 },

  card: {
    backgroundColor: COLORS.surface, borderRadius: 16, padding: 16, marginBottom: 14,
    borderWidth: 1.5, borderColor: 'transparent',
    shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 6, elevation: 2,
  },
  cardReady: { borderColor: COLORS.purple200 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  cardIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.lightOrange, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text },
  cardHint: { fontSize: 12, color: COLORS.subtext, marginTop: 2 },

  inputLabel: { fontSize: 12, fontWeight: '600', color: COLORS.subtext },
  keyRow: { flexDirection: 'row', alignItems: 'center' },
  keyInput: {
    flex: 1, height: 46, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12,
    paddingLeft: 14, paddingRight: 46, fontSize: 14, color: COLORS.text, backgroundColor: COLORS.surface2,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  eyeBtn: { position: 'absolute', right: 0, width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },

  segment: { flexDirection: 'row', backgroundColor: COLORS.surface3, borderRadius: 12, padding: 3, gap: 3 },
  segmentItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: 10 },
  segmentItemOn: { backgroundColor: COLORS.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, elevation: 1 },
  segmentText: { fontSize: 13, fontWeight: '600', color: COLORS.subtext },
  segmentTextOn: { color: COLORS.primary, fontWeight: '700' },
  segmentOff: { fontSize: 10, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase' },
  routeNote: { fontSize: 11, color: COLORS.muted, lineHeight: 16, marginTop: 10 },

  modelField: { marginTop: 14 },
  modelLabelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  resetText: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  modelInputWrap: {
    flexDirection: 'row', alignItems: 'center', height: 46,
    borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12,
    paddingHorizontal: 14, backgroundColor: COLORS.surface2,
  },
  modelInput: {
    flex: 1, height: '100%', fontSize: 14, color: COLORS.text, paddingVertical: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  chipRow: { flexDirection: 'row', gap: 8, paddingTop: 10, paddingBottom: 2, paddingRight: 8 },
  chip: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20,
    backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.lightOrange, borderColor: COLORS.primary },
  chipText: { fontSize: 12, color: COLORS.subtext, fontWeight: '600' },
  chipTextActive: { color: COLORS.primary, fontWeight: '700' },

  cardActions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
  testBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: COLORS.lightOrange },
  testBtnText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  linkText: { fontSize: 12, fontWeight: '600', color: COLORS.subtext },
  testResult: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 10, padding: 10, borderRadius: 10 },
  testOk: { backgroundColor: COLORS.greenBg },
  testFail: { backgroundColor: COLORS.redBg },
  testResultText: { flex: 1, fontSize: 12, fontWeight: '600', lineHeight: 17 },

  warnBox: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: COLORS.amberBg, borderRadius: 12, padding: 12, marginBottom: 14 },
  warnText: { flex: 1, fontSize: 12, color: COLORS.brown, lineHeight: 17 },

  saveBtn: { backgroundColor: COLORS.primary, borderRadius: 14, paddingVertical: 15, alignItems: 'center', marginTop: 6 },
  saveBtnText: { fontSize: 15, fontWeight: '700', color: COLORS.white },
}));
