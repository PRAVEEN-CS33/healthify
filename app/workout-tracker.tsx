import { getThemeMode, themedColors, themedStyles } from '@/constants/theme';
import { useTheme } from '@/context/ThemeContext';
import BottomSheet from '@/components/bottom-sheet';
import { useApp } from '@/context/AppContext';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Dimensions,
    Platform,
    Pressable,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import Toast from 'react-native-toast-message';

// ─── Constants ───────────────────────────────────────────────────────────────
const COLORS = themedColors({ green: '#16A34A' });

const { width: SCREEN_W } = Dimensions.get('window');
const CHART_H = 170;
const DAY_MS = 86400000;
const Y_AXIS_W = 36;
const WORKOUT_LOG_KEY = '@workout_logs';

type Range = 7 | 30 | 90;

/** Activity presets with MET values (kcal per kg per hour) for the calorie estimate. */
const ACTIVITIES: { key: string; label: string; icon: keyof typeof Ionicons.glyphMap; met: number }[] = [
    { key: 'walk', label: 'Walking', icon: 'walk-outline', met: 3.5 },
    { key: 'run', label: 'Running', icon: 'speedometer-outline', met: 9.0 },
    { key: 'cycle', label: 'Cycling', icon: 'bicycle-outline', met: 7.0 },
    { key: 'gym', label: 'Gym', icon: 'barbell-outline', met: 5.5 },
    { key: 'yoga', label: 'Yoga', icon: 'leaf-outline', met: 3.0 },
    { key: 'swim', label: 'Swimming', icon: 'water-outline', met: 7.5 },
    { key: 'hiit', label: 'HIIT', icon: 'flash-outline', met: 10.0 },
    { key: 'sport', label: 'Sports', icon: 'football-outline', met: 7.0 },
    { key: 'other', label: 'Other', icon: 'fitness-outline', met: 5.0 },
];

// ─── Types ───────────────────────────────────────────────────────────────────
type WorkoutLog = {
    id: string;
    date: string;        // toDateString()
    activity: string;    // ACTIVITIES key
    minutes: number;
    calories: number;
    note?: string;
    createdAt: number;
};

// ─── Helpers ─────────────────────────────────────────────────────────────────
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const fmtShort = (ms: number) => new Date(ms).toLocaleDateString('en', { day: 'numeric', month: 'short' });
const fmtDate = (s: string) => new Date(s).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
const weekday = (ms: number) => new Date(ms).toLocaleDateString('en', { weekday: 'short' });
const activityOf = (key: string) => ACTIVITIES.find(a => a.key === key) ?? ACTIVITIES[ACTIVITIES.length - 1];
const toast = (type: 'success' | 'error' | 'info', text1: string, text2?: string) =>
    Toast.show({ type, text1, text2, visibilityTime: 1800 });

