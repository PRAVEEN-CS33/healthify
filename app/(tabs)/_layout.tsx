import { getThemeMode, themedColors, themedStyles } from '@/constants/theme';
import DefaultAvatar from '@/components/default-avatar';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { Tabs } from 'expo-router';
import React from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const COLORS = themedColors();

/**
 * Frosted "liquid glass" backing for the floating bar: a real backdrop blur
 * (iOS / web; Android via the dimezis blur method) under a translucent tint,
 * with a hairline light rim and a brighter top edge like Apple's glass.
 */
function GlassBackground({ isDark, sidePad }: { isDark: boolean; sidePad: number }) {
  return (
    /* Outer: shadow + inset; inner: clips the blur to the pill */
    <View style={[styles.glassShadow, { left: sidePad, right: sidePad }]} pointerEvents="none">
      <View style={styles.glassClip}>
        {/* Android's blur renderer clips only to its own rounded bounds, so the radius goes on the BlurView too */}
        <BlurView
          intensity={isDark ? 50 : 70}
          tint={isDark ? 'dark' : 'light'}
          experimentalBlurMethod="dimezisBlurView"
          style={[StyleSheet.absoluteFill, { borderRadius: 32, overflow: 'hidden' }]}
        />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: isDark ? 'rgba(33,33,33,0.62)' : 'rgba(255,255,255,0.55)' }]} />
        {/* Light theme: a soft grey hairline so the bar reads against the page; dark: a faint light rim */}
        <View style={[styles.glassRim, { borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.06)' }]} />
        <View style={[styles.glassShine, { backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.9)' }]} />
      </View>
    </View>
  );
}

const TAB_META: Record<string, { label: string; on: keyof typeof Ionicons.glyphMap; off: keyof typeof Ionicons.glyphMap }> = {
  index: { label: 'Home', on: 'home', off: 'home-outline' },
  insights: { label: 'Insights', on: 'bar-chart', off: 'bar-chart-outline' },
  profile: { label: 'Profile', on: 'person', off: 'person-outline' },
};

/** One floating-bar item: icon + label inside a tinted pill when focused. */
function TabButton({ routeName, focused, onPress, onLongPress, profileImage }: {
  routeName: string; focused: boolean; onPress?: () => void; onLongPress?: () => void; profileImage: string | null;
}) {
  const meta = TAB_META[routeName] ?? { label: routeName, on: 'ellipse', off: 'ellipse-outline' };
  // Active: solid white on the dark bar, near-black on the light bar. Inactive: grey.
  const activeColor = getThemeMode() === 'dark' ? '#FFFFFF' : COLORS.text;
  const color = focused ? activeColor : COLORS.subtext;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={styles.item}
      accessibilityRole="button"
      accessibilityState={{ selected: focused }}
    >
      <View style={styles.pill}>
        {routeName === 'profile' ? (
          // Always an avatar in a ring: the photo if set, else a default person placeholder
          <View style={[styles.avatarRing, focused && { borderColor: activeColor }]}>
            <View style={styles.avatar}>
              {profileImage
                ? <Image source={{ uri: profileImage }} style={{ width: '100%', height: '100%' }} />
                : <DefaultAvatar size={22} tint={focused ? activeColor : undefined} />}
            </View>
          </View>
        ) : (
          <Ionicons name={focused ? meta.on : meta.off} size={22} color={color} />
        )}
        <Text style={[styles.label, { color }]} numberOfLines={1}>{meta.label}</Text>
      </View>
    </Pressable>
  );
}

export default function TabLayout() {
  const { isDark } = useTheme();
  const { profileImage } = useApp();
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, 12);
  const { width: winW } = useWindowDimensions();
  // The bar itself spans the full width (transparent); the pill is inset by equal
  // padding on both sides, which centres it on every platform.
  const barW = Math.min(300, winW - 88);
  const sidePad = Math.round((winW - barW) / 2);

  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarShowLabel: false,
        tabBarStyle: [styles.bar, { bottom, paddingHorizontal: sidePad + 10 }],
        tabBarBackground: () => <GlassBackground isDark={isDark} sidePad={sidePad} />,
        tabBarItemStyle: { height: '100%' },
        sceneStyle: { backgroundColor: COLORS.bg },
        tabBarButton: (props) => (
          <TabButton
            routeName={route.name}
            focused={!!((props as any)['aria-selected'] ?? props.accessibilityState?.selected)}
            onPress={props.onPress as any}
            onLongPress={props.onLongPress as any}
            profileImage={profileImage}
          />
        ),
      })}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="insights" options={{ title: 'Insights' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
      {/* Hide all other tabs from the tab bar */}
      <Tabs.Screen name="explore" options={{ href: null }} />
      {/* food-search lives in the root Stack (app/food-search.tsx), so it needs no tab entry. */}
    </Tabs>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0, right: 0,
    height: 64,
    borderTopWidth: 0,
    backgroundColor: 'transparent',
    overflow: 'visible',
    elevation: 0,
    shadowOpacity: 0,
  },
  glassClip: { ...StyleSheet.absoluteFillObject, borderRadius: 32, overflow: 'hidden' },
  glassRim: { ...StyleSheet.absoluteFillObject, borderRadius: 32, borderWidth: StyleSheet.hairlineWidth * 2 },
  glassShine: { position: 'absolute', top: 0, left: 24, right: 24, height: 1, borderRadius: 1, opacity: 0.8 },
  glassShadow: {
    position: 'absolute', top: 0, bottom: 0, borderRadius: 32,
    elevation: 12, shadowColor: '#000',
    shadowOpacity: 0.18, shadowRadius: 20, shadowOffset: { width: 0, height: 10 },
    ...(Platform.OS === 'web' ? ({ boxShadow: '0 10px 30px rgba(0,0,0,0.18)' } as any) : {}),
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', height: '100%' },
  pill: {
    alignItems: 'center', justifyContent: 'center', gap: 2,
    paddingHorizontal: 14, paddingVertical: 6, borderRadius: 22, minWidth: 64,
  },
  label: { fontSize: 12, fontWeight: '700' },
  // Photo tab: 22px image inside a 2px ring (transparent until focused), with a 2px gap between
  // Light-grey ring by default (like the Profile row icons); the active colour replaces it when focused
  avatarRing: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: COLORS.border, padding: 2, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 22, height: 22, borderRadius: 11, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
}));
