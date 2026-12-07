import { themedColors, themedStyles } from '@/constants/theme';
import { ThemePreference, useTheme } from '@/context/ThemeContext';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, View } from 'react-native';

const COLORS = themedColors();

const SEG = 36;   // width of one position
const PAD = 3;    // track inset around the thumb

const OPTIONS: { key: ThemePreference; icon: keyof typeof Ionicons.glyphMap; iconOn: keyof typeof Ionicons.glyphMap; label: string }[] = [
  { key: 'light', icon: 'sunny-outline', iconOn: 'sunny', label: 'Light theme' },
  { key: 'system', icon: 'phone-portrait-outline', iconOn: 'phone-portrait', label: 'System theme' },
  { key: 'dark', icon: 'moon-outline', iconOn: 'moon', label: 'Dark theme' },
];

/**
 * Three-position theme switch: sun · phone · moon. Tap a position, or drag the
 * thumb and let go; it snaps to the nearest one. The phone follows the system theme.
 */
export default function ThemeSlider() {
  const { preference, setPreference } = useTheme();
  const index = Math.max(0, OPTIONS.findIndex(o => o.key === preference));
  const x = useRef(new Animated.Value(index * SEG)).current;
  const start = useRef(0);
  const indexRef = useRef(index);
  indexRef.current = index;

  useEffect(() => {
    Animated.spring(x, { toValue: index * SEG, useNativeDriver: true, damping: 18, stiffness: 220, mass: 0.7 }).start();
  }, [index, x]);

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { start.current = indexRef.current * SEG; },
    onPanResponderMove: (_e, g) => x.setValue(Math.min(SEG * 2, Math.max(0, start.current + g.dx))),
    onPanResponderRelease: (_e, g) => {
      const i = Math.round(Math.min(SEG * 2, Math.max(0, start.current + g.dx)) / SEG);
      if (i === indexRef.current) {
        Animated.spring(x, { toValue: i * SEG, useNativeDriver: true, damping: 18, stiffness: 220 }).start();
      }
      setPreference(OPTIONS[i].key);
    },
  }), [x, setPreference]);

  const activeColor = (k: ThemePreference) => (k === 'light' ? COLORS.amber : COLORS.primary);

  return (
    <View style={styles.track} {...pan.panHandlers} accessibilityRole="radiogroup" accessibilityLabel="Theme">
      <Animated.View pointerEvents="none" style={[styles.thumb, { transform: [{ translateX: x }] }]} />
      {OPTIONS.map((o, i) => {
        const on = i === index;
        return (
          <Pressable
            key={o.key}
            style={styles.seg}
            onPress={() => setPreference(o.key)}
            hitSlop={4}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
          >
            <Ionicons name={on ? o.iconOn : o.icon} size={17} color={on ? activeColor(o.key) : COLORS.muted} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  track: {
    flexDirection: 'row', padding: PAD, borderRadius: 20,
    backgroundColor: COLORS.surface3, borderWidth: 1, borderColor: COLORS.borderLight,
  },
  thumb: {
    position: 'absolute', top: PAD, left: PAD, width: SEG, height: 30, borderRadius: 15,
    backgroundColor: COLORS.surface,
    shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 2,
  },
  seg: { width: SEG, height: 30, alignItems: 'center', justifyContent: 'center' },
}));
