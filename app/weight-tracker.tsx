import { getThemeMode, themedColors, themedStyles } from '@/constants/theme';
import { useTheme } from '@/context/ThemeContext';
import BottomSheet from '@/components/bottom-sheet';
import { useApp } from '@/context/AppContext';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Animated,
    Dimensions,
    Image,
    Modal,
    PanResponder,
    Platform,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, {
    Circle,
    Defs,
    LinearGradient,
    Path,
    Polyline,
    Rect,
    Stop,
} from 'react-native-svg';
import Toast from 'react-native-toast-message';

// ─── Constants ───────────────────────────────────────────────────────────────
const COLORS = themedColors({ green: '#16A34A' });

const { width: SCREEN_W } = Dimensions.get('window');
const CHART_H = 180;
const CHART_PAD_X = 14;     // inner horizontal padding so edge points aren't clipped
const DAY_PX = 26;          // horizontal pixels per calendar day
const MIN_TICK_GAP = 64;    // minimum px between x-axis labels
const DAY_MS = 86400000;
const Y_AXIS_W = 32;

const WEIGHT_LOG_KEY = '@weight_logs';
const WEIGHT_GOAL_KEY = '@weight_goal_config';

// ─── Types ───────────────────────────────────────────────────────────────────
type WeightEntry = { date: string; weight: number; photos?: string[]; photo?: string | null /* legacy */ };
type PhotoSlide = { uri: string; weight: number; date: string };
const MAX_PHOTOS = 5;
const photosOf = (e: WeightEntry): string[] => e.photos ?? (e.photo ? [e.photo] : []);
type GoalDirection = 'lose' | 'gain';
type GoalConfig = {
    target: number;
    weeklyRate: number;      // kg per week the user aims to change
    startWeight: number;     // weight when this goal was set
    startDate: string;       // toDateString() of when it was set
    reachedAt?: string | null;
};

// ─── Helpers ─────────────────────────────────────────────────────────────────
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const fmtDate = (dateStr: string) =>
    new Date(dateStr).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtShort = (dateStr: string | number) =>
    new Date(dateStr).toLocaleDateString('en', { day: 'numeric', month: 'short' });
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Works on web too: RN's Alert is a no-op in the browser. */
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

const toast = (type: 'success' | 'error' | 'info', text1: string, text2?: string) =>
    Toast.show({ type, text1, text2, visibilityTime: 1800 });

// ─── Date-based, scrollable line chart ────────────────────────────────────────
/**
 * X axis is real time: from the first entry to today (never past today).
 * Scrolls horizontally when the span is wider than the viewport and opens
 * scrolled to the right edge (today).
 */
const WeightLineChart = ({
    entries,
    goalWeight,
}: {
    entries: WeightEntry[];
    goalWeight?: number;
}) => {
    const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
    const [viewW, setViewW] = useState(SCREEN_W - 24 - Y_AXIS_W);
    const scrollRef = useRef<ScrollView>(null);
    const scrollX = useRef(0);
    const [atStart, setAtStart] = useState(false);
    const [atEnd, setAtEnd] = useState(true);
    const ptsRef = useRef<{ x: number; y: number }[]>([]);

    useEffect(() => {
        setSelectedIdx(entries.length > 0 ? entries.length - 1 : null);
    }, [entries]);

    const pickClosest = (x: number) => {
        let minDist = Infinity;
        let closest = 0;
        ptsRef.current.forEach((p, i) => {
            const d = Math.abs(p.x - x);
            if (d < minDist) { minDist = d; closest = i; }
        });
        if (ptsRef.current.length) setSelectedIdx(closest);
    };

    // Tap selects a point; a drag hands control back to the ScrollView so the chart can pan.
    const panResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: () => false,
            onPanResponderTerminationRequest: () => true,
            onPanResponderGrant: (e) => pickClosest(e.nativeEvent.locationX),
        })
    ).current;

    const todayMs = startOfDay(new Date());
    // Start at the first entry or 30 days back, whichever is earlier, so there is always a past to pan into.
    const firstMs = Math.min(entries.length ? startOfDay(new Date(entries[0].date)) : todayMs, todayMs - 29 * DAY_MS);
    const spanDays = Math.max(1, Math.round((todayMs - firstMs) / DAY_MS));
    const chartW = Math.max(viewW, spanDays * DAY_PX + CHART_PAD_X * 2);
    const plotW = chartW - CHART_PAD_X * 2;
    const pxPerDay = plotW / spanDays;

    const geometry = useMemo(() => {
        if (entries.length === 0) return null;
        const weights = entries.map(e => e.weight);
        const allValues = goalWeight ? [...weights, goalWeight] : weights;
        const rawMin = Math.min(...allValues);
        const rawMax = Math.max(...allValues);
        const pad = Math.max((rawMax - rawMin) * 0.3, 1.5);
        const minW = rawMin - pad;
        const maxW = rawMax + pad;
        const range = maxW - minW || 1;

        const toX = (ms: number) => CHART_PAD_X + ((ms - firstMs) / DAY_MS) * pxPerDay;
        const toY = (w: number) => CHART_H - ((w - minW) / range) * (CHART_H - 24) - 12;
        const pts = entries.map(e => ({ x: toX(startOfDay(new Date(e.date))), y: toY(e.weight) }));

        const steps = 4;
        const yLabels = Array.from({ length: steps + 1 }, (_, i) => round1(minW + (range / steps) * i)).reverse();

        // X ticks: every `step` days so labels stay at least MIN_TICK_GAP apart; always include today.
        const step = Math.max(1, Math.ceil(MIN_TICK_GAP / pxPerDay));
        const ticks: { x: number; label: string; today?: boolean }[] = [];
        for (let d = 0; d < spanDays; d += step) {
            const ms = firstMs + d * DAY_MS;
            const x = toX(ms);
            if (toX(todayMs) - x < MIN_TICK_GAP * 0.8) break; // leave room for the "Today" label
            ticks.push({ x, label: fmtShort(ms) });
        }
        ticks.push({ x: toX(todayMs), label: 'Today', today: true });

        return { pts, toX, toY, yLabels, ticks, goalY: goalWeight !== undefined ? toY(goalWeight) : null };
    }, [entries, goalWeight, firstMs, todayMs, pxPerDay, spanDays]);

    if (!geometry) {
        return (
            <View style={st.chartEmpty}>
                <Ionicons name="scale-outline" size={36} color={COLORS.gray300} />
                <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 8 }}>No weight entries yet</Text>
                <Text style={{ color: COLORS.purple400, fontSize: 12, marginTop: 4 }}>Tap + to log your first weight</Text>
            </View>
        );
    }

    const { pts, toX, yLabels, ticks, goalY } = geometry;
    ptsRef.current = pts;
    const todayX = toX(todayMs);

    const polylinePoints = pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPath = pts.length > 1
        ? `M${pts[0].x.toFixed(1)},${CHART_H} ` +
        pts.map(p => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') +
        ` L${pts[pts.length - 1].x.toFixed(1)},${CHART_H} Z`
        : null;

    const selEntry = selectedIdx !== null ? entries[selectedIdx] : null;
    const selPt = selectedIdx !== null ? pts[selectedIdx] : null;
    const tooltipW = 92;
    const tooltipH = 40;
    const tx = selPt ? Math.min(Math.max(selPt.x - tooltipW / 2, 4), chartW - tooltipW - 4) : 0;
    const ty = selPt ? Math.max(selPt.y - tooltipH - 10, 4) : 0;

    const page = Math.max(viewW - 40, DAY_PX * 7);
    const stepBy = (dir: -1 | 1) => {
        const max = Math.max(0, chartW - viewW);
        const x = Math.min(max, Math.max(0, scrollX.current + dir * page));
        scrollRef.current?.scrollTo({ x, animated: true });
    };

    return (
        <View>
        {/* Step through time: back into the past freely, forward only up to today */}
        {chartW > viewW + 2 && (
            <View style={st.chartNav}>
                <TouchableOpacity onPress={() => stepBy(-1)} disabled={atStart} style={[st.chartNavBtn, atStart && { opacity: 0.3 }]} hitSlop={8} accessibilityLabel="Earlier">
                    <Ionicons name="chevron-back" size={18} color={COLORS.text} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => stepBy(1)} disabled={atEnd} style={[st.chartNavBtn, atEnd && { opacity: 0.3 }]} hitSlop={8} accessibilityLabel="Later">
                    <Ionicons name="chevron-forward" size={18} color={COLORS.text} />
                </TouchableOpacity>
            </View>
        )}
        <View style={{ flexDirection: 'row' }}>
            {/* Fixed Y-axis */}
            <View style={{ width: Y_AXIS_W, height: CHART_H, justifyContent: 'space-between', paddingVertical: 6 }}>
                {yLabels.map((v, i) => (
                    <Text key={i} style={st.yLabel}>{Math.round(v)}</Text>
                ))}
            </View>

            {/* Chart + x labels scroll together */}
            <View style={{ flex: 1 }} onLayout={e => setViewW(e.nativeEvent.layout.width)}>
                <ScrollView
                    ref={scrollRef}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    nestedScrollEnabled
                    directionalLockEnabled
                    bounces={false}
                    onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
                    onScroll={e => {
                        const x = e.nativeEvent.contentOffset.x;
                        scrollX.current = x;
                        setAtStart(x <= 2);
                        setAtEnd(x >= chartW - viewW - 2);
                    }}
                    scrollEventThrottle={32}
                >
                    <View style={{ width: chartW }}>
                        <View
                            style={{ width: chartW, height: CHART_H, backgroundColor: COLORS.chartBg, borderRadius: 14, overflow: 'hidden' }}
                            {...panResponder.panHandlers}
                        >
                            <Svg width={chartW} height={CHART_H}>
                                <Defs>
                                    <LinearGradient id="wg2" x1="0" y1="0" x2="0" y2="1">
                                        <Stop offset="0" stopColor={COLORS.primary} stopOpacity="0.25" />
                                        <Stop offset="1" stopColor={COLORS.primary} stopOpacity="0.02" />
                                    </LinearGradient>
                                </Defs>

                                {areaPath && <Path d={areaPath} fill="url(#wg2)" />}

                                {/* Goal line */}
                                {goalY !== null && (
                                    <Path
                                        d={`M0,${goalY.toFixed(1)} L${chartW},${goalY.toFixed(1)}`}
                                        stroke={COLORS.muted} strokeWidth={1.5} strokeDasharray="8,5"
                                    />
                                )}

                                {/* Today marker */}
                                <Path
                                    d={`M${todayX.toFixed(1)},0 L${todayX.toFixed(1)},${CHART_H}`}
                                    stroke={COLORS.primary} strokeWidth={1} strokeOpacity="0.25"
                                />

                                {/* Selected vertical guide */}
                                {selPt && (
                                    <Path
                                        d={`M${selPt.x.toFixed(1)},0 L${selPt.x.toFixed(1)},${CHART_H}`}
                                        stroke={COLORS.primary} strokeWidth={1} strokeDasharray="4,3" strokeOpacity="0.4"
                                    />
                                )}

                                {pts.length > 1 && (
                                    <Polyline
                                        points={polylinePoints} fill="none" stroke={COLORS.primary}
                                        strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round"
                                    />
                                )}

                                {pts.map((p, i) => {
                                    const isLast = i === pts.length - 1;
                                    const isSel = i === selectedIdx;
                                    return (
                                        <Circle
                                            key={i} cx={p.x} cy={p.y}
                                            r={isSel ? 7 : (isLast ? 6 : 3.5)}
                                            fill={isLast ? '#FF4444' : (isSel ? COLORS.primary : COLORS.white)}
                                            stroke={isLast ? '#FF4444' : COLORS.primary}
                                            strokeWidth={2}
                                        />
                                    );
                                })}

                                {selPt && (
                                    <Rect x={tx} y={ty} width={tooltipW} height={tooltipH} rx={8} fill="rgba(0,0,0,0.78)" />
                                )}
                            </Svg>

                            {selPt && selEntry && (
                                <View style={[st.tooltip, { left: tx, top: ty, width: tooltipW, height: tooltipH }]} pointerEvents="none">
                                    <Text style={st.tooltipWeight}>{selEntry.weight} kg</Text>
                                    <Text style={st.tooltipDate}>{fmtShort(selEntry.date)}, {new Date(selEntry.date).getFullYear()}</Text>
                                </View>
                            )}
                        </View>

                        {/* X-axis labels, positioned by date */}
                        <View style={{ height: 20, marginTop: 4 }}>
                            {ticks.map((t, i) => (
                                <Text
                                    key={i}
                                    style={[
                                        st.xLabel,
                                        { position: 'absolute', left: t.x - 30, width: 60, textAlign: 'center' },
                                        t.today && { color: COLORS.primary, fontWeight: '700' },
                                    ]}
                                >
                                    {t.label}
                                </Text>
                            ))}
                        </View>
                    </View>
                </ScrollView>
            </View>
        </View>
        </View>
    );
};

