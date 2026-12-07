import { themedColors } from '@/constants/theme';
import { AppProvider } from '@/context/AppContext';
import { ThemeProvider, useTheme } from '@/context/ThemeContext';
import { DarkTheme, DefaultTheme, ThemeProvider as NavThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Toast, { BaseToast, ErrorToast, ToastConfig } from 'react-native-toast-message';

const COLORS = themedColors();

const toastStyle = (accent: string) => ({
  borderLeftColor: accent,
  backgroundColor: COLORS.toastBg,
  height: 48,
});
const toastText = { fontSize: 14, fontWeight: '600' as const, color: '#FFFFFF' };

const toastConfig: ToastConfig = {
  success: (props) => (
    <BaseToast {...props} text1NumberOfLines={1} style={toastStyle(COLORS.toastBg)} contentContainerStyle={{ paddingHorizontal: 15 }} text1Style={toastText} />
  ),
  error: (props) => (
    <ErrorToast {...props} text1NumberOfLines={1} style={toastStyle('#ff0000')} contentContainerStyle={{ paddingHorizontal: 15 }} text1Style={toastText} />
  ),
  info: (props) => (
    <BaseToast {...props} text1NumberOfLines={1} style={toastStyle(COLORS.primary)} contentContainerStyle={{ paddingHorizontal: 15 }} text1Style={toastText} />
  ),
};

/** Inside the providers so the status bar and navigator background follow the theme. */
function Shell() {
  const { isDark } = useTheme();
  // The stack slides screens over the native window; paint it in the theme colour so
  // the gap revealed mid-animation never flashes white in dark mode.
  useEffect(() => { SystemUI.setBackgroundColorAsync(COLORS.bg).catch(() => {}); }, [isDark]);
  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {/* Hand the navigator the page colour so its own container never flashes grey/white between screens */}
      <NavThemeProvider value={{ ...(isDark ? DarkTheme : DefaultTheme), colors: { ...(isDark ? DarkTheme : DefaultTheme).colors, background: COLORS.bg, card: COLORS.bg, primary: COLORS.primary, text: COLORS.text, border: COLORS.border } }}>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'ios_from_right',
          animationDuration: 320,
          contentStyle: { backgroundColor: COLORS.bg },
        }}
      >
        <Stack.Screen name="(tabs)" />
      </Stack>
      </NavThemeProvider>
      <Toast config={toastConfig} position="bottom" bottomOffset={100} />
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppProvider>
          <Shell />
        </AppProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