const confirmAction = (title: string, message: string, confirmLabel: string, onConfirm: () => void) => {
    if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`)) onConfirm();
        return;
    }
    Alert.alert(title, message, [
        { text: 'Cancel', style: 'cancel' },
        { text: confirmLabel, style: 'destructive', onPress: onConfirm },
    ]);
};

// ─── Bar chart: one bar per day, ends at today, scrolls horizontally ─────────
const WorkoutBarChart = ({
    days, goal, visible,
}: {
    days: { ms: number; calories: number }[];
    goal: number;
    visible: number; // how many days fit in the viewport
}) => {
    // No tooltip until a bar is tapped.
    const [selected, setSelected] = useState<number | null>(null);
    const scrollRef = useRef<ScrollView>(null);
    const [viewW, setViewW] = useState(SCREEN_W - 24 - Y_AXIS_W);

    useEffect(() => { setSelected(null); }, [days]);

    const n = days.length;
    const slot = Math.max(10, viewW / visible);
    const barW = Math.round(slot * (visible <= 7 ? 0.5 : visible <= 30 ? 0.6 : 0.7));
    const chartW = Math.max(viewW, n * slot);
    const maxVal = Math.max(goal, ...days.map(d => d.calories), 1) * 1.15;
    const toY = (v: number) => CHART_H - (v / maxVal) * (CHART_H - 16) - 4;
    const goalY = toY(goal);
    const yLabels = [maxVal, maxVal * 0.75, maxVal * 0.5, maxVal * 0.25, 0].map(v => Math.round(v));

    // Pack bars to the right so today sits at the edge; the user scrolls left for older days.
    const offset = chartW - n * slot;
    const xOf = (i: number) => offset + i * slot + (slot - barW) / 2;

    const labelEvery = visible <= 7 ? 1 : visible <= 30 ? 5 : 15;
    const sel = selected !== null ? days[selected] : null;

    return (
        <View style={{ flexDirection: 'row' }}>
            {/* Each label sits exactly on the height of its value */}
            <View style={{ width: Y_AXIS_W, height: CHART_H }}>
                {yLabels.map((v, i) => (
                    <Text key={i} style={[st.yLabel, { position: 'absolute', top: toY(v) - 6, left: 0, right: 0, lineHeight: 12 }]}>{v}</Text>
                ))}
            </View>
            <View style={{ flex: 1 }} onLayout={e => setViewW(e.nativeEvent.layout.width)}>
                <ScrollView
                    ref={scrollRef}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    nestedScrollEnabled
                    bounces={false}
                    onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
                >
                    <View style={{ width: chartW }}>
                        <View style={{ width: chartW, height: CHART_H, overflow: 'hidden' }}>
                            <Svg width={chartW} height={CHART_H}>
                                {/* 0 baseline */}
                                <Path d={`M0,${CHART_H - 4} L${chartW},${CHART_H - 4}`} stroke={COLORS.border} strokeWidth={1} />
                                <Path d={`M0,${goalY.toFixed(1)} L${chartW},${goalY.toFixed(1)}`} stroke={COLORS.muted} strokeWidth={1.5} strokeDasharray="8,5" />
                                {days.map((d, i) => {
                                    const h = d.calories > 0 ? Math.max(CHART_H - 4 - toY(d.calories), 3) : 0;
                                    const hit = d.calories >= goal && goal > 0;
                                    const isSel = i === selected;
                                    return (
                                        <React.Fragment key={d.ms}>
                                            <Rect
                                                x={xOf(i)} y={CHART_H - 4 - h} width={barW} height={h} rx={Math.min(6, barW / 2)}
                                                fill={hit ? COLORS.green : COLORS.primary}
                                                opacity={selected === null || isSel ? 1 : 0.45}
                                            />
                                            {d.calories === 0 && (
                                                <Rect x={xOf(i)} y={CHART_H - 7} width={barW} height={3} rx={1.5} fill={COLORS.purple300} opacity={0.6} />
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                            </Svg>
                            {/* One tap area per day (SVG shapes don't receive taps on web) */}
                            {days.map((d, i) => (
                                <Pressable
                                    key={d.ms}
                                    onPress={() => setSelected(prev => (prev === i ? null : i))}
                                    style={{ position: 'absolute', left: offset + i * slot, top: 0, width: slot, height: CHART_H }}
                                    accessibilityLabel={`${fmtShort(d.ms)}: ${d.calories} cal`}
                                />
                            ))}
                            {sel && selected !== null && (
                                <View pointerEvents="none" style={[st.tooltip, { left: Math.min(Math.max(xOf(selected) + barW / 2 - 46, 4), chartW - 96) }]}>
                                    <Text style={st.tooltipMain}>{sel.calories} cal</Text>
                                    <Text style={st.tooltipSub}>{fmtShort(sel.ms)}</Text>
                                </View>
                            )}
                        </View>
                        <View style={{ height: visible <= 7 ? 30 : 18, marginTop: 4 }}>
                            {days.map((d, i) => {
                                const isToday = i === n - 1;
                                if (!isToday && (n - 1 - i) % labelEvery !== 0) return null;
                                const center = offset + i * slot + slot / 2;
                                return (
                                    <View key={d.ms} style={{ position: 'absolute', left: center - 28, width: 56, alignItems: 'center' }}>
                                        <Text style={[st.xLabel, isToday && { color: COLORS.primary, fontWeight: '700' }]}>
                                            {isToday ? 'Today' : visible <= 7 ? weekday(d.ms) : fmtShort(d.ms)}
                                        </Text>
                                        {visible <= 7 && <Text style={[st.xLabelSub, isToday && { color: COLORS.primary }]}>{fmtShort(d.ms)}</Text>}
                                    </View>
                                );
                            })}
                        </View>
                    </View>
                </ScrollView>
            </View>
        </View>
    );
};

// ─── Log Workout sheet ───────────────────────────────────────────────────────
const LogWorkoutModal = ({
    visible, onClose, onSave, bodyWeight,
}: {
    visible: boolean;
    onClose: () => void;
    onSave: (log: Omit<WorkoutLog, 'id' | 'date' | 'createdAt'>) => void;
    bodyWeight: number;
}) => {
    const [activity, setActivity] = useState('walk');
    const [minutes, setMinutes] = useState('30');
    const [calories, setCalories] = useState('');
    const [calTouched, setCalTouched] = useState(false);
    const [note, setNote] = useState('');
    const [error, setError] = useState<string | null>(null);

    const estimate = (act: string, mins: number) => Math.round(activityOf(act).met * bodyWeight * (mins / 60));

    useEffect(() => {
        if (visible) {
            setActivity('walk'); setMinutes('30'); setNote(''); setError(null); setCalTouched(false);
            setCalories(String(estimate('walk', 30)));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible]);

    const pickActivity = (key: string) => {
        setActivity(key);
        if (!calTouched) setCalories(String(estimate(key, parseFloat(minutes) || 0)));
    };
    const changeMinutes = (t: string) => {
        setMinutes(t);
        if (!calTouched) setCalories(String(estimate(activity, parseFloat(t) || 0)));
    };

    const handleSave = () => {
        const mins = parseFloat(minutes);
        const cal = parseFloat(calories);
        if (isNaN(mins) || mins <= 0) { setError('Enter the duration in minutes.'); return; }
        if (isNaN(cal) || cal <= 0) { setError('Enter the calories burned.'); return; }
        onSave({ activity, minutes: Math.round(mins), calories: Math.round(cal), note: note.trim() || undefined });
        onClose();
    };

    return (
        <BottomSheet visible={visible} onClose={onClose} sheetStyle={st.sheet}>
            <View style={st.sheetHeader}>
                <View style={st.sheetIcon}><Ionicons name="flame-outline" size={22} color={COLORS.primary} /></View>
                <Text style={st.sheetTitle}>Log Workout</Text>
                <TouchableOpacity onPress={onClose} style={st.sheetClose}><Ionicons name="close" size={22} color={COLORS.subtext} /></TouchableOpacity>
            </View>

            <Text style={st.label}>Activity</Text>
            <View style={st.chipWrap}>
                {ACTIVITIES.map(a => {
                    const on = a.key === activity;
                    return (
                        <TouchableOpacity key={a.key} style={[st.chip, on && st.chipOn]} onPress={() => pickActivity(a.key)} activeOpacity={0.7}>
                            <Ionicons name={a.icon} size={15} color={on ? COLORS.white : COLORS.primary} />
                            <Text style={[st.chipText, on && st.chipTextOn]}>{a.label}</Text>
                        </TouchableOpacity>
                    );
                })}
            </View>

            <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ flex: 1 }}>
                    <Text style={st.label}>Duration</Text>
                    <View style={st.inputRow}>
                        <TextInput
                            style={st.input} value={minutes} onChangeText={t => { changeMinutes(t); setError(null); }}
                            keyboardType="number-pad" placeholder="30" placeholderTextColor={COLORS.muted} selectTextOnFocus
                        />
                        <View style={st.unitBox}><Text style={st.unitText}>min</Text></View>
                    </View>
                </View>
                <View style={{ flex: 1 }}>
                    <Text style={st.label}>Calories</Text>
                    <View style={[st.inputRow, calTouched && { borderColor: COLORS.primary }]}>
                        <TextInput
                            style={st.input} value={calories} onChangeText={t => { setCalories(t); setCalTouched(true); setError(null); }}
                            keyboardType="number-pad" placeholder="200" placeholderTextColor={COLORS.muted} selectTextOnFocus
                        />
                        <View style={st.unitBox}><Text style={st.unitText}>cal</Text></View>
                    </View>
                </View>
            </View>
            <View style={st.hintRow}>
                <Ionicons name={calTouched ? 'create-outline' : 'sparkles-outline'} size={13} color={COLORS.muted} />
                <Text style={st.hint}>
                    {calTouched
                        ? 'Custom value. Tap to re-estimate.'
                        : `Estimated for ${bodyWeight} kg body weight · editable`}
                </Text>
                {calTouched && (
                    <TouchableOpacity onPress={() => { setCalTouched(false); setCalories(String(estimate(activity, parseFloat(minutes) || 0))); }}>
                        <Text style={st.hintAction}>Re-estimate</Text>
                    </TouchableOpacity>
                )}
            </View>

            <Text style={st.label}>Note (optional)</Text>
            <View style={st.inputRow}>
                <TextInput
                    style={[st.input, st.noteInput]} value={note} onChangeText={setNote}
                    placeholder="e.g. 5 km easy pace" placeholderTextColor={COLORS.muted}
                />
            </View>

            {error && (
                <View style={st.errorBox}>
                    <Ionicons name="alert-circle" size={16} color={COLORS.red} />
                    <Text style={st.errorText}>{error}</Text>
                </View>
            )}

            <TouchableOpacity style={st.saveBtn} onPress={handleSave}>
                <Text style={st.saveBtnText}>Save Workout</Text>
            </TouchableOpacity>
        </BottomSheet>
    );
};

// ─── Main Screen ─────────────────────────────────────────────────────────────
export default function WorkoutTrackerScreen() {
  useTheme();
    const router = useRouter();
    const { weekData, todayData, updateTracker, DAILY_GOALS } = useApp();

    const [logs, setLogs] = useState<WorkoutLog[]>([]);
    const [range, setRange] = useState<Range>(7);
    const [showLog, setShowLog] = useState(false);

    const goal = DAILY_GOALS.workout || 1;
    const todayKey = new Date().toDateString();
    const todayMs = startOfDay(new Date());

    const bodyWeight = useMemo(() => {
        if (todayData.weight && todayData.weight > 0) return todayData.weight;
        const withWeight = Object.values(weekData)
            .filter(d => d.weight && d.weight > 0)
            .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        return withWeight[0]?.weight || 70;
    }, [todayData.weight, weekData]);

    const loadLogs = useCallback(async () => {
        try {
            const s = await AsyncStorage.getItem(WORKOUT_LOG_KEY);
            const parsed: WorkoutLog[] = s ? JSON.parse(s) : [];
            setLogs(parsed.sort((a, b) => b.createdAt - a.createdAt));
        } catch { }
    }, []);
    useEffect(() => { loadLogs(); }, [loadLogs]);

    const persistLogs = async (next: WorkoutLog[]) => {
        setLogs(next);
        try { await AsyncStorage.setItem(WORKOUT_LOG_KEY, JSON.stringify(next)); } catch { }
    };

    // Daily totals: whichever is larger of the day tracker (Home's quick-add writes
    // there, and logs add to it too) and the sum of that day's logs. Taking the max
    // means a log can never be hidden by a stale or zero tracker value.
    const caloriesForDay = useCallback((key: string) => {
        const tracked = (key === todayKey ? todayData.workout : weekData[key]?.workout) || 0;
        const fromLogs = logs.filter(l => l.date === key).reduce((s, l) => s + l.calories, 0);
        return Math.max(tracked, fromLogs);
    }, [todayKey, todayData.workout, weekData, logs]);

    // Chart content covers the whole history (at least 90 days) so it scrolls back in time;
    // `range` only decides how many days are visible at once.
    const days = useMemo(() => {
        const firstMs = [
            ...Object.values(weekData).filter(d => d.workout > 0).map(d => startOfDay(new Date(d.date))),
            ...logs.map(l => startOfDay(new Date(l.date))),
        ].filter(ms => !isNaN(ms)).reduce((min, ms) => Math.min(min, ms), todayMs);
        const total = Math.max(90, Math.round((todayMs - firstMs) / DAY_MS) + 1);
        return Array.from({ length: total }, (_, i) => {
            const ms = todayMs - (total - 1 - i) * DAY_MS;
            return { ms, calories: caloriesForDay(new Date(ms).toDateString()) };
        });
    }, [weekData, logs, todayMs, caloriesForDay]);

    const todayCal = caloriesForDay(todayKey);
    const pct = Math.min(todayCal / goal, 1);

    // Week stats (last 7 days ending today)
    const last7 = Array.from({ length: 7 }, (_, i) => caloriesForDay(new Date(todayMs - (6 - i) * DAY_MS).toDateString()));
    const weekTotal = last7.reduce((a, b) => a + b, 0);
    const activeDays = last7.filter(v => v > 0).length;
    const avgPerDay = Math.round(weekTotal / 7);
    const bestDay = Math.max(...last7);
    const goalHits = last7.filter(v => v >= goal).length;

    // Streak of consecutive days (ending today or yesterday) with any workout
    let streak = 0;
    for (let i = 0; i < 365; i++) {
        const v = caloriesForDay(new Date(todayMs - i * DAY_MS).toDateString());
        if (v > 0) streak++;
        else if (i === 0) continue; // today may still be pending
        else break;
    }

    const todayMinutes = logs.filter(l => l.date === todayKey).reduce((s, l) => s + l.minutes, 0);

    const handleSave = async (data: Omit<WorkoutLog, 'id' | 'date' | 'createdAt'>) => {
        const log: WorkoutLog = { ...data, id: `${Date.now()}`, date: todayKey, createdAt: Date.now() };
        await persistLogs([log, ...logs]);
        // The log is dated today, so always add to today's tracker (even if Home is viewing another day).
        updateTracker('workout', (todayData.workout || 0) + data.calories, new Date());
        toast('success', 'Workout logged', `${activityOf(data.activity).label} · ${data.calories} cal`);
    };

    const handleDelete = (log: WorkoutLog) => {
        confirmAction('Delete workout?', `${activityOf(log.activity).label} · ${log.calories} cal on ${fmtDate(log.date)}`, 'Delete', async () => {
            await persistLogs(logs.filter(l => l.id !== log.id));
            if (log.date === todayKey) {
                updateTracker('workout', Math.max((todayData.workout || 0) - log.calories, 0), new Date());
            }
            toast('info', 'Workout removed');
        });
    };

    // Timeline grouped by date, newest first
    const grouped = useMemo(() => {
        const m = new Map<string, WorkoutLog[]>();
        logs.forEach(l => { m.set(l.date, [...(m.get(l.date) ?? []), l]); });
        return [...m.entries()].sort((a, b) => new Date(b[0]).getTime() - new Date(a[0]).getTime());
    }, [logs]);

    const ringR = 40;
    const ringCirc = 2 * Math.PI * ringR;

    return (
        <SafeAreaView style={st.safe} edges={['top', 'bottom']}>
            <StatusBar barStyle={getThemeMode() === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={COLORS.bg} />
            <View style={st.header}>
                <TouchableOpacity onPress={() => router.back()} style={st.backBtn}>
                    <Ionicons name="arrow-back" size={22} color={COLORS.text} />
                </TouchableOpacity>
                <View style={{ flex: 1, marginLeft: 4 }}>
                    <Text style={st.headerTitle}>Workout Tracker</Text>
                    <Text style={st.headerTagline}>Burn, log and keep the streak alive</Text>
                </View>
                <View style={{ width: 40 }} />
            </View>
            <View style={st.headerBorder}>
                <View style={st.headerLineLight} />
                <View style={st.headerLineDark} />
            </View>

            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
                {/* Today card */}
                <View style={st.todayCard}>
                    <View style={st.ringWrap}>
                        <Svg width={100} height={100}>
                            <Circle cx={50} cy={50} r={ringR} stroke={COLORS.border} strokeWidth={9} fill="none" />
                            <Circle
                                cx={50} cy={50} r={ringR}
                                stroke={pct >= 1 ? COLORS.green : COLORS.primary} strokeWidth={9} fill="none"
                                strokeDasharray={`${ringCirc}`} strokeDashoffset={`${ringCirc * (1 - pct)}`}
                                strokeLinecap="round" transform="rotate(-90 50 50)"
                            />
                        </Svg>
                        <View style={st.ringCenter}>
                            <Ionicons name="flame" size={18} color={pct >= 1 ? COLORS.green : COLORS.orange} />
                            <Text style={st.ringPct}>{Math.round(pct * 100)}%</Text>
                        </View>
                    </View>
                    <View style={{ flex: 1, marginLeft: 16 }}>
                        <Text style={st.todayLabel}>Today</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
                            <Text style={st.todayValue}>{todayCal}</Text>
                            <Text style={st.todayOf}>/ {goal} cal</Text>
                        </View>
                        <Text style={st.todaySub}>
                            {todayCal >= goal
                                ? '🎉 Daily goal reached!'
                                : `${goal - todayCal} cal to go${todayMinutes > 0 ? ` · ${todayMinutes} min so far` : ''}`}
                        </Text>
                        {streak > 1 && (
                            <View style={st.streakChip}>
                                <Ionicons name="flame" size={12} color={COLORS.orange} />
                                <Text style={st.streakText}>{streak}-day streak</Text>
                            </View>
                        )}
                    </View>
                </View>

                {/* Week stats */}
                <View style={st.statsRow}>
                    {[
                        { label: 'This week', value: weekTotal.toLocaleString(), unit: 'cal' },
                        { label: 'Avg / day', value: String(avgPerDay), unit: 'cal' },
                        { label: 'Best day', value: String(bestDay), unit: 'cal' },
                        { label: 'Active', value: `${activeDays}/7`, unit: `${goalHits} goal${goalHits === 1 ? '' : 's'}` },
                    ].map(sItem => (
                        <View key={sItem.label} style={st.statBox}>
                            <Text style={st.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{sItem.value}</Text>
                            <Text style={st.statUnit}>{sItem.unit}</Text>
                            <Text style={st.statLabel}>{sItem.label}</Text>
                        </View>
                    ))}
                </View>

                {/* Chart card: range + chart + legend */}
                <View style={st.chartCard}>
                <View style={st.rangeRow}>
                    <Text style={st.sectionTitle}>Calories burned</Text>
                    <View style={st.rangeTabs}>
                        {([7, 30, 90] as Range[]).map(r => (
                            <TouchableOpacity key={r} style={[st.rangeTab, range === r && st.rangeTabOn]} onPress={() => setRange(r)}>
                                <Text style={[st.rangeText, range === r && st.rangeTextOn]}>{r}D</Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                </View>
                <View style={st.chartSection}>
                    <WorkoutBarChart days={days} goal={goal} visible={range} />
                </View>
                <View style={st.legendRow}>
                    <View style={st.legendItem}><View style={[st.legendSwatch, { backgroundColor: COLORS.primary }]} /><Text style={st.legendLabel}>Burned</Text></View>
                    <View style={st.legendItem}><View style={[st.legendSwatch, { backgroundColor: COLORS.green }]} /><Text style={st.legendLabel}>Goal hit</Text></View>
                    <View style={st.legendItem}><View style={{ width: 22, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: COLORS.muted }} /><Text style={st.legendLabel}>Goal {goal} cal</Text></View>
                </View>
                </View>

                <View style={st.sectionDivider} />

                {/* Timeline */}
                <View style={st.timelineSection}>
                    <Text style={st.timelineTitle}>Workouts</Text>
                    {grouped.length === 0 ? (
                        <View style={st.emptyBox}>
                            <Ionicons name="barbell-outline" size={36} color={COLORS.gray300} />
                            <Text style={st.emptyText}>No workouts logged yet. Tap + to add one.</Text>
                        </View>
                    ) : grouped.map(([date, items], gi) => {
                        const dayTotal = items.reduce((s, l) => s + l.calories, 0);
                        return (
                            <View key={date} style={st.timelineItem}>
                                <View style={st.timelineLeft}>
                                    <View style={[st.timelineLine, { height: 18 }, gi === 0 && { opacity: 0 }]} />
                                    <View style={st.timelineDot} />
                                    <View style={[st.timelineLine, { flex: 1 }, gi === grouped.length - 1 && { opacity: 0 }]} />
                                </View>
                                <View style={st.dayCard}>
                                    <View style={st.dayHead}>
                                        <Text style={st.dayDate}>{date === todayKey ? 'Today' : fmtDate(date)}</Text>
                                        <Text style={[st.dayTotal, dayTotal >= goal && { color: COLORS.green }]}>{dayTotal} cal</Text>
                                    </View>
                                    {items.map(l => {
                                        const a = activityOf(l.activity);
                                        return (
                                            <View key={l.id} style={st.logRow}>
                                                <View style={st.logIcon}><Ionicons name={a.icon} size={18} color={COLORS.primary} /></View>
                                                <View style={{ flex: 1 }}>
                                                    <Text style={st.logName}>{a.label}</Text>
                                                    <Text style={st.logMeta}>{l.minutes} min{l.note ? ` · ${l.note}` : ''}</Text>
                                                </View>
                                                <Text style={st.logCal}>{l.calories} cal</Text>
                                                <TouchableOpacity onPress={() => handleDelete(l)} hitSlop={8} style={{ marginLeft: 8 }}>
                                                    <Ionicons name="close" size={16} color={COLORS.muted} />
                                                </TouchableOpacity>
                                            </View>
                                        );
                                    })}
                                </View>
                            </View>
                        );
                    })}
                </View>
            </ScrollView>

            <TouchableOpacity style={st.fab} onPress={() => setShowLog(true)} activeOpacity={0.85}>
                <Ionicons name="add" size={30} color={COLORS.white} />
            </TouchableOpacity>

            <LogWorkoutModal visible={showLog} onClose={() => setShowLog(false)} onSave={handleSave} bodyWeight={bodyWeight} />
        </SafeAreaView>
    );
}

// ─── Styles ──────────────────────────────────────────────────────────────────
const st = themedStyles(() => StyleSheet.create({
    safe: { flex: 1, backgroundColor: COLORS.bg },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 16, paddingBottom: 10, backgroundColor: COLORS.bg },
    backBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text },
    headerTagline: { fontSize: 13, fontWeight: '700', color: COLORS.primary, marginTop: 4 },
    headerBorder: { height: 3 },
    headerLineLight: { height: 2, backgroundColor: 'rgba(149,14,219,0.12)' },
    headerLineDark: { height: 1, backgroundColor: COLORS.primary },

    todayCard: {
        marginHorizontal: 16, marginTop: 16, backgroundColor: COLORS.surface, borderRadius: 20, padding: 16,
        borderWidth: 1, borderColor: COLORS.border, shadowColor: COLORS.primary, shadowOpacity: 0.08, shadowRadius: 10, elevation: 2,
        flexDirection: 'row', alignItems: 'center',
    },
    ringWrap: { width: 100, height: 100, alignItems: 'center', justifyContent: 'center' },
    ringCenter: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
    ringPct: { fontSize: 15, fontWeight: '900', color: COLORS.primary, marginTop: 2 },
    todayLabel: { fontSize: 11, fontWeight: '700', color: COLORS.subtext, textTransform: 'uppercase', letterSpacing: 0.7 },
    todayValue: { fontSize: 30, fontWeight: '900', color: COLORS.text },
    todayOf: { fontSize: 14, fontWeight: '600', color: COLORS.subtext },
    todaySub: { fontSize: 12, color: COLORS.subtext, marginTop: 2 },
    streakChip: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: COLORS.orangeBg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, marginTop: 8 },
    streakText: { fontSize: 11, fontWeight: '700', color: COLORS.orange },

    statsRow: { flexDirection: 'row', gap: 8, marginHorizontal: 16, marginTop: 12 },
    statBox: { flex: 1, backgroundColor: COLORS.tint, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 6, alignItems: 'center' },
    statValue: { fontSize: 17, fontWeight: '800', color: COLORS.text },
    statUnit: { fontSize: 10, color: COLORS.subtext, marginTop: 1 },
    statLabel: { fontSize: 10, fontWeight: '700', color: COLORS.primary, marginTop: 4, textTransform: 'uppercase', letterSpacing: 0.4 },

    chartCard: { marginHorizontal: 16, marginTop: 16, backgroundColor: COLORS.surface, borderRadius: 20, overflow: 'hidden', paddingBottom: 4 },
    rangeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 14, marginBottom: 8 },
    sectionTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text },
    rangeTabs: { flexDirection: 'row', backgroundColor: COLORS.surface3, borderRadius: 10, padding: 3, gap: 2 },
    rangeTab: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
    rangeTabOn: { backgroundColor: COLORS.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, elevation: 1 },
    rangeText: { fontSize: 12, fontWeight: '700', color: COLORS.subtext },
    rangeTextOn: { color: COLORS.primary },

    chartSection: { paddingHorizontal: 12 },
    yLabel: { fontSize: 10, color: COLORS.muted, textAlign: 'right', paddingRight: 4 },
    xLabel: { fontSize: 10, color: COLORS.muted },
    xLabelSub: { fontSize: 9, color: COLORS.purple400, marginTop: 1 },
    tooltip: { position: 'absolute', top: 6, width: 92, backgroundColor: 'rgba(0,0,0,0.78)', borderRadius: 8, paddingVertical: 5, alignItems: 'center' },
    tooltipMain: { fontSize: 12, fontWeight: '800', color: COLORS.white },
    tooltipSub: { fontSize: 9, color: COLORS.border, marginTop: 1 },
    legendRow: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingVertical: 10, flexWrap: 'wrap' },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    legendSwatch: { width: 12, height: 12, borderRadius: 3 },
    legendLabel: { fontSize: 12, color: COLORS.subtext },
    sectionDivider: { height: 12 },

    timelineSection: { marginHorizontal: 16, marginBottom: 16, padding: 20, backgroundColor: COLORS.surface, borderRadius: 20 },
    timelineTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text, marginBottom: 16 },
    emptyBox: { alignItems: 'center', padding: 28 },
    emptyText: { color: COLORS.muted, fontSize: 13, textAlign: 'center', marginTop: 8 },
    timelineItem: { flexDirection: 'row', alignItems: 'stretch' },
    timelineLeft: { width: 24, alignItems: 'center' },
    timelineDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: COLORS.primary, borderWidth: 2, borderColor: COLORS.surface },
    timelineLine: { width: 2, backgroundColor: COLORS.purple300 },
    dayCard: { flex: 1, backgroundColor: COLORS.surface2, borderRadius: 16, padding: 14, marginLeft: 10, marginBottom: 10, borderWidth: 1, borderColor: COLORS.borderLight },
    dayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
    dayDate: { fontSize: 13, fontWeight: '700', color: COLORS.subtext },
    dayTotal: { fontSize: 15, fontWeight: '800', color: COLORS.primary },
    logRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderTopWidth: 1, borderTopColor: COLORS.borderLight },
    logIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: COLORS.lightPurple, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
    logName: { fontSize: 14, fontWeight: '700', color: COLORS.text },
    logMeta: { fontSize: 12, color: COLORS.subtext, marginTop: 1 },
    logCal: { fontSize: 14, fontWeight: '800', color: COLORS.text },

    fab: {
        position: 'absolute', bottom: Platform.OS === 'ios' ? 40 : 28, right: 24, width: 60, height: 60, borderRadius: 30,
        backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center',
        shadowColor: COLORS.primary, shadowOpacity: 0.45, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 10,
    },

    sheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: Platform.OS === 'ios' ? 44 : 28 },
    sheetHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
    sheetIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.lightPurple, alignItems: 'center', justifyContent: 'center' },
    sheetTitle: { flex: 1, fontSize: 18, fontWeight: '700', color: COLORS.text, marginLeft: 12 },
    sheetClose: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
    label: { fontSize: 13, fontWeight: '600', color: COLORS.subtext, marginBottom: 8, marginTop: 4 },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 36, borderRadius: 18, borderWidth: 1.5, borderColor: COLORS.purple200, backgroundColor: COLORS.tint },
    chipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
    chipText: { fontSize: 13, fontWeight: '600', color: COLORS.primary },
    chipTextOn: { color: COLORS.white },
    inputRow: {
        flexDirection: 'row', alignItems: 'center', height: 52, borderWidth: 1.5, borderColor: COLORS.border,
        borderRadius: 14, backgroundColor: COLORS.surface2, overflow: 'hidden',
    },
    input: {
        flex: 1, minWidth: 0, height: 52, paddingHorizontal: 14, fontSize: 18, fontWeight: '700', color: COLORS.text,
        ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
    },
    unitBox: { height: '100%', paddingHorizontal: 12, minWidth: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surface3, borderLeftWidth: 1, borderLeftColor: COLORS.border },
    unitText: { fontSize: 13, fontWeight: '700', color: COLORS.subtext },
    hintRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8, marginBottom: 6 },
    hint: { fontSize: 11, color: COLORS.muted, flex: 1 },
    hintAction: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
    noteInput: { fontSize: 15, fontWeight: '500' },
    errorBox: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: COLORS.redBg, borderRadius: 12, padding: 10, marginTop: 6 },
    errorText: { fontSize: 13, color: COLORS.red, flex: 1, fontWeight: '600' },
    saveBtn: { backgroundColor: COLORS.primary, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: 20, height: 54 },
    saveBtnText: { fontSize: 17, fontWeight: '700', color: COLORS.white },
}));