// ─── Simple Slider ───────────────────────────────────────────────────────────
const SimpleSlider = ({
    value, min, max, step, onChange,
}: {
    value: number; min: number; max: number; step: number; onChange: (v: number) => void;
}) => {
    const sliderWidth = SCREEN_W - 96;
    const pct = (value - min) / (max - min);

    const handle = (locationX: number) => {
        const x = Math.max(0, Math.min(locationX, sliderWidth));
        const raw = min + (x / sliderWidth) * (max - min);
        const stepped = Math.round(raw / step) * step;
        onChange(Math.max(min, Math.min(max, +stepped.toFixed(1))));
    };

    const pan = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: () => true,
            onPanResponderGrant: (e) => handle(e.nativeEvent.locationX),
            onPanResponderMove: (e) => handle(e.nativeEvent.locationX),
        })
    ).current;

    return (
        <View style={{ paddingVertical: 8 }}>
            <View style={{ height: 36, justifyContent: 'center' }} {...pan.panHandlers}>
                <View style={{ height: 6, backgroundColor: COLORS.purple200, borderRadius: 3, width: sliderWidth }}>
                    <View style={{ height: 6, width: `${pct * 100}%`, backgroundColor: COLORS.primary, borderRadius: 3 }} />
                </View>
                <View
                    pointerEvents="none"
                    style={{
                        position: 'absolute', left: pct * sliderWidth - 14,
                        width: 28, height: 28, borderRadius: 14,
                        backgroundColor: COLORS.surface, borderWidth: 3, borderColor: COLORS.primary,
                        shadowColor: COLORS.primary, shadowOpacity: 0.3, shadowRadius: 6, elevation: 4,
                    }}
                />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', width: sliderWidth, marginTop: 2 }}>
                {[0, 0.5, 1, 1.5, 2].map(v => (
                    <Text key={v} style={{ fontSize: 10, color: COLORS.subtext }}>{v}</Text>
                ))}
            </View>
        </View>
    );
};

