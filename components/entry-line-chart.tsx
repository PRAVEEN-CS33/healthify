import { themedColors, themedStyles } from '@/constants/theme';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Polyline, Stop } from 'react-native-svg';

const COLORS = themedColors();

const { width: SCREEN_W } = Dimensions.get('window');
const CHART_H = 180;
const CHART_PAD_X = 14;     // inner horizontal padding so edge points aren't clipped
const SLOT_MIN = 52;        // minimum px between two entries on the chart
const MIN_TICK_GAP = 56;    // minimum px between x-axis labels
const Y_AXIS_W = 32;
const DOT_HIT = 34;

export type ChartPoint = {
  key: string;
  value: number;
  /** Short x-axis label, e.g. "Dec 16" or "Today". */
  label: string;
  /** Tooltip second line, e.g. "Yesterday · 2,010 cal". */
  detail?: string;
  today?: boolean;
};

/**
 * One dot per entry, oldest to newest, joined by a line over a soft gradient.
 * The newest dot is red; tap a dot for its tooltip (and to select it), tap the
 * empty chart to clear. Scrolls sideways when there are many entries and opens
 * at the newest. Same look as the weight tracker's chart.
 */
export default function EntryLineChart({
  points, goal, goalLabel, min, max, format = v => String(Math.round(v)), selectedKey, onSelect, emptyIcon = 'analytics-outline', emptyText = 'No entries yet',
}: {
  points: ChartPoint[];
  /** Dashed horizontal reference line. */
  goal?: number;
  goalLabel?: string;
  /** Hard bounds for the y-axis (e.g. 0 and 100 for a score). */
  min?: number;
  max?: number;
  format?: (v: number) => string;
  /** Controlled selection; omit to keep it internal. */
  selectedKey?: string | null;
  onSelect?: (key: string | null) => void;
  emptyIcon?: string;
  emptyText?: string;
}) {
  const [innerSel, setInnerSel] = useState<string | null>(null);
  const sel = selectedKey !== undefined ? selectedKey : innerSel;
  const select = (k: string | null) => { setInnerSel(k); onSelect?.(k); };
  const [viewW, setViewW] = useState(SCREEN_W - 32 - Y_AXIS_W);
  const scrollRef = useRef<ScrollView>(null);
  const scrollX = useRef(0);
  const [atStart, setAtStart] = useState(false);
  const [atEnd, setAtEnd] = useState(true);

  // A new set of entries starts with nothing selected.
  useEffect(() => { setInnerSel(null); }, [points]);

  const n = points.length;
  const chartW = Math.max(viewW, n * SLOT_MIN + CHART_PAD_X * 2);
  const slot = (chartW - CHART_PAD_X * 2) / Math.max(n, 1);

  const geometry = useMemo(() => {
    if (n === 0) return null;
    const values = points.map(p => p.value);
    const all = goal !== undefined ? [...values, goal] : values;
    const rawMin = Math.min(...all);
    const rawMax = Math.max(...all);
    const pad = Math.max((rawMax - rawMin) * 0.3, 1.5);
    let lo = rawMin - pad;
    let hi = rawMax + pad;
    if (min !== undefined) lo = Math.max(lo, min);
    if (max !== undefined) hi = Math.min(hi, max);
    if (hi - lo < 1) { lo = Math.max(min ?? -Infinity, lo - 1); hi = Math.min(max ?? Infinity, hi + 1); }
    const range = hi - lo || 1;

    const toY = (v: number) => CHART_H - ((v - lo) / range) * (CHART_H - 24) - 12;
    const pts = points.map((p, i) => ({ x: CHART_PAD_X + (i + 0.5) * slot, y: toY(p.value) }));

    const steps = 4;
    const yLabels = Array.from({ length: steps + 1 }, (_, i) => lo + (range / steps) * i).reverse();

    // Label every k-th entry so labels don't collide; the newest is always labelled.
    const every = Math.max(1, Math.ceil(MIN_TICK_GAP / slot));
    const ticks = points
      .map((p, i) => ({ x: pts[i].x, label: p.label, today: p.today, i }))
      .filter(t => (n - 1 - t.i) % every === 0);

    return { pts, toY, yLabels, ticks, goalY: goal !== undefined ? toY(goal) : null };
  }, [points, goal, min, max, n, slot]);

  if (!geometry) {
    return (
      <View style={st.chartEmpty}>
        <Ionicons name={emptyIcon as any} size={36} color={COLORS.gray300} />
        <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 8 }}>{emptyText}</Text>
      </View>
    );
  }

  const { pts, toY, yLabels, ticks, goalY } = geometry;
  const selectedIdx = sel === null ? -1 : points.findIndex(p => p.key === sel);
  const selPt = selectedIdx >= 0 ? pts[selectedIdx] : null;
  const selPoint = selectedIdx >= 0 ? points[selectedIdx] : null;

  const polylinePoints = pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = pts.length > 1
    ? `M${pts[0].x.toFixed(1)},${CHART_H} ` +
    pts.map(p => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') +
    ` L${pts[pts.length - 1].x.toFixed(1)},${CHART_H} Z`
    : null;

  const tooltipW = 124;
  const tooltipH = 40;
  const tx = selPt ? Math.min(Math.max(selPt.x - tooltipW / 2, 4), chartW - tooltipW - 4) : 0;
  // Above the dot, or below it when there is no room on top.
  const ty = selPt ? (selPt.y - tooltipH - 12 >= 2 ? selPt.y - tooltipH - 12 : selPt.y + 12) : 0;

  const page = Math.max(viewW - 40, SLOT_MIN * 4);
  const stepBy = (dir: -1 | 1) => {
    const maxX = Math.max(0, chartW - viewW);
    const x = Math.min(maxX, Math.max(0, scrollX.current + dir * page));
    scrollRef.current?.scrollTo({ x, animated: true });
  };

  return (
    <View>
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
        {/* Fixed Y-axis: each label sits on the height of its value */}
        <View style={{ width: Y_AXIS_W, height: CHART_H }}>
          {yLabels.map((v, i) => (
            <Text key={i} style={[st.yLabel, { position: 'absolute', top: toY(v) - 6, left: 0, right: 0, lineHeight: 12 }]}>
              {Math.round(v)}
            </Text>
          ))}
        </View>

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
              <View style={{ width: chartW, height: CHART_H, backgroundColor: COLORS.chartBg, borderRadius: 14, overflow: 'hidden' }}>
                {/* Tapping empty space clears the selection */}
                <Pressable style={StyleSheet.absoluteFill} onPress={() => select(null)} />
                <Svg width={chartW} height={CHART_H} pointerEvents="none">
                  <Defs>
                    <LinearGradient id="elc" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor={COLORS.primary} stopOpacity="0.25" />
                      <Stop offset="1" stopColor={COLORS.primary} stopOpacity="0.02" />
                    </LinearGradient>
                  </Defs>
                  {areaPath && <Path d={areaPath} fill="url(#elc)" />}
                  {goalY !== null && (
                    <Path d={`M0,${goalY.toFixed(1)} L${chartW},${goalY.toFixed(1)}`} stroke={COLORS.muted} strokeWidth={1.5} strokeDasharray="8,5" />
                  )}
                  {selPt && (
                    <Path d={`M${selPt.x.toFixed(1)},0 L${selPt.x.toFixed(1)},${CHART_H}`} stroke={COLORS.primary} strokeWidth={1} strokeDasharray="4,3" strokeOpacity="0.4" />
                  )}
                  {pts.length > 1 && (
                    <Polyline points={polylinePoints} fill="none" stroke={COLORS.primary} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
                  )}
                  {pts.map((p, i) => {
                    const isLast = i === pts.length - 1;
                    const isSel = i === selectedIdx;
                    return (
                      <Circle
                        key={i} cx={p.x} cy={p.y} r={isSel ? 7 : 5}
                        fill={isLast ? '#FF4444' : (isSel ? COLORS.primary : COLORS.surface)}
                        stroke={isLast ? '#FF4444' : COLORS.primary} strokeWidth={2.5}
                      />
                    );
                  })}
                </Svg>

                {/* Tap targets over each dot (SVG shapes don't receive taps on web) */}
                {pts.map((p, i) => (
                  <Pressable
                    key={points[i].key}
                    onPress={() => select(sel === points[i].key ? null : points[i].key)}
                    style={{ position: 'absolute', left: p.x - DOT_HIT / 2, top: p.y - DOT_HIT / 2, width: DOT_HIT, height: DOT_HIT, borderRadius: DOT_HIT / 2 }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: i === selectedIdx }}
                    accessibilityLabel={`${points[i].label}: ${format(points[i].value)}`}
                  />
                ))}

                {goalY !== null && goalLabel ? (
                  <Text style={[st.goalTag, { top: goalY - 14 }]} pointerEvents="none">{goalLabel}</Text>
                ) : null}

                {selPt && selPoint && (
                  <View style={[st.tooltip, { left: tx, top: ty, width: tooltipW, height: tooltipH }]} pointerEvents="none">
                    <Text style={st.tooltipValue}>{format(selPoint.value)}</Text>
                    {selPoint.detail ? <Text style={st.tooltipDetail} numberOfLines={1}>{selPoint.detail}</Text> : null}
                  </View>
                )}
              </View>

              {/* X-axis labels under their dots */}
              <View style={{ height: 20, marginTop: 4 }}>
                {ticks.map(t => (
                  <Text
                    key={t.i}
                    style={[st.xLabel, { position: 'absolute', left: t.x - 30, width: 60, textAlign: 'center' }, t.today && { color: COLORS.primary, fontWeight: '700' }]}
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
}

const st = themedStyles(() => StyleSheet.create({
  chartNav: { flexDirection: 'row', justifyContent: 'flex-end', gap: 6, marginBottom: 6 },
  chartNavBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  chartEmpty: { height: CHART_H, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.chartBg, borderRadius: 14 },
  yLabel: { fontSize: 10, color: COLORS.muted, textAlign: 'right' },
  xLabel: { fontSize: 10, color: COLORS.muted },
  goalTag: { position: 'absolute', right: 8, fontSize: 9, fontWeight: '700', color: COLORS.muted },
  tooltip: {
    position: 'absolute', backgroundColor: 'rgba(0,0,0,0.78)',
    borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, alignItems: 'center', justifyContent: 'center',
  },
  tooltipValue: { fontSize: 12, fontWeight: '800', color: COLORS.white },
  tooltipDetail: { fontSize: 9, color: COLORS.border, marginTop: 1 },
}));
