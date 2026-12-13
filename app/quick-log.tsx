import { aiItemToFood, FoodItemInput } from '@/constants/foodItems';
import { pickMeal } from '@/constants/mealPick';
import { themedColors, themedStyles } from '@/constants/theme';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { loadAIConfig, providerOrderFor } from '@/services/aiConfig';
import { analyzeBulkFood, transcribeAudio } from '@/services/geminiService';
import { Ionicons } from '@expo/vector-icons';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, SafeAreaView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

const COLORS = themedColors({ green: '#16A34A' });

/**
 * Voice quick log, opened from the home-screen widget (healthify://quick-log).
 * Hold the mic, say what you ate, release: the words are transcribed, the foods
 * and calories worked out, and the items added to the meal nearest to now.
 * The result shows for a few seconds with Undo, then the app goes to Home.
 */
type Phase = 'ready' | 'recording' | 'working' | 'done' | 'error' | 'no-ai';

const AUTO_CLOSE_MS = 6000;
const MIN_HOLD_MS = 600;

export default function QuickLogScreen() {
  useTheme();
  const router = useRouter();
  const { mealConfigs, addMultipleFoodsToMeal, removeFoodFromMeal } = useApp();

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [phase, setPhase] = useState<Phase>('ready');
  const [status, setStatus] = useState('');
  const [heard, setHeard] = useState('');
  const [result, setResult] = useState<{ meal: string; items: FoodItemInput[]; ids: string[] } | null>(null);
  const [undone, setUndone] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const holdStart = useRef(0);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pulse = useRef(new Animated.Value(1)).current;

  // No AI key: say so instead of failing after the user has spoken.
  useEffect(() => {
    loadAIConfig().then(cfg => {
      if (providerOrderFor(cfg, 'voice').length === 0 || providerOrderFor(cfg, 'text').length === 0) setPhase('no-ai');
    }).catch(() => { });
  }, []);

  useEffect(() => () => {
    if (tick.current) clearInterval(tick.current);
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const goHome = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    router.replace('/');
  }, [router]);

  const scheduleClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(goHome, AUTO_CLOSE_MS);
  };

  // ── Hold to record ──────────────────────────────────────────────────────────
  const startRecording = async () => {
    if (phase !== 'ready' && phase !== 'error' && phase !== 'done') return;
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) { setPhase('error'); setStatus('Microphone access is needed. Allow it in your phone settings.'); return; }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      holdStart.current = Date.now();
      setHeard(''); setResult(null); setUndone(false); setSeconds(0);
      setPhase('recording'); setStatus('Listening… release when done');
      tick.current = setInterval(() => setSeconds(Math.round((Date.now() - holdStart.current) / 1000)), 500);
      Animated.loop(Animated.sequence([
        Animated.timing(pulse, { toValue: 1.12, duration: 600, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 600, useNativeDriver: true }),
      ])).start();
    } catch (e: any) {
      setPhase('error'); setStatus(e?.message || 'Could not start recording.');
    }
  };

  const stopRecording = async () => {
    if (phase !== 'recording') return;
    if (tick.current) { clearInterval(tick.current); tick.current = null; }
    pulse.stopAnimation(); pulse.setValue(1);
    const held = Date.now() - holdStart.current;
    setPhase('working');
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false }).catch(() => { });
      if (held < MIN_HOLD_MS) throw new Error('Hold the mic while you speak, then let go.');
      const uri = recorder.uri;
      if (!uri) throw new Error('No audio was captured.');
      const blob = await (await fetch(uri)).blob();
      if (blob.size < 1200) throw new Error('That was too short. Hold the mic and describe your meal.');
      const base64 = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onloadend = () => resolve(String(r.result || '').split(',')[1] || '');
        r.onerror = () => reject(new Error('Could not read the recording.'));
        r.readAsDataURL(blob);
      });
      const mimeType = blob.type || (uri.endsWith('.m4a') ? 'audio/m4a' : uri.endsWith('.webm') ? 'audio/webm' : 'audio/mp4');
      const ext = mimeType.includes('webm') ? 'webm' : mimeType.includes('wav') ? 'wav' : mimeType.includes('mp4') || mimeType.includes('m4a') ? 'm4a' : 'ogg';

      setStatus('Working out what you said…');
      const spoken = await transcribeAudio({ uri, base64, mimeType, fileName: `voice.${ext}` });
      setHeard(spoken);

      setStatus('Counting the calories…');
      const data = await analyzeBulkFood(spoken);
      const items = (data?.foods || []).map(aiItemToFood);
      if (items.length === 0) throw new Error(`I heard "${spoken}" but couldn't identify any food. Try naming the dishes and amounts.`);

      const meal = pickMeal(mealConfigs, spoken) ?? mealConfigs[0]?.name;
      if (!meal) throw new Error('No meals are set up. Add one in Profile → Meals.');
      // Always today's day, even if the app was left viewing another date.
      const ids = addMultipleFoodsToMeal(meal, items, new Date());
      setResult({ meal, items, ids });
      setPhase('done'); setStatus('');
      scheduleClose();
    } catch (e: any) {
      setPhase('error'); setStatus(e?.message || 'Something went wrong. Try again.');
    }
  };

  const undo = () => {
    if (!result) return;
    result.ids.forEach(id => removeFoodFromMeal(result.meal, id, new Date()));
    setUndone(true);
    if (closeTimer.current) clearTimeout(closeTimer.current);
  };

  const total = result ? result.items.reduce((s, i) => s + i.calories, 0) : 0;
  const busy = phase === 'working';
  const micColor = phase === 'recording' ? COLORS.red : COLORS.primary;

  return (
    <SafeAreaView style={st.safe}>
      <StatusBar barStyle="light-content" />
      <View style={st.header}>
        <TouchableOpacity onPress={goHome} style={st.closeBtn} hitSlop={10} accessibilityLabel="Close">
          <Ionicons name="close" size={26} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={st.title}>Quick log</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={st.body}>
        {phase === 'no-ai' ? (
          <View style={st.card}>
            <Ionicons name="key-outline" size={32} color={COLORS.primary} />
            <Text style={st.cardTitle}>Add an AI key first</Text>
            <Text style={st.cardText}>Voice logging needs a Gemini or Groq key. Add one under Profile → Settings, then come back.</Text>
            <TouchableOpacity style={st.primaryBtn} onPress={() => router.replace('/profile')}>
              <Text style={st.primaryBtnText}>Open Profile</Text>
            </TouchableOpacity>
          </View>
        ) : phase === 'done' && result ? (
          <View style={st.card}>
            <View style={[st.badge, undone && { backgroundColor: COLORS.surface3 }]}>
              <Ionicons name={undone ? 'arrow-undo' : 'checkmark'} size={18} color={undone ? COLORS.subtext : COLORS.white} />
            </View>
            <Text style={st.cardTitle}>{undone ? 'Removed' : `Added to ${result.meal}`}</Text>
            {result.items.map((it, i) => (
              <View key={i} style={st.itemRow}>
                <Text style={st.itemName} numberOfLines={1}>{it.quantity} {it.unit} {it.name}</Text>
                <Text style={st.itemCal}>{it.calories} Cal</Text>
              </View>
            ))}
            <View style={[st.itemRow, st.totalRow]}>
              <Text style={st.totalLabel}>Total</Text>
              <Text style={st.totalCal}>{total} Cal</Text>
            </View>
            {heard ? <Text style={st.heard}>“{heard}”</Text> : null}
            <View style={st.actions}>
              {!undone && (
                <TouchableOpacity style={st.secondaryBtn} onPress={undo}>
                  <Ionicons name="arrow-undo-outline" size={16} color={COLORS.primary} />
                  <Text style={st.secondaryBtnText}>Undo</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={st.primaryBtn} onPress={goHome}>
                <Text style={st.primaryBtnText}>{undone ? 'Close' : 'Done'}</Text>
              </TouchableOpacity>
            </View>
            {!undone && <Text style={st.hint}>Closes by itself in a few seconds</Text>}
          </View>
        ) : (
          <>
            <Text style={st.prompt}>
              {phase === 'recording' ? `${seconds}s` : busy ? ' ' : 'Hold the mic and say what you ate'}
            </Text>
            <Text style={st.example}>{phase === 'ready' ? 'e.g. “two idli with sambar and a coffee”' : phase === 'error' ? 'Hold the mic to try again' : status}</Text>

            <Animated.View style={{ transform: [{ scale: pulse }] }}>
              <Pressable
                onPressIn={startRecording}
                onPressOut={stopRecording}
                disabled={busy}
                style={({ pressed }) => [st.mic, { backgroundColor: micColor }, pressed && { opacity: 0.9 }]}
                accessibilityLabel="Hold to speak"
              >
                {busy ? <ActivityIndicator color={COLORS.white} size="large" /> : <Ionicons name="mic" size={56} color={COLORS.white} />}
              </Pressable>
            </Animated.View>

            {phase === 'error' && (
              <View style={st.errorBox}>
                <Ionicons name="alert-circle" size={18} color={COLORS.red} />
                <Text style={st.errorText}>{status}</Text>
              </View>
            )}
            {heard && phase === 'working' ? <Text style={st.heard}>“{heard}”</Text> : null}
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const st = themedStyles(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 12, paddingBottom: 6 },
  closeBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, gap: 18 },
  prompt: { fontSize: 22, fontWeight: '800', color: COLORS.text, textAlign: 'center' },
  example: { fontSize: 14, color: COLORS.subtext, textAlign: 'center', minHeight: 20 },
  mic: { width: 150, height: 150, borderRadius: 75, alignItems: 'center', justifyContent: 'center', marginVertical: 16,
    shadowColor: COLORS.primary, shadowOpacity: 0.35, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
  errorBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: COLORS.surface, borderRadius: 12, padding: 12, maxWidth: 340 },
  errorText: { flex: 1, color: COLORS.text, fontSize: 13, lineHeight: 18 },
  heard: { fontSize: 13, color: COLORS.subtext, fontStyle: 'italic', textAlign: 'center', marginTop: 4 },
  card: { width: '100%', maxWidth: 380, backgroundColor: COLORS.surface, borderRadius: 20, padding: 20, alignItems: 'center', gap: 10, borderWidth: 1, borderColor: COLORS.borderLight },
  badge: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.green, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text, textAlign: 'center' },
  cardText: { fontSize: 14, color: COLORS.subtext, textAlign: 'center', lineHeight: 20 },
  itemRow: { flexDirection: 'row', alignItems: 'center', width: '100%', gap: 12, paddingVertical: 6 },
  itemName: { flex: 1, fontSize: 14, color: COLORS.text, textTransform: 'capitalize' },
  itemCal: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  totalRow: { borderTopWidth: 1, borderTopColor: COLORS.border, marginTop: 2 },
  totalLabel: { flex: 1, fontSize: 14, fontWeight: '800', color: COLORS.text },
  totalCal: { fontSize: 16, fontWeight: '800', color: COLORS.primary },
  actions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  primaryBtn: { paddingHorizontal: 22, height: 44, borderRadius: 22, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: COLORS.white, fontWeight: '800', fontSize: 15 },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 18, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: COLORS.purple300, backgroundColor: COLORS.tint },
  secondaryBtnText: { color: COLORS.primary, fontWeight: '800', fontSize: 15 },
  hint: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
}));