// ─── Goal Modal (set / update) ────────────────────────────────────────────────
const GoalModal = ({
    visible, mode, onClose, onSave, existing, latestWeight,
}: {
    visible: boolean;
    mode: 'new' | 'edit';
    onClose: () => void;
    onSave: (current: number, target: number, weeklyRate: number) => void;
    existing: GoalConfig | null;
    latestWeight: number;
}) => {
    const [curW, setCurW] = useState('');
    const [targetW, setTargetW] = useState('');
    const [rate, setRate] = useState(0.5);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (visible) {
            setCurW(latestWeight > 0 ? String(latestWeight) : '');
            setTargetW(mode === 'edit' && existing ? String(existing.target) : '');
            setRate(existing?.weeklyRate || 0.5);
            setError(null);
        }
    }, [visible, mode, existing, latestWeight]);

    const cur = parseFloat(curW);
    const target = parseFloat(targetW);
    const valid = !isNaN(cur) && !isNaN(target) && cur > 0 && target > 0;
    const direction: GoalDirection = valid && target > cur ? 'gain' : 'lose';
    const toChange = valid ? Math.abs(cur - target) : 0;
    const weeksEst = rate > 0 && toChange > 0 ? Math.ceil(toChange / rate) : 0;
    const etaDate = weeksEst > 0 ? new Date(Date.now() + weeksEst * 7 * DAY_MS) : null;

    const handleSave = () => {
        if (isNaN(cur) || cur <= 0 || cur > 500) { setError('Enter a valid current weight (e.g. 76.0).'); return; }
        if (isNaN(target) || target <= 0 || target > 500) { setError('Enter a valid target weight (e.g. 70.0).'); return; }
        if (Math.abs(cur - target) < 0.1) { setError('Target must be different from your current weight.'); return; }
        setError(null);
        onSave(round1(cur), round1(target), rate);
    };

    return (
        <BottomSheet visible={visible} onClose={onClose} sheetStyle={st.goalSheet}>
            <View style={st.logHeader}>
                <View style={st.logIconWrap}>
                    <Ionicons name="flag-outline" size={22} color={COLORS.primary} />
                </View>
                <Text style={st.logTitle}>{mode === 'edit' ? 'Update Goal' : 'Set New Goal'}</Text>
                <TouchableOpacity onPress={onClose} style={st.logClose}>
                    <Ionicons name="close" size={22} color={COLORS.subtext} />
                </TouchableOpacity>
            </View>

            <View style={st.logInputGroup}>
                <Text style={st.logLabel}>Current Weight</Text>
                <View style={st.logInputRow}>
                    <TextInput
                        style={st.logInput} value={curW} onChangeText={t => { setCurW(t); setError(null); }}
                        keyboardType="decimal-pad" placeholder="e.g. 76.0" placeholderTextColor={COLORS.muted}
                    />
                    <View style={st.logUnit}><Text style={st.logUnitText}>kg</Text></View>
                </View>
            </View>

            <View style={st.logInputGroup}>
                <Text style={st.logLabel}>Target Weight</Text>
                <View style={st.logInputRow}>
                    <TextInput
                        style={st.logInput} value={targetW} onChangeText={t => { setTargetW(t); setError(null); }}
                        keyboardType="decimal-pad" placeholder="e.g. 70.0" placeholderTextColor={COLORS.muted}
                        autoFocus={mode === 'new'}
                    />
                    <View style={st.logUnit}><Text style={st.logUnitText}>kg</Text></View>
                </View>
            </View>

            <View style={st.logInputGroup}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <Text style={st.logLabel}>Target {direction === 'gain' ? 'Gain' : 'Loss'} Per Week</Text>
                    <View style={st.sliderValueBadge}>
                        <Text style={st.sliderValueText}>{rate.toFixed(1)} kg / week</Text>
                    </View>
                </View>
                <SimpleSlider value={rate} min={0.1} max={2} step={0.1} onChange={setRate} />
            </View>

            {valid && toChange >= 0.1 && weeksEst > 0 && etaDate && (
                <View style={st.estimateBox}>
                    <Ionicons name="time-outline" size={16} color={COLORS.primary} />
                    <Text style={st.estimateText}>
                        {direction === 'gain' ? 'Gain' : 'Lose'} <Text style={st.estimateStrong}>{round1(toChange)} kg</Text> in about{' '}
                        <Text style={st.estimateStrong}>{weeksEst} week{weeksEst !== 1 ? 's' : ''}</Text> · around {fmtShort(etaDate.getTime())}
                    </Text>
                </View>
            )}

            {mode === 'edit' && existing && (
                <Text style={st.goalNote}>
                    Progress keeps counting from {fmtShort(existing.startDate)} ({existing.startWeight} kg). Use Reset Goal to start fresh.
                </Text>
            )}

            {error && (
                <View style={st.errorBox}>
                    <Ionicons name="alert-circle" size={16} color={COLORS.red} />
                    <Text style={st.errorText}>{error}</Text>
                </View>
            )}

            <TouchableOpacity style={st.logSaveBtn} onPress={handleSave}>
                <Text style={st.logSaveBtnText}>{mode === 'edit' ? 'Save Goal' : 'Start Goal'}</Text>
            </TouchableOpacity>
        </BottomSheet>
    );
};

// ─── Log Weight Modal (FAB) ───────────────────────────────────────────────────
const LogWeightModal = ({
    visible, onClose, onSave, initialValue,
}: {
    visible: boolean;
    onClose: () => void;
    onSave: (w: number, photos: string[]) => void;
    initialValue?: number;
}) => {
    const [weight, setWeight] = useState('');
    const [photos, setPhotos] = useState<string[]>([]);
    const [error, setError] = useState<string | null>(null);
    const slotsLeft = MAX_PHOTOS - photos.length;

    useEffect(() => {
        if (visible) {
            setWeight(initialValue ? String(initialValue) : '');
            setPhotos([]);
            setError(null);
        }
    }, [visible, initialValue]);

    const addUris = (uris: string[]) =>
        setPhotos(prev => [...prev, ...uris.filter(u => !prev.includes(u))].slice(0, MAX_PHOTOS));

    const pickPhotos = async () => {
        if (slotsLeft <= 0) return;
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') { toast('error', 'Permission needed', 'Allow photo library access.'); return; }
        const r = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'], quality: 0.6, allowsMultipleSelection: true, selectionLimit: slotsLeft,
        });
        if (!r.canceled) addUris(r.assets.map(a => a.uri));
    };

    const takePhoto = async () => {
        if (slotsLeft <= 0) return;
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') { toast('error', 'Permission needed', 'Allow camera access.'); return; }
        const r = await ImagePicker.launchCameraAsync({ quality: 0.6 });
        if (!r.canceled) addUris([r.assets[0].uri]);
    };

    const handleSave = () => {
        const w = parseFloat(weight);
        if (isNaN(w) || w <= 0 || w > 500) { setError('Enter a valid weight (e.g. 72.5).'); return; }
        onSave(round1(w), photos);
        onClose();
    };

    return (
        <BottomSheet visible={visible} onClose={onClose} sheetStyle={st.logSheet}>
            <View style={st.logHeader}>
                <View style={st.logIconWrap}>
                    <Ionicons name="scale-outline" size={22} color={COLORS.primary} />
                </View>
                <Text style={st.logTitle}>Log Weight</Text>
                <TouchableOpacity onPress={onClose} style={st.logClose}>
                    <Ionicons name="close" size={22} color={COLORS.subtext} />
                </TouchableOpacity>
            </View>

            <View style={st.logInputGroup}>
                <Text style={st.logLabel}>Today&apos;s Weight</Text>
                <View style={st.logInputRow}>
                    <TextInput
                        style={st.logInput} value={weight} onChangeText={t => { setWeight(t); setError(null); }}
                        keyboardType="decimal-pad" placeholder="e.g. 72.5" placeholderTextColor={COLORS.muted} autoFocus
                    />
                    <View style={st.logUnit}><Text style={st.logUnitText}>kg</Text></View>
                </View>
            </View>

            <View style={st.logInputGroup}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <Text style={[st.logLabel, { marginBottom: 0 }]}>Progress Photos (optional)</Text>
                    <Text style={st.photoCount}>{photos.length}/{MAX_PHOTOS}</Text>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                    <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 2 }}>
                        {photos.map(uri => (
                            <View key={uri} style={st.thumbWrap}>
                                <Image source={{ uri }} style={st.thumb} />
                                <TouchableOpacity style={st.thumbRemove} onPress={() => setPhotos(p => p.filter(x => x !== uri))} hitSlop={6}>
                                    <Ionicons name="close" size={12} color={COLORS.white} />
                                </TouchableOpacity>
                            </View>
                        ))}
                        {slotsLeft > 0 && (
                            <>
                                <TouchableOpacity style={st.thumbAdd} onPress={pickPhotos} activeOpacity={0.7}>
                                    <Ionicons name="add" size={26} color={COLORS.primary} />
                                    <Text style={st.thumbAddText}>Add</Text>
                                </TouchableOpacity>
                                <TouchableOpacity style={st.thumbAdd} onPress={takePhoto} activeOpacity={0.7}>
                                    <Ionicons name="camera-outline" size={22} color={COLORS.primary} />
                                    <Text style={st.thumbAddText}>Camera</Text>
                                </TouchableOpacity>
                            </>
                        )}
                    </View>
                </ScrollView>
            </View>

            {error && (
                <View style={st.errorBox}>
                    <Ionicons name="alert-circle" size={16} color={COLORS.red} />
                    <Text style={st.errorText}>{error}</Text>
                </View>
            )}

            <TouchableOpacity style={st.logSaveBtn} onPress={handleSave}>
                <Text style={st.logSaveBtnText}>Save</Text>
            </TouchableOpacity>
        </BottomSheet>
    );
};

