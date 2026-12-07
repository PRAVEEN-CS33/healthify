import { themedColors, themedStyles } from '@/constants/theme';
import { useTheme } from '@/context/ThemeContext';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import BottomSheet from './bottom-sheet';

const COLORS = themedColors();


const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const ROW_H = 44;

/** Parse "8:05 AM" / "12:30 pm" / "18:45" → parts; falls back to 8:00 AM. */
export const parseTime = (value?: string) => {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([AaPp][Mm])?\s*$/.exec(value || '');
  if (!m) return { hour: 8, minute: 0, period: 'AM' as 'AM' | 'PM' };
  let hour = parseInt(m[1], 10);
  const minute = m[2] ? Math.min(59, parseInt(m[2], 10)) : 0;
  let period: 'AM' | 'PM' = (m[3]?.toUpperCase() as 'AM' | 'PM') || (hour >= 12 ? 'PM' : 'AM');
  if (!m[3] && hour > 12) hour -= 12;
  if (hour === 0) hour = 12;
  if (hour < 1 || hour > 12) hour = 8;
  return { hour, minute, period };
};

export const formatTime = (hour: number, minute: number, period: 'AM' | 'PM') =>
  `${hour}:${String(minute).padStart(2, '0')} ${period}`;

/** A tappable segment that opens a small scrollable dropdown list *over* whatever sits below the time row. */
const Dropdown = ({
  value, options, open, onToggle, onSelect, format,
}: {
  value: number;
  options: number[];
  open: boolean;
  onToggle: () => void;
  onSelect: (v: number) => void;
  format: (v: number) => string;
}) => {
  const listRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (open) {
      // Scroll so the current value sits near the top of the list.
      const idx = Math.max(0, options.indexOf(value) - 1);
      setTimeout(() => listRef.current?.scrollTo({ y: idx * ROW_H, animated: false }), 0);
    }
  }, [open, options, value]);

  return (
    <View style={[styles.segmentWrap, open && { zIndex: 20 }]}>
      <TouchableOpacity style={[styles.segment, open && styles.segmentOpen]} onPress={onToggle} activeOpacity={0.7}>
        <Text style={styles.segmentText}>{format(value)}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={COLORS.subtext} />
      </TouchableOpacity>
      {open && (
        <View style={styles.dropdown}>
          <ScrollView ref={listRef} style={{ maxHeight: ROW_H * 5 }} showsVerticalScrollIndicator nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {options.map(o => {
              const active = o === value;
              return (
                <TouchableOpacity key={o} style={[styles.option, active && styles.optionActive]} onPress={() => onSelect(o)}>
                  <Text style={[styles.optionText, active && styles.optionTextActive]}>{format(o)}</Text>
                  {active && <Ionicons name="checkmark" size={16} color={COLORS.primary} />}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}
    </View>
  );
};

/**
 * Compact time picker body: `[hour ▾] : [minute ▾] [AM | PM]` plus Cancel / Set buttons.
 * Hour and minute open a dropdown that floats over the buttons instead of pushing them down.
 * Returns "h:mm AM", the format meal times are stored in. Render it inline anywhere
 * (a popover, a card); `TimePickerSheet` below wraps it in a bottom sheet.
 */
export function TimePickerPanel({
  value, title = 'Pick a time', onSelect, onClose,
}: {
  value?: string;
  title?: string;
  onSelect: (time: string) => void;
  onClose: () => void;
}) {
  useTheme();
  const init = parseTime(value);
  const [hour, setHour] = useState(init.hour);
  const [minute, setMinute] = useState(init.minute);
  const [period, setPeriod] = useState<'AM' | 'PM'>(init.period);
  const [open, setOpen] = useState<'hour' | 'minute' | null>(null);

  return (
    <View>
      <Text style={styles.title}>{title}</Text>

      {/* Time row: above the buttons in z-order so an open dropdown overlaps them */}
      <View style={styles.timeRow}>
        <Dropdown
          value={hour}
          options={HOURS}
          open={open === 'hour'}
          onToggle={() => setOpen(o => (o === 'hour' ? null : 'hour'))}
          onSelect={h => { setHour(h); setOpen('minute'); }}
          format={h => String(h)}
        />
        <Text style={styles.colon}>:</Text>
        <Dropdown
          value={minute}
          options={MINUTES}
          open={open === 'minute'}
          onToggle={() => setOpen(o => (o === 'minute' ? null : 'minute'))}
          onSelect={m => { setMinute(m); setOpen(null); }}
          format={m => String(m).padStart(2, '0')}
        />
        <View style={styles.periodToggle}>
          {(['AM', 'PM'] as const).map(p => (
            <TouchableOpacity
              key={p}
              style={[styles.periodItem, period === p && styles.periodItemActive]}
              onPress={() => { setPeriod(p); setOpen(null); }}
            >
              <Text style={[styles.periodText, period === p && styles.periodTextActive]}>{p}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <View style={styles.btns}>
        <TouchableOpacity style={styles.cancel} onPress={onClose}>
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.done} onPress={() => { onSelect(formatTime(hour, minute, period)); onClose(); }}>
          <Text style={styles.doneText}>Set {formatTime(hour, minute, period)}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** `TimePickerPanel` in its own bottom sheet, for screens with no sheet of their own. */
export default function TimePickerSheet({
  visible, value, title, onSelect, onClose,
}: {
  visible: boolean;
  value?: string;
  title?: string;
  onSelect: (time: string) => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose}>
      {visible && <TimePickerPanel value={value} title={title} onSelect={onSelect} onClose={onClose} />}
    </BottomSheet>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  title: { fontSize: 18, fontWeight: '700', color: COLORS.text, marginBottom: 16 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, zIndex: 10, elevation: 10 },
  segmentWrap: { flex: 1, position: 'relative', zIndex: 10 },
  segment: {
    height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.surface2,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
  },
  segmentOpen: { borderColor: COLORS.primary, backgroundColor: COLORS.lightPurple },
  segmentText: { fontSize: 22, fontWeight: '800', color: COLORS.text },
  colon: { fontSize: 24, fontWeight: '800', color: COLORS.text, marginHorizontal: 2 },
  dropdown: {
    position: 'absolute', top: 58, left: 0, right: 0, zIndex: 30,
    backgroundColor: COLORS.surface, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border,
    shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 12,
    overflow: 'hidden',
  },
  option: { height: ROW_H, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  optionActive: { backgroundColor: COLORS.lightPurple },
  optionText: { fontSize: 16, fontWeight: '600', color: COLORS.text },
  optionTextActive: { color: COLORS.primary, fontWeight: '800' },
  periodToggle: { flexDirection: 'row', backgroundColor: COLORS.surface3, borderRadius: 14, padding: 4, gap: 4, height: 52 },
  periodItem: { paddingHorizontal: 14, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  periodItemActive: { backgroundColor: COLORS.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, elevation: 2 },
  periodText: { fontSize: 14, fontWeight: '700', color: COLORS.subtext },
  periodTextActive: { color: COLORS.primary },
  btns: { flexDirection: 'row', gap: 12, marginTop: 20, zIndex: 0 },
  cancel: { flex: 1, paddingVertical: 14, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center' },
  cancelText: { fontSize: 15, fontWeight: '600', color: COLORS.subtext },
  done: { flex: 1.4, paddingVertical: 14, borderRadius: 14, backgroundColor: COLORS.primary, alignItems: 'center' },
  doneText: { fontSize: 15, fontWeight: '700', color: COLORS.white },
}));