// ─── Full-Screen Photo Viewer ─────────────────────────────────────────────────
const PhotoViewerModal = ({
    visible, slides, startIndex, onClose,
}: {
    visible: boolean;
    slides: PhotoSlide[];
    startIndex: number;
    onClose: () => void;
}) => {
    const [idx, setIdx] = useState(startIndex);
    const translateX = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        if (visible) setIdx(startIndex);
    }, [visible, startIndex]);

    const photoEntries = slides;
    const entry = photoEntries[idx];

    const swipePan = useRef(
        PanResponder.create({
            onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8 && Math.abs(g.dy) < 60,
            onPanResponderMove: (_, g) => { translateX.setValue(g.dx); },
            onPanResponderRelease: (_, g) => {
                const THRESHOLD = SCREEN_W * 0.3;
                if (g.dx < -THRESHOLD) {
                    Animated.timing(translateX, { toValue: -SCREEN_W, duration: 200, useNativeDriver: true }).start(() => {
                        setIdx(i => Math.min(i + 1, photoEntries.length - 1));
                        translateX.setValue(0);
                    });
                } else if (g.dx > THRESHOLD) {
                    Animated.timing(translateX, { toValue: SCREEN_W, duration: 200, useNativeDriver: true }).start(() => {
                        setIdx(i => Math.max(i - 1, 0));
                        translateX.setValue(0);
                    });
                } else {
                    Animated.spring(translateX, { toValue: 0, useNativeDriver: true }).start();
                }
            },
        })
    ).current;

    if (!visible || !entry) return null;

    const screenH = Dimensions.get('window').height;

    return (
        <Modal visible={visible} transparent={false} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
            <View style={{ flex: 1, backgroundColor: '#000' }}>
                <TouchableOpacity onPress={onClose} style={st.viewerClose}>
                    <Ionicons name="close" size={24} color={COLORS.white} />
                </TouchableOpacity>

                {idx > 0 && (
                    <TouchableOpacity onPress={() => setIdx(i => i - 1)} style={[st.viewerNav, { left: 12, top: screenH / 2 - 24 }]}>
                        <Ionicons name="chevron-back" size={26} color={COLORS.white} />
                    </TouchableOpacity>
                )}
                {idx < photoEntries.length - 1 && (
                    <TouchableOpacity onPress={() => setIdx(i => i + 1)} style={[st.viewerNav, { right: 12, top: screenH / 2 - 24 }]}>
                        <Ionicons name="chevron-forward" size={26} color={COLORS.white} />
                    </TouchableOpacity>
                )}

                <Animated.View style={{ flex: 1, transform: [{ translateX }] }} {...swipePan.panHandlers}>
                    <Image source={{ uri: entry.uri }} style={{ width: SCREEN_W, height: screenH }} resizeMode="contain" />
                </Animated.View>

                <View style={st.viewerFooter}>
                    <Text style={{ fontSize: 32, fontWeight: '900', color: COLORS.white, marginBottom: 4 }}>{entry.weight} kg</Text>
                    <Text style={{ fontSize: 15, color: 'rgba(255,255,255,0.75)' }}>{fmtDate(entry.date)}</Text>
                    <View style={{ flexDirection: 'row', gap: 6, marginTop: 16 }}>
                        {photoEntries.map((_, i) => (
                            <TouchableOpacity key={i} onPress={() => setIdx(i)}>
                                <View style={{
                                    width: i === idx ? 18 : 6, height: 6, borderRadius: 3,
                                    backgroundColor: i === idx ? COLORS.primary : 'rgba(255,255,255,0.4)',
                                }} />
                            </TouchableOpacity>
                        ))}
                    </View>
                </View>
            </View>
        </Modal>
    );
};

// ─── Main Screen ─────────────────────────────────────────────────────────────
export default function WeightTrackerScreen() {
  useTheme();
    const router = useRouter();
    const { weekData, todayData, updateTracker, updateGoals, DAILY_GOALS } = useApp();

    const [tab, setTab] = useState<'weight' | 'bodyfat'>('weight');
    const [entries, setEntries] = useState<WeightEntry[]>([]);
    const [goalCfg, setGoalCfg] = useState<GoalConfig | null>(null);
    const [cfgLoaded, setCfgLoaded] = useState(false);
    const [showLog, setShowLog] = useState(false);
    const [goalModal, setGoalModal] = useState<'new' | 'edit' | null>(null);
    const [showMenu, setShowMenu] = useState(false);
    const [photoViewIdx, setPhotoViewIdx] = useState<number | null>(null);

    const goalWeight: number | undefined = DAILY_GOALS.weightGoal ?? undefined;
    const todayWeight: number = todayData.weight ?? 0;

    // ── Load entries: day tracker weights + stored logs (photos) + today ────────
    const loadLogs = useCallback(async () => {
        try {
            const stored = await AsyncStorage.getItem(WEIGHT_LOG_KEY);
            const logs: WeightEntry[] = stored ? JSON.parse(stored) : [];
            const merged: Record<string, WeightEntry> = {};
            Object.entries(weekData).forEach(([key, day]) => {
                if (day?.weight && day.weight > 0) merged[key] = { date: key, weight: day.weight };
            });
            logs.forEach(l => { merged[l.date] = { ...merged[l.date], ...l, photos: photosOf(l), photo: undefined }; });
            const todayKey = new Date().toDateString();
            if (todayWeight > 0) merged[todayKey] = { ...merged[todayKey], date: todayKey, weight: todayWeight };
            const sorted = Object.values(merged)
                .filter(e => !isNaN(new Date(e.date).getTime()))
                .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
            setEntries(sorted);
        } catch { }
    }, [weekData, todayWeight]);

    useEffect(() => { loadLogs(); }, [loadLogs]);

    const saveLog = async (entry: WeightEntry) => {
        try {
            const stored = await AsyncStorage.getItem(WEIGHT_LOG_KEY);
            const logs: WeightEntry[] = stored ? JSON.parse(stored) : [];
            const prev = logs.find(l => l.date === entry.date);
            const next = logs.filter(l => l.date !== entry.date);
            next.push({ date: entry.date, weight: entry.weight, photos: entry.photos ?? (prev ? photosOf(prev) : []) });
            await AsyncStorage.setItem(WEIGHT_LOG_KEY, JSON.stringify(next));
        } catch { }
    };

    const persistGoalCfg = async (cfg: GoalConfig | null) => {
        setGoalCfg(cfg);
        try {
            if (cfg) await AsyncStorage.setItem(WEIGHT_GOAL_KEY, JSON.stringify(cfg));
            else await AsyncStorage.removeItem(WEIGHT_GOAL_KEY);
        } catch { }
    };

    // ── Load goal config (migrating older configs that only stored target + rate) ──
    useEffect(() => {
        AsyncStorage.getItem(WEIGHT_GOAL_KEY).then(s => {
            if (s) {
                const p = JSON.parse(s);
                setGoalCfg({
                    target: p.target,
                    weeklyRate: p.weeklyRate ?? p.weeklyLoss ?? 0.5,
                    startWeight: p.startWeight ?? 0,
                    startDate: p.startDate ?? '',
                    reachedAt: p.reachedAt ?? null,
                });
            }
        }).catch(() => { }).finally(() => setCfgLoaded(true));
    }, []);

    // Backfill a baseline for goals set before start tracking existed (or from the Home screen).
    useEffect(() => {
        if (!cfgLoaded || !goalWeight || entries.length === 0) return;
        const needsBaseline = !goalCfg || goalCfg.target !== goalWeight || !goalCfg.startWeight || !goalCfg.startDate;
        if (!needsBaseline) return;
        const first = entries[0];
        persistGoalCfg({
            target: goalWeight,
            weeklyRate: goalCfg?.weeklyRate ?? 0.5,
            startWeight: goalCfg?.startWeight || first.weight,
            startDate: goalCfg?.startDate || first.date,
            reachedAt: goalCfg?.target === goalWeight ? goalCfg?.reachedAt ?? null : null,
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cfgLoaded, goalWeight, entries]);

    // ── Derived values ──────────────────────────────────────────────────────────
    const latestEntry = entries.length > 0 ? entries[entries.length - 1] : null;
    const latestWeight = latestEntry?.weight ?? todayWeight;
    const prevEntry = entries.length > 1 ? entries[entries.length - 2] : null;
    const weightDiff = prevEntry ? round1(latestWeight - prevEntry.weight) : null;

    const hasGoal = !!goalWeight && !!goalCfg && goalCfg.startWeight > 0;
    const startWeight = goalCfg?.startWeight ?? latestWeight;
    const direction: GoalDirection = hasGoal && goalWeight! > startWeight ? 'gain' : 'lose';
    const signed = (v: number) => (direction === 'lose' ? v : -v); // positive = progress toward goal

    const totalNeeded = hasGoal ? round1(Math.abs(goalWeight! - startWeight)) : 0;
    const progressRaw = hasGoal ? round1(signed(startWeight - latestWeight)) : 0;
    const progress = Math.max(progressRaw, 0);
    const remaining = hasGoal ? Math.max(round1(signed(latestWeight - goalWeight!)), 0) : 0;
    const pctDone = totalNeeded > 0 ? Math.min(Math.max(progress / totalNeeded, 0), 1) : 0;
    const reached = hasGoal && totalNeeded > 0 && remaining <= 0;

    const daysSinceStart = hasGoal && goalCfg?.startDate
        ? Math.max(1, Math.round((startOfDay(new Date()) - startOfDay(new Date(goalCfg.startDate))) / DAY_MS))
        : 0;
    const weeklyRate = goalCfg?.weeklyRate ?? 0.5;
    const daysRemaining = weeklyRate > 0 && remaining > 0 ? Math.ceil((remaining / weeklyRate) * 7) : 0;
    const etaDate = daysRemaining > 0 ? new Date(Date.now() + daysRemaining * DAY_MS) : null;

    // Pace: compare actual change/day with the planned change/day (lenient in the first week).
    const dailyRequired = weeklyRate / 7;
    const dailyAchieved = daysSinceStart > 0 ? progressRaw / daysSinceStart : 0;
    const isOnTrack = !hasGoal || reached || daysSinceStart < 7 || dailyAchieved >= dailyRequired * 0.8;

    // Trend pill is "good" when the last change moves toward the goal.
    const diffGood = weightDiff === null ? true : hasGoal ? signed(-weightDiff) >= 0 : weightDiff <= 0;

    // Persist the moment the goal is reached so the success state survives reloads.
    useEffect(() => {
        if (reached && goalCfg && !goalCfg.reachedAt) {
            persistGoalCfg({ ...goalCfg, reachedAt: new Date().toDateString() });
            toast('success', '🎉 Goal reached!', `You hit ${goalWeight} kg. Time for a new goal?`);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reached]);

    // ── Handlers ─────────────────────────────────────────────────────────────
    const recordToday = async (w: number, photos?: string[]) => {
        // The entry is dated today, so always write today's tracker (Home may be viewing another day).
        updateTracker('weight', w, new Date());
        const todayKey = new Date().toDateString();
        await saveLog({ date: todayKey, weight: w, photos });
        await loadLogs();
    };

    const handleSaveLog = async (w: number, photos: string[]) => {
        await recordToday(w, photos);
        toast('success', 'Weight logged', `${w} kg saved for today`);
    };

    // Every photo across entries, newest first, for the full-screen viewer.
    const slides: PhotoSlide[] = [...entries].reverse().flatMap(e => photosOf(e).map(uri => ({ uri, weight: e.weight, date: e.date })));

    const handleSaveGoal = async (cur: number, target: number, rate: number) => {
        const fresh = goalModal === 'new' || !goalCfg || !goalCfg.startWeight || !!goalCfg.reachedAt;
        const today = new Date().toDateString();
        const cfg: GoalConfig = fresh
            ? { target, weeklyRate: rate, startWeight: cur, startDate: today, reachedAt: null }
            : { ...goalCfg!, target, weeklyRate: rate, reachedAt: null };
        await recordToday(cur);
        await persistGoalCfg(cfg);
        updateGoals({ weightGoal: target });
        setGoalModal(null);
        toast('success', fresh ? 'Goal started' : 'Goal updated', `Target ${target} kg`);
    };

    const handleResetGoal = () => {
        setShowMenu(false);
        confirmAction(
            'Reset goal?',
            'Your target and progress baseline will be cleared. Weight entries are kept.',
            'Reset',
            async () => {
                await persistGoalCfg(null);
                updateGoals({ weightGoal: undefined });
                toast('info', 'Goal reset', 'Set a new goal whenever you are ready.');
            },
        );
    };

    // ── Render ────────────────────────────────────────────────────────────────
    return (
        <SafeAreaView style={st.safe} edges={['top', 'bottom']}>
            <StatusBar barStyle={getThemeMode() === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={COLORS.bg} />

            {/* Header */}
            <View style={st.header}>
                <TouchableOpacity onPress={() => router.back()} style={st.backBtn}>
                    <Ionicons name="arrow-back" size={22} color={COLORS.text} />
                </TouchableOpacity>
                <View style={{ flex: 1, marginLeft: 4 }}>
                    <Text style={st.headerTitle}>Weight Tracker</Text>
                    <Text style={st.headerTagline}>Track progress toward your goal</Text>
                </View>
                <TouchableOpacity style={st.moreBtn} onPress={() => setShowMenu(true)}>
                    <Ionicons name="ellipsis-vertical" size={20} color={COLORS.text} />
                </TouchableOpacity>
            </View>
            <View style={st.headerBorder}>
                <View style={st.headerLineLight} />
                <View style={st.headerLineDark} />
            </View>

            {/* 3-dot menu */}
            <Modal transparent animationType="fade" visible={showMenu} onRequestClose={() => setShowMenu(false)}>
                <TouchableOpacity style={st.menuOverlay} activeOpacity={1} onPress={() => setShowMenu(false)}>
                    <View style={st.menuBox}>
                        {hasGoal ? (
                            <>
                                <TouchableOpacity style={st.menuItem} onPress={() => { setShowMenu(false); setGoalModal('edit'); }}>
                                    <Ionicons name="flag-outline" size={18} color={COLORS.text} />
                                    <Text style={st.menuItemText}>Update Goal</Text>
                                </TouchableOpacity>
                                <TouchableOpacity style={st.menuItem} onPress={() => { setShowMenu(false); setGoalModal('new'); }}>
                                    <Ionicons name="refresh-outline" size={18} color={COLORS.text} />
                                    <Text style={st.menuItemText}>Start New Goal</Text>
                                </TouchableOpacity>
                                <View style={st.menuDivider} />
                                <TouchableOpacity style={st.menuItem} onPress={handleResetGoal}>
                                    <Ionicons name="trash-outline" size={18} color={COLORS.red} />
                                    <Text style={[st.menuItemText, { color: COLORS.red }]}>Reset Goal</Text>
                                </TouchableOpacity>
                            </>
                        ) : (
                            <TouchableOpacity style={st.menuItem} onPress={() => { setShowMenu(false); setGoalModal('new'); }}>
                                <Ionicons name="flag-outline" size={18} color={COLORS.text} />
                                <Text style={st.menuItemText}>Set Goal</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                </TouchableOpacity>
            </Modal>

            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>

                {/* Info boxes */}
                <View style={st.infoBoxRow}>
                    <View style={st.infoBox}>
                        <Text style={st.infoBoxLabel}>Current Weight</Text>
                        <Text style={st.infoBoxValue}>{latestWeight > 0 ? `${latestWeight} kg` : '—'}</Text>
                        {weightDiff !== null ? (
                            <View style={[st.trendPill, { backgroundColor: diffGood ? COLORS.greenBg : COLORS.redBg }]}>
                                <Ionicons
                                    name={weightDiff < 0 ? 'trending-down' : weightDiff > 0 ? 'trending-up' : 'remove'}
                                    size={13} color={diffGood ? COLORS.green : COLORS.red}
                                />
                                <Text style={[st.trendPillText, { color: diffGood ? COLORS.green : COLORS.red }]}>
                                    {weightDiff > 0 ? '+' : ''}{weightDiff.toFixed(1)} kg
                                </Text>
                            </View>
                        ) : latestWeight > 0 ? (
                            <Text style={st.infoSub}>No prior entry</Text>
                        ) : null}
                        {latestEntry && <Text style={st.infoSub}>Last: {fmtShort(latestEntry.date)}</Text>}
                    </View>

                    <TouchableOpacity
                        style={st.infoBox}
                        onPress={() => setGoalModal(hasGoal ? 'edit' : 'new')}
                        activeOpacity={0.75}
                    >
                        <Text style={st.infoBoxLabel}>Target Weight</Text>
                        {hasGoal ? (
                            <Text style={[st.infoBoxValue, { color: COLORS.primary }]}>{goalWeight} kg</Text>
                        ) : (
                            <Text style={[st.infoBoxValue, { color: COLORS.subtext, fontSize: 14 }]}>Tap to set</Text>
                        )}
                        {hasGoal && !reached && (
                            <Text style={st.infoSub}>{remaining.toFixed(1)} kg to {direction === 'gain' ? 'gain' : 'go'}</Text>
                        )}
                        {hasGoal && reached && <Text style={[st.infoSub, { color: COLORS.green }]}>🎉 Reached!</Text>}
                        {hasGoal && <Text style={st.infoSub}>From {startWeight} kg · {fmtShort(goalCfg!.startDate)}</Text>}
                    </TouchableOpacity>
                </View>

                {/* Progress / success card */}
                {reached ? (
                    <View style={st.successCard}>
                        <View style={st.successIcon}>
                            <Ionicons name="trophy" size={30} color={COLORS.amber} />
                        </View>
                        <View style={{ flex: 1, marginLeft: 14 }}>
                            <Text style={st.successTitle}>Goal reached! 🎉</Text>
                            <Text style={st.successText}>
                                You {direction === 'gain' ? 'gained' : 'lost'} <Text style={st.successStrong}>{totalNeeded.toFixed(1)} kg</Text>
                                {' '}({startWeight} → {goalWeight} kg) in <Text style={st.successStrong}>{daysSinceStart} day{daysSinceStart !== 1 ? 's' : ''}</Text>.
                            </Text>
                            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                                <TouchableOpacity style={st.successBtn} onPress={() => setGoalModal('new')}>
                                    <Ionicons name="flag" size={15} color={COLORS.white} />
                                    <Text style={st.successBtnText}>Set new goal</Text>
                                </TouchableOpacity>
                                <TouchableOpacity style={st.successGhostBtn} onPress={handleResetGoal}>
                                    <Text style={st.successGhostText}>Reset</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>
                ) : (
                    <View style={st.ringCard}>
                        {(() => {
                            const ringR = 40;
                            const ringCirc = 2 * Math.PI * ringR;
                            return (
                                <View style={st.ringWrap}>
                                    <Svg width={100} height={100}>
                                        <Circle cx={50} cy={50} r={ringR} stroke={COLORS.border} strokeWidth={9} fill="none" />
                                        <Circle
                                            cx={50} cy={50} r={ringR}
                                            stroke={isOnTrack ? COLORS.green : COLORS.primary}
                                            strokeWidth={9} fill="none"
                                            strokeDasharray={`${ringCirc}`}
                                            strokeDashoffset={`${ringCirc * (1 - pctDone)}`}
                                            strokeLinecap="round"
                                            transform="rotate(-90 50 50)"
                                        />
                                    </Svg>
                                    <View style={st.ringCenter}>
                                        {hasGoal
                                            ? <Text style={st.ringPct}>{Math.round(pctDone * 100)}%</Text>
                                            : <Ionicons name="scale" size={28} color={COLORS.primary} />}
                                    </View>
                                </View>
                            );
                        })()}

                        <View style={{ flex: 1, marginLeft: 16 }}>
                            {hasGoal ? (
                                <>
                                    <View style={st.progressMetricRow}>
                                        <View style={[st.lostPill, { backgroundColor: isOnTrack ? COLORS.greenBg : COLORS.redBg }]}>
                                            <Text style={[st.lostPillNumber, { color: isOnTrack ? COLORS.green : COLORS.red }]}>
                                                {progress.toFixed(1)}
                                            </Text>
                                        </View>
                                        <Text style={st.progressOfText}>
                                            {'  '}of {totalNeeded.toFixed(1)} kg {direction === 'gain' ? 'gained' : 'lost'}
                                        </Text>
                                    </View>
                                    <Text style={[st.progressOfText, { fontSize: 13, marginTop: 4 }]}>
                                        in <Text style={st.progressDaysBold}>{daysSinceStart} day{daysSinceStart !== 1 ? 's' : ''}</Text>
                                        {progressRaw < 0 && (
                                            <Text style={{ color: COLORS.red }}>  · {Math.abs(progressRaw).toFixed(1)} kg the wrong way</Text>
                                        )}
                                    </Text>
                                    {daysRemaining > 0 && etaDate && (
                                        <Text style={st.remainingText}>
                                            ~{daysRemaining} day{daysRemaining !== 1 ? 's' : ''} left at {weeklyRate.toFixed(1)} kg/week · {fmtShort(etaDate.getTime())}
                                        </Text>
                                    )}
                                    <View style={[st.paceChip, { backgroundColor: isOnTrack ? COLORS.greenBg : COLORS.amberBg }]}>
                                        <Ionicons name={isOnTrack ? 'checkmark-circle' : 'alert-circle'} size={13} color={isOnTrack ? COLORS.green : COLORS.amber} />
                                        <Text style={[st.paceText, { color: isOnTrack ? COLORS.green : COLORS.amber }]}>
                                            {daysSinceStart < 7 ? 'Just started' : isOnTrack ? 'On track' : 'Behind pace'}
                                        </Text>
                                    </View>
                                </>
                            ) : (
                                <View>
                                    <Text style={{ fontSize: 14, color: COLORS.subtext }}>No goal set yet</Text>
                                    <TouchableOpacity onPress={() => setGoalModal('new')} style={[st.logSaveBtn, { marginTop: 10, height: 38 }]}>
                                        <Text style={[st.logSaveBtnText, { fontSize: 14 }]}>Set a Goal</Text>
                                    </TouchableOpacity>
                                </View>
                            )}
                        </View>
                    </View>
                )}

                {/* Chart card: tabs + chart + legend */}
                <View style={st.chartCard}>
                {/* Tabs */}
                <View style={st.tabBar}>
                    <TouchableOpacity style={[st.tab, tab === 'weight' && st.tabActive]} onPress={() => setTab('weight')}>
                        <Text style={[st.tabText, tab === 'weight' && st.tabTextActive]}>Weight</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[st.tab, tab === 'bodyfat' && st.tabActive]} onPress={() => setTab('bodyfat')}>
                        <Text style={[st.tabText, tab === 'bodyfat' && st.tabTextActive]}>Body Fat</Text>
                    </TouchableOpacity>
                </View>

                {/* Chart */}
                <View style={st.chartSection}>
                    {tab === 'weight' ? (
                        <WeightLineChart entries={entries} goalWeight={hasGoal ? goalWeight : undefined} />
                    ) : (
                        <View style={st.chartEmpty}>
                            <Ionicons name="body-outline" size={40} color={COLORS.gray300} />
                            <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 8 }}>Body fat tracking coming soon</Text>
                        </View>
                    )}
                </View>

                {/* Legend */}
                <View style={st.legendRow}>
                    <View style={st.legendItem}>
                        <View style={{ width: 22, height: 0, borderTopWidth: 2.5, borderColor: COLORS.primary, borderRadius: 2 }} />
                        <Text style={st.legendLabel}>Weight</Text>
                    </View>
                    {hasGoal && (
                        <View style={st.legendItem}>
                            <View style={{ width: 22, height: 0, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: COLORS.muted }} />
                            <Text style={st.legendLabel}>Goal {goalWeight} kg</Text>
                        </View>
                    )}
                    <View style={st.legendItem}>
                        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF4444' }} />
                        <Text style={st.legendLabel}>Latest</Text>
                    </View>
                </View>
                </View>

                <View style={st.sectionDivider} />

                {/* Timeline */}
                <View style={st.timelineSection}>
                    <Text style={st.timelineTitle}>Timeline</Text>

                    {entries.length === 0 ? (
                        <View style={st.emptyTimeline}>
                            <Text style={st.emptyTimelineText}>No entries yet. Tap + to log your weight.</Text>
                        </View>
                    ) : (
                        <View>
                            {[...entries].reverse().map((entry, i, arr) => {
                                const older = arr[i + 1];
                                const d = older ? round1(entry.weight - older.weight) : null;
                                return (
                                    <View key={entry.date} style={st.timelineItem}>
                                        <View style={st.timelineLeft}>
                                            <View style={[st.timelineLine, { height: 18 }, i === 0 && { opacity: 0 }]} />
                                            <View style={st.timelineDot} />
                                            <View style={[st.timelineLine, { flex: 1 }, i === arr.length - 1 && { opacity: 0 }]} />
                                        </View>
                                        <View style={st.timelineCard}>
                                            <View style={{ flex: 1 }}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                                    <Text style={st.timelineWeight}>{entry.weight} kg</Text>
                                                    {d !== null && d !== 0 && (
                                                        <Text style={[st.timelineDelta, { color: (hasGoal ? signed(-d) >= 0 : d <= 0) ? COLORS.green : COLORS.red }]}>
                                                            {d > 0 ? '+' : ''}{d.toFixed(1)}
                                                        </Text>
                                                    )}
                                                </View>
                                                <Text style={st.timelineDate}>{fmtDate(entry.date)}</Text>
                                            </View>
                                            {(() => {
                                                const ph = photosOf(entry);
                                                if (ph.length === 0) {
                                                    return (
                                                        <View style={st.timelineCameraBtn}>
                                                            <Ionicons name="camera-outline" size={20} color={COLORS.primary} />
                                                        </View>
                                                    );
                                                }
                                                return (
                                                    <TouchableOpacity
                                                        onPress={() => {
                                                            const idx = slides.findIndex(sl => sl.date === entry.date);
                                                            setPhotoViewIdx(idx >= 0 ? idx : 0);
                                                        }}
                                                        activeOpacity={0.85}
                                                    >
                                                        <Image source={{ uri: ph[0] }} style={st.timelinePhoto} />
                                                        <View style={st.timelinePhotoBadge}>
                                                            {ph.length > 1
                                                                ? <Text style={st.timelinePhotoCount}>+{ph.length - 1}</Text>
                                                                : <Ionicons name="expand-outline" size={12} color={COLORS.white} />}
                                                        </View>
                                                    </TouchableOpacity>
                                                );
                                            })()}
                                        </View>
                                    </View>
                                );
                            })}
                        </View>
                    )}
                </View>
            </ScrollView>

            {/* FAB */}
            <TouchableOpacity style={st.fab} onPress={() => setShowLog(true)} activeOpacity={0.85}>
                <Ionicons name="add" size={30} color={COLORS.white} />
            </TouchableOpacity>

            <PhotoViewerModal
                visible={photoViewIdx !== null}
                slides={slides}
                startIndex={photoViewIdx ?? 0}
                onClose={() => setPhotoViewIdx(null)}
            />

            <LogWeightModal
                visible={showLog}
                onClose={() => setShowLog(false)}
                onSave={handleSaveLog}
                initialValue={latestWeight > 0 ? latestWeight : undefined}
            />

            <GoalModal
                visible={goalModal !== null}
                mode={goalModal ?? 'new'}
                onClose={() => setGoalModal(null)}
                onSave={handleSaveGoal}
                existing={hasGoal ? goalCfg : null}
                latestWeight={latestWeight}
            />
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
    moreBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    headerBorder: { height: 3 },
    headerLineLight: { height: 2, backgroundColor: 'rgba(149,14,219,0.12)' },
    headerLineDark: { height: 1, backgroundColor: COLORS.primary },

    menuOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.15)' },
    menuBox: {
        position: 'absolute', top: 60, right: 12,
        backgroundColor: COLORS.surface, borderRadius: 14,
        paddingVertical: 6, minWidth: 180,
        shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 12, elevation: 8,
    },
    menuItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 13, gap: 10 },
    menuItemText: { fontSize: 15, fontWeight: '500', color: COLORS.text },
    menuDivider: { height: 1, backgroundColor: COLORS.surface3, marginVertical: 4 },

    infoBoxRow: { flexDirection: 'row', marginHorizontal: 16, marginTop: 16, marginBottom: 12, gap: 12 },
    infoBox: {
        flex: 1, backgroundColor: COLORS.surface, borderRadius: 18, padding: 16,
        borderWidth: 1, borderColor: COLORS.border,
        shadowColor: COLORS.primary, shadowOpacity: 0.07, shadowRadius: 8, elevation: 2,
    },
    infoBoxLabel: { fontSize: 11, fontWeight: '700', color: COLORS.subtext, textTransform: 'uppercase', letterSpacing: 0.7, marginBottom: 6 },
    infoBoxValue: { fontSize: 22, fontWeight: '800', color: COLORS.text, marginBottom: 4 },
    infoSub: { fontSize: 11, color: COLORS.subtext, marginTop: 4 },
    trendPill: {
        flexDirection: 'row', alignItems: 'center', gap: 3,
        paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, alignSelf: 'flex-start', marginTop: 4,
    },
    trendPillText: { fontSize: 12, fontWeight: '700' },

    ringCard: {
        marginHorizontal: 16, marginBottom: 4, backgroundColor: COLORS.surface, borderRadius: 20, padding: 16,
        borderWidth: 1, borderColor: COLORS.border,
        shadowColor: COLORS.primary, shadowOpacity: 0.08, shadowRadius: 10, elevation: 2,
        flexDirection: 'row', alignItems: 'center',
    },
    ringWrap: { width: 100, height: 100, alignItems: 'center', justifyContent: 'center' },
    ringCenter: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
    ringPct: { fontSize: 18, fontWeight: '900', color: COLORS.primary },

    progressMetricRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
    lostPill: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20, marginRight: 4 },
    lostPillNumber: { fontSize: 22, fontWeight: '900' },
    progressOfText: { fontSize: 15, color: COLORS.text, flexShrink: 1, fontWeight: '500' },
    progressDaysBold: { fontWeight: '800', color: COLORS.text },
    remainingText: { fontSize: 12, color: COLORS.subtext, marginTop: 6 },
    paceChip: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, marginTop: 8 },
    paceText: { fontSize: 11, fontWeight: '700' },

    successCard: {
        marginHorizontal: 16, marginBottom: 4, borderRadius: 20, padding: 16,
        backgroundColor: COLORS.amberBg, borderWidth: 1, borderColor: COLORS.amberBorder,
        flexDirection: 'row', alignItems: 'flex-start',
    },
    successIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: COLORS.amberBg, alignItems: 'center', justifyContent: 'center' },
    successTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text },
    successText: { fontSize: 13, color: COLORS.brown, marginTop: 4, lineHeight: 19 },
    successStrong: { fontWeight: '800', color: COLORS.text },
    successBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: COLORS.primary, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12 },
    successBtnText: { color: COLORS.white, fontSize: 13, fontWeight: '700' },
    successGhostBtn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, borderWidth: 1, borderColor: COLORS.amberBorder },
    successGhostText: { color: COLORS.brown, fontSize: 13, fontWeight: '700' },

    chartCard: { marginHorizontal: 16, marginTop: 12, backgroundColor: COLORS.surface, borderRadius: 20, overflow: 'hidden' },
    tabBar: {
        flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12,
        backgroundColor: COLORS.surface, gap: 10,
    },
    tab: { paddingHorizontal: 20, paddingVertical: 9, borderRadius: 24, borderWidth: 1.5, borderColor: COLORS.border },
    tabActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
    tabText: { fontSize: 14, fontWeight: '700', color: COLORS.subtext },
    tabTextActive: { color: COLORS.white },

    chartSection: { backgroundColor: COLORS.surface, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 8 },
    chartNav: { flexDirection: 'row', justifyContent: 'flex-end', gap: 6, marginBottom: 6 },
    chartNavBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
    chartEmpty: { height: CHART_H, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.chartBg, borderRadius: 14 },
    yLabel: { fontSize: 10, color: COLORS.muted, textAlign: 'right' },
    xLabel: { fontSize: 10, color: COLORS.muted },
    tooltip: {
        position: 'absolute', backgroundColor: 'rgba(0,0,0,0.78)',
        borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, alignItems: 'center', justifyContent: 'center',
    },
    tooltipWeight: { fontSize: 12, fontWeight: '800', color: COLORS.white },
    tooltipDate: { fontSize: 9, color: COLORS.border, marginTop: 1 },

    legendRow: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: COLORS.surface, flexWrap: 'wrap' },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    legendLabel: { fontSize: 12, color: COLORS.subtext },
    sectionDivider: { height: 12 },

    timelineSection: { marginHorizontal: 16, marginBottom: 16, padding: 20, backgroundColor: COLORS.surface, borderRadius: 20 },
    timelineTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text, marginBottom: 20 },
    emptyTimeline: { alignItems: 'center', padding: 24 },
    emptyTimelineText: { color: COLORS.muted, fontSize: 13, textAlign: 'center' },
    timelineItem: { flexDirection: 'row', alignItems: 'stretch' },
    timelineLeft: { width: 24, alignItems: 'center' },
    timelineDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: COLORS.primary, borderWidth: 2, borderColor: COLORS.surface },
    timelineLine: { width: 2, backgroundColor: COLORS.purple300 },
    timelineCard: {
        flex: 1, flexDirection: 'row', alignItems: 'center',
        backgroundColor: COLORS.surface2, borderRadius: 16, padding: 16,
        marginLeft: 10, marginBottom: 10, borderWidth: 1, borderColor: COLORS.borderLight,
    },
    timelineWeight: { fontSize: 22, fontWeight: '800', color: COLORS.primary },
    timelineDelta: { fontSize: 13, fontWeight: '700' },
    timelineDate: { fontSize: 12, color: COLORS.muted, marginTop: 3 },
    timelineCameraBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: COLORS.lightPurple, alignItems: 'center', justifyContent: 'center' },
    timelinePhoto: { width: 60, height: 60, borderRadius: 12 },
    timelinePhotoBadge: { position: 'absolute', top: 4, right: 4, backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 8, paddingHorizontal: 4, paddingVertical: 3, minWidth: 18, alignItems: 'center' },
    timelinePhotoCount: { fontSize: 10, fontWeight: '800', color: COLORS.white },

    fab: {
        position: 'absolute', bottom: Platform.OS === 'ios' ? 40 : 28, right: 24,
        width: 60, height: 60, borderRadius: 30,
        backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center',
        shadowColor: COLORS.primary, shadowOpacity: 0.45, shadowRadius: 14,
        shadowOffset: { width: 0, height: 4 }, elevation: 10,
    },

    viewerClose: {
        position: 'absolute', top: Platform.OS === 'ios' ? 56 : 36, right: 20, zIndex: 10,
        width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center',
    },
    viewerNav: {
        position: 'absolute', zIndex: 10, width: 48, height: 48, borderRadius: 24,
        backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center',
    },
    viewerFooter: {
        position: 'absolute', bottom: 0, left: 0, right: 0,
        paddingBottom: Platform.OS === 'ios' ? 44 : 28, paddingTop: 28, paddingHorizontal: 24,
        backgroundColor: 'rgba(0,0,0,0.55)',
    },

    logSheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: Platform.OS === 'ios' ? 44 : 28 },
    goalSheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: Platform.OS === 'ios' ? 48 : 32 },
    logHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 24 },
    logIconWrap: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.lightPurple, alignItems: 'center', justifyContent: 'center' },
    logTitle: { flex: 1, fontSize: 18, fontWeight: '700', color: COLORS.text, marginLeft: 12 },
    logClose: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
    logInputGroup: { marginBottom: 16 },
    logLabel: { fontSize: 13, fontWeight: '600', color: COLORS.subtext, marginBottom: 8 },
    logInputRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    logInput: {
        flex: 1, height: 52, borderWidth: 1.5, borderColor: COLORS.border,
        borderRadius: 14, paddingHorizontal: 16, fontSize: 18, fontWeight: '700',
        color: COLORS.text, backgroundColor: COLORS.surface2,
        ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
    },
    logUnit: { backgroundColor: COLORS.surface3, paddingHorizontal: 14, paddingVertical: 14, borderRadius: 12, minWidth: 52, alignItems: 'center' },
    logUnitText: { fontSize: 14, fontWeight: '700', color: COLORS.subtext },
    logSaveBtn: { backgroundColor: COLORS.primary, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: 8, height: 54 },
    logSaveBtnText: { fontSize: 17, fontWeight: '700', color: COLORS.white },
    goalNote: { fontSize: 12, color: COLORS.subtext, marginBottom: 12, lineHeight: 17 },
    errorBox: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: COLORS.redBg, borderRadius: 12, padding: 10, marginBottom: 8 },
    errorText: { fontSize: 13, color: COLORS.red, flex: 1, fontWeight: '600' },

    photoCount: { fontSize: 12, fontWeight: '700', color: COLORS.subtext },
    thumbWrap: { width: 72, height: 72 },
    thumb: { width: 72, height: 72, borderRadius: 12 },
    thumbRemove: { position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center' },
    thumbAdd: { width: 72, height: 72, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: COLORS.purple400, backgroundColor: COLORS.tint, alignItems: 'center', justifyContent: 'center' },
    thumbAddText: { fontSize: 10, fontWeight: '700', color: COLORS.primary, marginTop: 2 },

    sliderValueBadge: { backgroundColor: COLORS.lightPurple, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
    sliderValueText: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
    estimateBox: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: COLORS.tint, borderRadius: 12, padding: 12, marginBottom: 12 },
    estimateText: { fontSize: 13, color: COLORS.subtext, flex: 1, lineHeight: 18 },
    estimateStrong: { fontWeight: '700', color: COLORS.primary },
}));
