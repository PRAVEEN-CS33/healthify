import { getThemeMode, themedColors, themedStyles } from '@/constants/theme';
import { useTheme } from '@/context/ThemeContext';
import { useApp } from '@/context/AppContext';
import { STATUS, statusColor } from '@/constants/status';
import BottomSheet from '@/components/bottom-sheet';
import DefaultAvatar from '@/components/default-avatar';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Image,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import Toast from 'react-native-toast-message';

const COLORS = themedColors({ green: '#2D9B6F' });

const MEAL_ICONS: Record<string, string> = {
  Breakfast: 'sunny-outline',
  'Morning Snack': 'cafe-outline',
  Lunch: 'restaurant-outline',
  'Evening Snack': 'ice-cream-outline',
  Dinner: 'moon-outline',
};

const isSameDay = (a: Date, b: Date) =>
  a.getDate() === b.getDate() &&
  a.getMonth() === b.getMonth() &&
  a.getFullYear() === b.getFullYear();

// ── MacroBar ──────────────────────────────────────────────────────────────────
const MacroBar = ({ label, current, goal }: any) => {
  const pct = Math.min((current / goal) * 100, 100);
  const color = COLORS.primary;
  return (
    <View style={styles.macroRow}>
      <Text style={styles.macroLabel}>{label}</Text>
      <View style={styles.macroBarBg}>
        <View style={[styles.macroBarFill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
      <Text style={styles.macroValue}>
        {Math.round(current)} / {Math.round(goal)}g
      </Text>
    </View>
  );
};

// ── Tracker List Row ──────────────────────────────────────────────────────────
const TrackerRow = ({ icon, label, sub, actionIcon, onAction, onRowPress, progress, progressColor }: any) => {
  const Wrapper: any = onRowPress ? TouchableOpacity : View;
  return (
    <Wrapper style={styles.trackerRow} onPress={onRowPress} activeOpacity={0.7}>
      <View style={styles.trackerCircle}>
        <Ionicons name={icon} size={22} color={COLORS.text} />
      </View>
      <View style={{ flex: 1, minWidth: 0, marginLeft: 16, marginRight: 14 }}>
        <Text style={styles.trackerLabel}>{label}</Text>
        <Text style={styles.trackerSub}>{sub}</Text>
        {progress !== undefined && progress > 0 && (
          <View style={styles.trackerProgressBg}>
            <View style={[styles.trackerProgressFill, {
              width: `${Math.min(progress * 100, 100)}%`,
              backgroundColor: progressColor || COLORS.primary,
            }]} />
          </View>
        )}
      </View>
      <TouchableOpacity style={styles.trackerActionBtn} onPress={onRowPress || onAction}>
        <Ionicons name={actionIcon || 'add'} size={18} color={COLORS.text} />
      </TouchableOpacity>
    </Wrapper>
  );
};

// ── Mini Calendar (Modern Trending UI) ────────────────────────────────────────
const MiniCalendar = ({
  selectedDate,
  activeDays,
  stats,
  onSelect,
  onClose,
}: {
  selectedDate: Date;
  activeDays: string[];
  stats: { week: number; month: number; year: number };
  onSelect: (d: Date) => void;
  onClose: () => void;
}) => {
  const [viewMonth, setViewMonth] = useState(new Date(selectedDate));
  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const today = new Date();

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const monthName = viewMonth.toLocaleDateString('en', { month: 'long', year: 'numeric' });

  return (
    <BottomSheet visible onClose={onClose}>
          <View style={{ paddingVertical: 10 }}>
            {/* Logging stats */}
            <View style={styles.calStatsRow}>
              {([
                ['This Week', stats.week, 'calendar-outline', '#6366F1'],
                ['This Month', stats.month, 'calendar-outline', COLORS.green],
                ['This Year', stats.year, 'earth-outline', '#EC4899'],
              ] as const).map(([label, value, icon, color], i) => (
                <React.Fragment key={label}>
                  {i > 0 && <View style={styles.statDivider} />}
                  <View style={styles.statItem}>
                    <View style={[styles.statIcon, { backgroundColor: color + '20' }]}>
                      <Ionicons name={icon} size={16} color={color} />
                    </View>
                    <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                      {value || 0}
                    </Text>
                    <Text style={styles.statLabel}>{label}</Text>
                  </View>
                </React.Fragment>
              ))}
            </View>

            {/* Month Navigation */}
            <View style={styles.calHeader}>
              <TouchableOpacity
                onPress={() => { const d = new Date(viewMonth); d.setMonth(d.getMonth() - 1); setViewMonth(d); }}
                style={styles.calNavBtn}
              >
                <Ionicons name="chevron-back" size={20} color={COLORS.primary} />
              </TouchableOpacity>
              <Text style={styles.calMonthText}>{monthName}</Text>
              {/* No forward arrow once we're on the current month: future days can't be logged */}
              {viewMonth.getFullYear() < today.getFullYear() || (viewMonth.getFullYear() === today.getFullYear() && viewMonth.getMonth() < today.getMonth()) ? (
                <TouchableOpacity
                  onPress={() => { const d = new Date(viewMonth); d.setMonth(d.getMonth() + 1); setViewMonth(d); }}
                  style={styles.calNavBtn}
                >
                  <Ionicons name="chevron-forward" size={20} color={COLORS.primary} />
                </TouchableOpacity>
              ) : <View style={{ width: 36, height: 36 }} />}
            </View>

            {/* Legend */}
            <View style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: COLORS.lightOrange }]} />
              <Text style={styles.legendLabel}>Logged</Text>
              <View style={[styles.legendDot, { backgroundColor: COLORS.lightOrange, borderWidth: 1.5, borderColor: COLORS.primary, marginLeft: 12 }]} />
              <Text style={styles.legendLabel}>Today</Text>
              <View style={[styles.legendDot, { backgroundColor: COLORS.primary, marginLeft: 12 }]} />
              <Text style={styles.legendLabel}>Selected</Text>
            </View>

            {/* Day labels */}
            <View style={styles.calDayLabels}>
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                <Text key={`${d}-${i}`} style={styles.calDayLabel}>{d}</Text>
              ))}
            </View>

            {/* Calendar Grid */}
            <View style={styles.calGrid}>
              {cells.map((day, i) => {
                if (!day) return <View key={`e-${i}`} style={styles.calCell} />;
                const cellDate = new Date(year, month, day);
                const isFuture = cellDate > today;
                const isSelected = isSameDay(cellDate, selectedDate);
                const isToday = isSameDay(cellDate, today);
                const isLogged = activeDays.includes(cellDate.toDateString());
                return (
                  <TouchableOpacity
                    key={day}
                    style={[
                      styles.calCell,
                      isLogged && !isSelected && styles.calCellLogged,
                      isToday && !isSelected && styles.calCellTodayActive,
                      isSelected && styles.calCellSelected,
                    ]}
                    onPress={() => { if (!isFuture) { onSelect(cellDate); onClose(); } }}
                    disabled={isFuture}
                  >
                    <Text style={[
                      styles.calCellText,
                      isLogged && !isSelected && styles.calCellTextLogged,
                      isToday && !isSelected && styles.calCellTextToday,
                      isSelected && styles.calCellTextSelected,
                      isFuture && { color: COLORS.gray300 },
                    ]}>
                      {day}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              style={styles.calTodayBtn}
              onPress={() => { onSelect(new Date()); onClose(); }}
            >
              <Text style={styles.calTodayBtnText}>Go to Today</Text>
            </TouchableOpacity>
          </View>
    </BottomSheet>
  );
};

// ── Tracker Input Modal ───────────────────────────────────────────────────────
type TrackerModalConfig = {
  title: string;
  icon: string;
  iconColor: string;
  fields: { key: string; label: string; placeholder: string; unit: string; keyboardType?: any }[];
  onSave: (values: Record<string, string>) => void;
};

const TrackerModal = ({
  config,
  onClose,
  initialValues,
}: {
  config: TrackerModalConfig;
  onClose: () => void;
  initialValues?: Record<string, string>;
}) => {
  const [values, setValues] = useState<Record<string, string>>(initialValues || {});

  const handleSave = () => {
    const hasValue = config.fields.some(f => values[f.key] && values[f.key].trim() !== '');
    if (!hasValue) {
      Alert.alert('Please enter at least one value');
      return;
    }
    config.onSave(values);
    onClose();
  };

  return (
    <BottomSheet visible onClose={onClose}>
          <View style={styles.modalHeader}>
            <View style={[styles.modalIconWrap, { backgroundColor: config.iconColor + '20' }]}>
              <Ionicons name={config.icon as any} size={24} color={config.iconColor} />
            </View>
            <Text style={styles.modalTitle}>{config.title}</Text>
            <TouchableOpacity onPress={onClose} style={styles.modalCloseBtn}>
              <Ionicons name="close" size={22} color={COLORS.subtext} />
            </TouchableOpacity>
          </View>
          {config.fields.map(field => (
            <View key={field.key} style={styles.inputGroup}>
              <Text style={styles.inputLabel}>{field.label}</Text>
              <View style={styles.inputRow}>
                <TextInput
                  style={styles.textInput}
                  placeholder={field.placeholder}
                  placeholderTextColor={COLORS.subtext}
                  keyboardType={field.keyboardType || 'numeric'}
                  value={values[field.key] || ''}
                  onChangeText={v => setValues(prev => ({ ...prev, [field.key]: v }))}
                />
                <View style={styles.unitBadge}>
                  <Text style={styles.unitText}>{field.unit}</Text>
                </View>
              </View>
            </View>
          ))}
          <TouchableOpacity style={[styles.saveBtn, { backgroundColor: config.iconColor }]} onPress={handleSave}>
            <Text style={styles.saveBtnText}>Save</Text>
          </TouchableOpacity>
    </BottomSheet>
  );
};

// ── Food Item Action Menu (positioned below the 3-dot button) ─────────────────
const FoodItemMenu = ({
  visible,
  onClose,
  onEdit,
  onRemove,
  anchorY,
  anchorX,
}: {
  visible: boolean;
  onClose: () => void;
  onEdit: () => void;
  onRemove: () => void;
  anchorY: number;
  anchorX: number;
}) => (
  <Modal transparent animationType="fade" visible={visible} onRequestClose={onClose}>
    <TouchableOpacity style={styles.menuOverlay} activeOpacity={1} onPress={onClose}>
      <View style={[styles.menuBox, { position: 'absolute', top: anchorY, right: 16 }]}>
        <TouchableOpacity style={styles.menuItem} onPress={() => { onEdit(); onClose(); }}>
          <Ionicons name="create-outline" size={18} color={COLORS.text} />
          <Text style={styles.menuItemText}>Edit</Text>
        </TouchableOpacity>
        <View style={styles.menuDivider} />
        <TouchableOpacity style={styles.menuItem} onPress={() => { onRemove(); onClose(); }}>
          <Ionicons name="trash-outline" size={18} color={COLORS.danger} />
          <Text style={[styles.menuItemText, { color: COLORS.danger }]}>Remove</Text>
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  </Modal>
);

// ── Home Screen ───────────────────────────────────────────────────────────────
export default function HomeScreen() {
  useTheme();
  const router = useRouter();
  const {
    DAILY_GOALS, getTotalCalories, getTotalMacros,
    todayData, updateTracker, removeFoodFromMeal, mealConfigs,
    selectedDate, setSelectedDate, getDateData, streakData,
    profileName, profileImage,
  } = useApp();

  const [healthScore, setHealthScore] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      // Insights writes a small "latest" record each time it (re)calculates; show that.
      const loadScore = async () => {
        try {
          const latest = await AsyncStorage.getItem('@health_score_latest');
          if (latest) {
            const parsed = JSON.parse(latest);
            if (typeof parsed?.overall === 'number') { setHealthScore(parsed.overall); return; }
          }
          // Fallback: the 7-day analysis cache, if the latest record isn't there yet.
          const stored = await AsyncStorage.getItem('@health_score_data_7');
          if (stored) {
            const parsed = JSON.parse(stored);
            if (typeof parsed?.scores?.overall === 'number') setHealthScore(parsed.scores.overall);
          }
        } catch (e) { }
      };
      loadScore();
    }, [])
  );

  const [showCalendar, setShowCalendar] = useState(false);
  const [weeklyMacroView, setWeeklyMacroView] = useState<'calories' | 'protein' | 'carbs' | 'fats'>('calories');
  const [showMacroDropdown, setShowMacroDropdown] = useState(false);
  const [menuVisible, setMenuVisible] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState({ y: 0, x: 0 });
  const menuBtnRefs = useRef<Record<string, any>>({});

  // Header animation ticker
  const scrollAnim = useRef(new Animated.Value(0)).current;
  const [headerToggle, setHeaderToggle] = useState(0); // 0: Greeting, 1: Date

  useFocusEffect(
    useCallback(() => {
      const interval = setInterval(() => {
        Animated.timing(scrollAnim, {
          toValue: -20,
          duration: 400,
          useNativeDriver: true,
        }).start(() => {
          setHeaderToggle(prev => (prev === 0 ? 1 : 0));
          scrollAnim.setValue(20);
          Animated.timing(scrollAnim, {
            toValue: 0,
            duration: 400,
            useNativeDriver: true,
          }).start();
        });
      }, 5000);
      return () => clearInterval(interval);
    }, [scrollAnim])
  );

  // Tracker modal state
  const [activeModal, setActiveModal] = useState<
    'weight' | 'workout' | 'steps' | 'sleep' | 'water' | null
  >(null);

  const isToday = isSameDay(selectedDate, new Date());
  const dayData = getDateData(selectedDate);

  const totalCal = getTotalCalories(dayData);
  const macros = getTotalMacros(dayData);
  const calPct = Math.round((totalCal / (DAILY_GOALS.calories || 1)) * 100);

  // Current tracker values
  const currentWeight = todayData.weight ?? 0;
  const currentWorkout = todayData.workout ?? 0;
  const currentWater = todayData.water ?? 0;

  // Enabled meals from config
  const enabledMeals = mealConfigs.filter(m => m.enabled);

  const getMealCal = (mealName: string) =>
    (dayData.meals[mealName]?.items || []).reduce((s: number, i: any) => s + (i.calories || 0), 0);

  // Remove straight away (the menu tap is already explicit) and confirm with a
  // toast. Alert.alert is a no-op on web, which is why this used to do nothing there.
  const handleRemoveFood = (meal: string, itemId: string, itemName: string) => {
    removeFoodFromMeal(meal, itemId);
    Toast.show({ type: 'success', text1: `${itemName} removed from ${meal}`, visibilityTime: 1500 });
  };

  // Weekly bar data
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    // getDateData: today's live data (weekData is a snapshot from launch) and any pending writes
    const data = getDateData(d);
    const cal = data
      ? Object.values(data.meals || {}).reduce((t: number, m: any) =>
        t + (m.items || []).reduce((s: number, item: any) => s + (item.calories || 0), 0), 0)
      : 0;
    // Also compute macros for each day
    const dayMacros = { protein: 0, carbs: 0, fats: 0 };
    if (data) {
      Object.values(data.meals || {}).forEach((m: any) => {
        (m.items || []).forEach((item: any) => {
          dayMacros.protein += item.protein || 0;
          dayMacros.carbs += item.carbs || 0;
          dayMacros.fats += item.fats || 0;
        });
      });
    }
    return {
      label: d.toLocaleDateString('en', { weekday: 'short' }).toUpperCase(),
      date: d.getDate(),
      cal,
      macros: dayMacros,
      isSelected: isSameDay(d, selectedDate),
      dateObj: new Date(d),
    };
  });

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning! 👋';
    if (h < 17) return 'Good afternoon! 🌞';
    return 'Good evening! 🌙';
  };

  const displayDate = isToday
    ? `Today, ${selectedDate.toLocaleDateString('en', { month: 'long', day: 'numeric' })}`
    : selectedDate.toLocaleDateString('en', { weekday: 'long', month: 'long', day: 'numeric' });

  // Get the weekly bar value based on selected macro view
  const getBarValue = (day: typeof weekDays[0]) => {
    switch (weeklyMacroView) {
      case 'protein': return Math.round(day.macros.protein);
      case 'carbs': return Math.round(day.macros.carbs);
      case 'fats': return Math.round(day.macros.fats);
      default: return day.cal;
    }
  };

  const getBarMax = () => {
    switch (weeklyMacroView) {
      case 'protein': return DAILY_GOALS.protein;
      case 'carbs': return DAILY_GOALS.carbs;
      case 'fats': return DAILY_GOALS.fats;
      default: return DAILY_GOALS.calories;
    }
  };

  const getBarUnit = () => {
    switch (weeklyMacroView) {
      case 'protein': case 'carbs': case 'fats': return 'g';
      default: return 'Cal';
    }
  };

  const macroDropdownOptions = [
    { key: 'calories', label: 'Calories' },
    { key: 'protein', label: 'Protein' },
    { key: 'carbs', label: 'Carbs' },
    { key: 'fats', label: 'Fats' },
  ];

  const weeklyTotal = weekDays.reduce((t, d) => t + getBarValue(d), 0);
  const weeklyAvg = Math.round(weeklyTotal / 7);

  // ── Tracker modal configs ──────────────────────────────────────────────────
  const getModalConfig = (): TrackerModalConfig | null => {
    switch (activeModal) {
      case 'weight':
        return {
          title: 'Log Weight',
          icon: 'scale-outline',
          iconColor: '#6366F1',
          fields: [
            { key: 'current', label: 'Current Weight', placeholder: 'e.g. 72.5', unit: 'kg' },
          ],
          // The weight goal comes from the plan (Profile → Your Plan), not from here.
          onSave: (vals) => {
            if (vals.current) updateTracker('weight', parseFloat(vals.current));
          },
        };
      case 'workout':
        return {
          title: 'Log Workout',
          icon: 'flame-outline',
          iconColor: COLORS.danger,
          fields: [
            { key: 'calories', label: 'Calories Burned', placeholder: 'e.g. 300', unit: 'cal' },
            { key: 'duration', label: 'Duration', placeholder: 'e.g. 45', unit: 'min' },
          ],
          onSave: (vals) => {
            if (vals.calories) updateTracker('workout', (currentWorkout + parseFloat(vals.calories)));
          },
        };
      case 'steps':
        return {
          title: 'Log Steps',
          icon: 'footsteps-outline',
          iconColor: '#D946EF',
          fields: [
            { key: 'steps', label: 'Steps Taken', placeholder: 'e.g. 5000', unit: 'steps' },
          ],
          onSave: (vals) => {
            if (vals.steps) updateTracker('steps', parseInt(vals.steps));
          },
        };
      case 'sleep':
        return {
          title: 'Log Sleep',
          icon: 'moon-outline',
          iconColor: '#8B5CF6',
          fields: [
            { key: 'hours', label: 'Hours Slept', placeholder: 'e.g. 7.5', unit: 'hrs' },
          ],
          onSave: (vals) => {
            if (vals.hours) updateTracker('sleep', parseFloat(vals.hours));
          },
        };
      case 'water':
        return {
          title: 'Log Water',
          icon: 'water-outline',
          iconColor: '#3B82F6',
          fields: [
            { key: 'glasses', label: 'Glasses Consumed', placeholder: 'e.g. 3', unit: 'glasses' },
          ],
          onSave: (vals) => {
            if (vals.glasses) updateTracker('water', (currentWater + parseInt(vals.glasses)));
          },
        };
      default:
        return null;
    }
  };

  const modalConfig = getModalConfig();

  // max bar value for scaling
  const maxBarVal = Math.max(...weekDays.map(d => getBarValue(d)), getBarMax());

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle={getThemeMode() === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={COLORS.bg} />

      {/* ── Header ── */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity onPress={() => router.push('/profile')}>
            <View style={styles.headerAvatarWrap}>
              {profileImage ? (
                <Image source={{ uri: profileImage }} style={styles.headerAvatar} />
              ) : (
                <DefaultAvatar size={48} />
              )}
            </View>
          </TouchableOpacity>
          <View style={styles.headerTextGroup}>
            <View style={{ height: 20, overflow: 'hidden' }}>
              <Animated.View style={{ transform: [{ translateY: scrollAnim }] }}>
                <Text style={styles.headerTopText}>
                  {headerToggle === 0 ? greeting() : displayDate}
                </Text>
              </Animated.View>
            </View>
            <Text style={styles.headerNameText}>{profileName || 'Hero'}</Text>
          </View>
        </View>
        <TouchableOpacity style={styles.headerIconBtn} onPress={() => setShowCalendar(true)}>
          <Ionicons name="calendar-outline" size={20} color={COLORS.text} />
        </TouchableOpacity>
      </View>
      <View style={styles.headerBorder}>
        <View style={styles.headerLineLight} />
        <View style={styles.headerLineDark} />
      </View>

      <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>

        {/* ── Quick Links ── */}
        <View style={styles.quickLinksRow}>
          <TouchableOpacity style={styles.quickLinkCard} onPress={() => setShowCalendar(true)}>
            <View style={styles.quickLinkHeader}>
              <View style={[styles.quickLinkIconWrap, { backgroundColor: COLORS.orangeBg }]}>
                <Ionicons name="flame" size={24} color="#E8652A" />
              </View>
              <View style={styles.bestBadge}>
                <Ionicons name="trophy-outline" size={12} color="#E8652A" />
                <Text style={styles.bestText}>{streakData?.longestStreak || 0}</Text>
              </View>
            </View>
            <Text style={styles.quickLinkValue}>{streakData?.currentStreak || 0}</Text>
            <View>
              <Text style={styles.quickLinkTitle}>Current</Text>
              <Text style={styles.quickLinkTitle}>Day Streak</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quickLinkCard}
            onPress={() => router.push({ pathname: '/insights', params: { tab: 'Health Score', at: String(Date.now()) } })}
          >
            <View style={styles.quickLinkHeader}>
              <View style={[styles.quickLinkIconWrap, { backgroundColor: COLORS.redBg }]}>
                <Ionicons name="heart" size={24} color={COLORS.danger} />
              </View>
              <Ionicons name="chevron-forward" size={20} color={COLORS.subtext} />
            </View>
            <Text style={styles.quickLinkValue}>{healthScore !== null ? healthScore : '--'}</Text>
            <View>
              <Text style={styles.quickLinkTitle}>Overall</Text>
              <Text style={styles.quickLinkTitle}>Health Score</Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* ── Your Trackers ── */}
        <Text style={styles.sectionTitle}>Your Trackers</Text>
        <TouchableOpacity style={styles.card} onPress={() => router.push({ pathname: '/insights', params: { tab: 'All', at: String(Date.now()) } })} activeOpacity={0.8}>
          <View style={styles.cardHeader}>
            <View style={styles.cardIconWrap}>
              <Ionicons name="restaurant-outline" size={20} color={COLORS.primary} />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.cardTitle}>Track Food</Text>
              <Text style={styles.cardSub}>{totalCal} of {DAILY_GOALS.calories} Cal Eaten</Text>
            </View>
            <View style={styles.iconBtn}>
              <Ionicons name="chevron-forward" size={18} color={COLORS.primary} />
            </View>
          </View>

          {/* Ring + Macros */}
          <View style={styles.calRingRow}>
            <View style={styles.ringOuter}>
              <Svg width={74} height={74} style={{ position: 'absolute' }}>
                <Circle cx="37" cy="37" r="31" stroke={COLORS.borderLight} strokeWidth="6" fill="none" />
                <Circle
                  cx="37"
                  cy="37"
                  r="31"
                  stroke={calPct > 100 ? STATUS.low : statusColor(calPct)}
                  strokeWidth="6"
                  fill="none"
                  strokeDasharray={`${2 * Math.PI * 31}`}
                  strokeDashoffset={`${2 * Math.PI * 31 * Math.max(0, 1 - (calPct / 100))}`}
                  strokeLinecap="round"
                  transform="rotate(-90 37 37)"
                />
              </Svg>
              <View style={styles.ringCenter}>
                <Text style={[styles.ringPct, { color: calPct > 100 ? STATUS.low : statusColor(calPct) }]}>{calPct}%</Text>
              </View>
            </View>
            <View style={{ flex: 1, marginLeft: 20 }}>
              <MacroBar label="Protein" current={macros.protein} goal={DAILY_GOALS.protein} />
              <MacroBar label="Carbs" current={macros.carbs} goal={DAILY_GOALS.carbs} />
              <MacroBar label="Fats" current={macros.fats} goal={DAILY_GOALS.fats} />
              <MacroBar label="Fibre" current={macros.fibre} goal={DAILY_GOALS.fibre} />
            </View>
          </View>
        </TouchableOpacity>

        {/* ── Meal Sections (inline from today-tracking) ── */}
        {enabledMeals.map((mealConf) => {
          const meal = mealConf.name;
          // Budget always comes from meal settings, never from the stored day,
          // so the home screen matches the profile immediately.
          const mealData = { budget: mealConf.budget, items: dayData.meals[meal]?.items || [] };
          const mealCal = getMealCal(meal);
          const mealPct = mealData.budget > 0 ? Math.round((mealCal / mealData.budget) * 100) : 0;
          const mealIcon = (MEAL_ICONS[meal] || 'restaurant-outline') as keyof typeof Ionicons.glyphMap;

          return (
            <View key={meal} style={styles.mealCard}>
              <View style={styles.mealHeader}>
                <View style={styles.mealIconWrap}>
                  <Ionicons name={mealIcon} size={22} color={COLORS.text} />
                </View>
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.mealTitle}>{meal}</Text>
                  <View style={styles.mealCalRow}>
                    <Text style={styles.mealCalText}>{mealCal} / {mealData.budget} Cal</Text>
                    <View style={styles.mealProgressBg}>
                      <View style={[styles.mealProgressFill, {
                        width: `${mealPct}%`,
                        backgroundColor: COLORS.primary,
                      }]} />
                    </View>
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.mealAddBtn}
                  onPress={() => router.push({ pathname: '/food-search', params: { meal } })}
                >
                  <Ionicons name="add" size={16} color={COLORS.white} />
                </TouchableOpacity>
              </View>

              {mealData.items.length === 0 ? (
                <TouchableOpacity
                  style={styles.emptyMeal}
                  onPress={() => router.push({ pathname: '/food-search', params: { meal } })}
                >
                  <Ionicons name="add-circle-outline" size={18} color={COLORS.subtext} />
                  <Text style={styles.emptyMealText}>Add food to {meal}</Text>
                </TouchableOpacity>
              ) : (
                <View>
                  {mealData.items.map((item: any) => {
                    const menuKey = `${meal}-${item.id}`;
                    return (
                      <View key={item.id} style={styles.foodItem}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.foodName}>{item.name}</Text>
                          <Text style={styles.foodSub}
                            numberOfLines={1}
                          >
                            {item.quantity} {item.unit}
                          </Text>
                        </View>
                        <Text style={styles.foodCal}>{Math.round(item.calories)} Cal</Text>
                        <TouchableOpacity
                          ref={ref => { menuBtnRefs.current[menuKey] = ref; }}
                          onPress={() => {
                            const ref = menuBtnRefs.current[menuKey];
                            if (ref) {
                              ref.measure((_x: number, _y: number, _w: number, h: number, _px: number, py: number) => {
                                setMenuAnchor({ y: py + h, x: 0 });
                                setMenuVisible(menuKey);
                              });
                            } else {
                              setMenuVisible(menuKey);
                            }
                          }}
                          style={styles.foodMenuBtn}
                        >
                          <Ionicons name="ellipsis-vertical" size={18} color={COLORS.subtext} />
                        </TouchableOpacity>
                        <FoodItemMenu
                          visible={menuVisible === menuKey}
                          onClose={() => setMenuVisible(null)}
                          onEdit={() => {
                            router.push({
                              pathname: '/food-search',
                              params: { meal, editItem: JSON.stringify(item) }
                            });
                          }}
                          onRemove={() => handleRemoveFood(meal, item.id, item.name)}
                          anchorY={menuAnchor.y}
                          anchorX={menuAnchor.x}
                        />
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          );
        })}

        {/* ── Weight & Workout ── */}
        <View style={[styles.card, { marginTop: 8 }]}>
          <TrackerRow
            icon="scale-outline"
            label="Weight"
            sub={currentWeight > 0 ? `${currentWeight} kg logged today` : 'Tap to view tracker'}
            actionIcon="chevron-forward"
            onRowPress={() => router.push('/weight-tracker')}
            progress={currentWeight > 0 ? 0.7 : undefined}
            progressColor={COLORS.primary}
          />
          <View style={styles.divider} />
          <TrackerRow
            icon="flame-outline"
            label="Workout"
            sub={currentWorkout > 0
              ? `${currentWorkout} / ${DAILY_GOALS.workout} cal burned`
              : `Goal: ${DAILY_GOALS.workout} cal`}
            actionIcon="chevron-forward"
            onRowPress={() => router.push('/workout-tracker')}
            progress={currentWorkout / DAILY_GOALS.workout}
            progressColor={COLORS.primary}
          />
        </View>

        {/* ── Weekly Analysis ── */}
        <Text style={styles.sectionTitle}>Last 7 Days</Text>
        <View style={styles.weekCard}>
          {/* Choose Calories or Macro */}
          <View style={[styles.weekFilterRow, { zIndex: 20 }]}>
            <Text style={styles.weekFilterLabel}>Choose Calories or Macro:</Text>
            <View style={styles.weekDropdownAnchor}>
              <TouchableOpacity
                style={[styles.weekDropdown, showMacroDropdown && styles.weekDropdownOpen]}
                onPress={() => setShowMacroDropdown(v => !v)}
                activeOpacity={0.7}
              >
                <Text style={styles.weekDropdownText}>
                  {macroDropdownOptions.find(o => o.key === weeklyMacroView)?.label}
                </Text>
                <Ionicons name={showMacroDropdown ? 'chevron-up' : 'chevron-down'} size={14} color={COLORS.text} />
              </TouchableOpacity>

              {/* Anchored dropdown list */}
              {showMacroDropdown && (
                <View style={styles.weekDropdownMenu}>
                  {macroDropdownOptions.map((opt, i) => {
                    const active = weeklyMacroView === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        style={[
                          styles.weekDropdownMenuItem,
                          active && styles.weekDropdownMenuItemActive,
                          i < macroDropdownOptions.length - 1 && styles.weekDropdownMenuDivider,
                        ]}
                        onPress={() => { setWeeklyMacroView(opt.key as any); setShowMacroDropdown(false); }}
                      >
                        <Text style={[styles.weekDropdownMenuText, active && styles.weekDropdownMenuTextActive]}>{opt.label}</Text>
                        {active && <Ionicons name="checkmark" size={16} color={COLORS.primary} />}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>
          </View>

          {/* Tap anywhere else in the card to close the dropdown */}
          {showMacroDropdown && (
            <TouchableOpacity
              style={StyleSheet.absoluteFill}
              activeOpacity={1}
              onPress={() => setShowMacroDropdown(false)}
            />
          )}

          {/* Summary numbers */}
          <View style={styles.weekSummary}>
            <View>
              <Text style={styles.weekSummaryValue}>{weeklyTotal.toLocaleString()} {getBarUnit()}</Text>
              <Text style={styles.weekSummaryLabel}>Weekly Total</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.weekSummaryValue}>{weeklyAvg.toLocaleString()} {getBarUnit()}</Text>
              <Text style={styles.weekSummaryLabel}>Average Per Day</Text>
            </View>
          </View>

          {/* Bar chart */}
          <View style={styles.weekChartArea}>
            {/* Y-axis labels + target line */}
            <View style={styles.weekYAxis}>
              {(() => {
                const target = getBarMax();
                const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(target * f));
                const showMax = maxBarVal > target * 1.08;
                return (
                  <>
                    {ticks.map((v, i) => (
                      <Text
                        key={i}
                        style={[styles.weekYLabel, { position: 'absolute', right: 6, bottom: `${maxBarVal > 0 ? (v / maxBarVal) * 100 : 0}%`, transform: [{ translateY: 5 }] }, i === ticks.length - 1 && { color: '#E57373', fontWeight: '700' }]}
                      >
                        {v}
                      </Text>
                    ))}
                    {showMax && (
                      <Text style={[styles.weekYLabel, { position: 'absolute', right: 6, top: -5, color: COLORS.subtext }]}>{maxBarVal}</Text>
                    )}
                  </>
                );
              })()}
            </View>

            <View style={styles.weekBarsArea}>
              {/* Target dashed line */}
              <View style={[styles.weekTargetLine, {
                bottom: `${(getBarMax() / maxBarVal) * 100}%`,
              }]} />

              <View style={styles.barsRow}>
                {weekDays.map((day, i) => {
                  const val = getBarValue(day);
                  const barH = maxBarVal > 0 && val > 0 ? Math.max((val / maxBarVal) * 100, 2) : 0;
                  const limit = getBarMax();
                  const pct = limit > 0 ? (val / limit) * 100 : 0;
                  // Up to the target the bar is low/medium/good; anything past the target is a red cap on top.
                  const overFrac = val > limit && val > 0 ? (val - limit) / val : 0;
                  return (
                    <TouchableOpacity key={i} style={styles.barCol} onPress={() => setSelectedDate(day.dateObj)}>
                      {val > 0 && <Text style={[styles.barCalLabel, { bottom: `${barH}%` }]}>{val}</Text>}
                      <View style={[styles.bar, val > 0
                        ? { height: `${barH}%`, overflow: 'hidden', backgroundColor: statusColor(Math.min(pct, 100)) }
                        : styles.barEmpty]}>
                        {overFrac > 0 && (
                          <View style={{ height: `${overFrac * 100}%`, backgroundColor: STATUS.low }} />
                        )}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>

          {/* Day labels sit under the plot, so the bars start exactly at the 0 line */}
          <View style={styles.weekDayRow}>
            {weekDays.map((day, i) => (
              <TouchableOpacity key={i} style={styles.weekDayCol} onPress={() => setSelectedDate(day.dateObj)}>
                <Text style={[styles.barLabel, day.isSelected && { color: COLORS.primary, fontWeight: '700' }]}>{day.label}</Text>
                <Text style={styles.barDate}>{day.date}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Target indicator */}
          <View style={styles.targetRow}>
            <View style={styles.targetDash} />
            <Text style={styles.targetLabel}>Target: {getBarMax()} {getBarUnit()}</Text>
          </View>
        </View>

        <View style={{ height: 110 }} />
      </ScrollView>

      {/* Calendar Modal */}
      {showCalendar && (
        <MiniCalendar
          selectedDate={selectedDate}
          activeDays={streakData?.activeDays || []}
          stats={{
            week: streakData?.weekTotal || 0,
            month: streakData?.monthTotal || 0,
            year: streakData?.yearTotal || 0,
          }}
          onSelect={setSelectedDate}
          onClose={() => setShowCalendar(false)}
        />
      )}

      {/* Tracker Input Modal */}
      {activeModal && modalConfig && (
        <TrackerModal
          config={modalConfig}
          onClose={() => setActiveModal(null)}
        />
      )}
    </SafeAreaView>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const styles = themedStyles(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg, paddingTop: StatusBar.currentHeight ?? 0 },
  container: { flex: 1, paddingHorizontal: 16 },

  header: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 10,
    backgroundColor: COLORS.bg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center' },
  headerAvatarWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: 'hidden',
    marginRight: 14,
    backgroundColor: COLORS.surface,
    elevation: 1
  },
  headerAvatar: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
  headerTextGroup: { justifyContent: 'center' },
  headerTopText: { fontSize: 13, fontWeight: '700', color: COLORS.primary, textTransform: 'capitalize', letterSpacing: 0.5 },
  headerNameText: { fontSize: 20, fontWeight: '800', color: COLORS.text, marginTop: -1 },

  headerBorder: { height: 3 },
  headerLineLight: { height: 2, backgroundColor: 'rgba(149, 14, 219, 0.15)' },
  headerLineDark: { height: 1, backgroundColor: COLORS.primary },
  greeting: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  dateRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  dateText: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  backTodayBtn: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.lightOrange, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10,
  },
  backTodayText: { fontSize: 11, color: COLORS.primary, fontWeight: '600' },

  headerActions: { flexDirection: 'row', alignItems: 'center' },
  headerIconBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: COLORS.surface,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 4, elevation: 2,
  },

  sectionTitle: { fontSize: 17, fontWeight: '700', color: COLORS.text, marginBottom: 12, },
  card: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 16, marginBottom: 16, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },

  cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  cardIconWrap: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.lightOrange, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  cardSub: { fontSize: 12, color: COLORS.subtext, marginTop: 1 },
  iconBtn: { width: 34, height: 34, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },

  calRingRow: { flexDirection: 'row', alignItems: 'center' },
  ringOuter: { width: 74, height: 74, borderRadius: 37, alignItems: 'center', justifyContent: 'center' },

  quickLinksRow: { flexDirection: 'row', gap: 12, marginBottom: 16, marginTop: 14 },
  quickLinkCard: { flex: 1, backgroundColor: COLORS.surface, borderRadius: 24, padding: 20, alignItems: 'flex-start', shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },
  quickLinkHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginBottom: 16 },
  quickLinkIconWrap: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.lightOrange, alignItems: 'center', justifyContent: 'center' },
  quickLinkValue: { fontSize: 32, fontWeight: '800', color: COLORS.text, marginBottom: 4 },
  quickLinkTitle: { fontSize: 13, fontWeight: '600', color: COLORS.subtext, lineHeight: 18 },
  bestBadge: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.orangeBg,
    paddingHorizontal: 8, paddingVertical: 4, borderRadius: 20, gap: 3,
    borderWidth: 1, borderColor: 'rgba(149, 14, 219, 0.1)',
  },
  bestText: { fontSize: 11, fontWeight: '700', color: COLORS.subtext },
  calStatsRow: {
    flexDirection: 'row', backgroundColor: COLORS.bg, borderRadius: 16,
    paddingVertical: 12, paddingHorizontal: 8, marginBottom: 16,
  },
  statItem: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  statIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  statValue: { fontSize: 20, fontWeight: '800', color: COLORS.text, width: '100%', textAlign: 'center' },
  statLabel: { fontSize: 11, color: COLORS.subtext, fontWeight: '600', marginTop: 2 },
  statDivider: { width: 1, backgroundColor: COLORS.border, marginVertical: 6 },
  ringCenter: { position: 'absolute' },
  ringPct: { fontSize: 13, fontWeight: '800', color: COLORS.text },

  macroRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  macroLabel: { width: 46, fontSize: 11, color: COLORS.subtext },
  macroBarBg: { flex: 1, height: 5, backgroundColor: COLORS.borderLight, borderRadius: 3, overflow: 'hidden' },
  macroBarFill: { height: 5, borderRadius: 3 },
  macroValue: { width: 70, fontSize: 11, color: COLORS.text, textAlign: 'right' },

  // ── Meal cards (inline) ──
  mealCard: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 14, marginBottom: 10, shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 6, elevation: 2 },
  mealHeader: { flexDirection: 'row', alignItems: 'center' },
  mealIconWrap: {
    width: 48, height: 48, borderRadius: 24,
    backgroundColor: COLORS.surface,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 6, elevation: 1,
    borderWidth: 1, borderColor: COLORS.borderLight,
  },
  mealTitle: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  mealCalRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 },
  mealCalText: { fontSize: 12, color: COLORS.subtext, minWidth: 80 },
  mealProgressBg: { flex: 1, height: 4, backgroundColor: COLORS.borderLight, borderRadius: 2, overflow: 'hidden', maxWidth: 140 },
  mealProgressFill: { height: 4, borderRadius: 2 },
  mealAddBtn: { width: 28, height: 28, borderRadius: 14, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  emptyMeal: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12, marginTop: 10, borderRadius: 10, backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.border, borderStyle: 'dashed' },
  emptyMealText: { fontSize: 13, color: COLORS.subtext },
  foodItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, marginTop: 4, borderTopWidth: 1, borderTopColor: COLORS.surface2 },
  foodName: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  foodSub: { fontSize: 11, color: COLORS.subtext, marginTop: 2 },
  foodCal: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  foodMenuBtn: { marginLeft: 4, padding: 6 },

  // Food item action menu
  menuOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.25)', justifyContent: 'center', alignItems: 'center' },
  menuBox: { backgroundColor: COLORS.surface, borderRadius: 12, paddingVertical: 4, minWidth: 160, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 12, elevation: 8 },
  menuItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 10 },
  menuItemText: { fontSize: 15, fontWeight: '500', color: COLORS.text },
  menuDivider: { height: 1, backgroundColor: COLORS.surface3, marginHorizontal: 12 },

  // Tracker rows
  trackerRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
  trackerCircle: {
    width: 52, height: 52, borderRadius: 26,
    backgroundColor: COLORS.surface,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 6, elevation: 1,
    borderWidth: 1, borderColor: COLORS.borderLight,
  },
  trackerLabel: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  trackerSub: { fontSize: 13, color: COLORS.subtext, marginTop: 2 },
  trackerProgressBg: { height: 4, backgroundColor: COLORS.borderLight, borderRadius: 2, marginTop: 6, overflow: 'hidden' },
  trackerProgressFill: { height: 4, borderRadius: 2 },
  trackerActionBtn: { width: 34, height: 34, borderRadius: 8, borderWidth: 1.5, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  divider: { height: 1, backgroundColor: COLORS.surface3, marginLeft: 68 },

  // ── Weekly Analysis ──
  weekCard: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 16, marginBottom: 16, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },
  weekTitleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  weekTitleText: { fontSize: 18, fontWeight: '600', color: COLORS.text },
  weekShareBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },

  weekFilterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 },
  weekFilterLabel: { fontSize: 14, color: COLORS.subtext },
  weekDropdown: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20,
    borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface,
  },
  weekDropdownText: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  weekDropdownOpen: { borderColor: COLORS.primary },
  weekDropdownAnchor: { position: 'relative', zIndex: 30 },
  weekDropdownMenu: {
    position: 'absolute', top: 42, right: 0, minWidth: 160,
    backgroundColor: COLORS.surface, borderRadius: 14, overflow: 'hidden',
    borderWidth: 1, borderColor: COLORS.border,
    shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 10,
    zIndex: 30,
  },
  weekDropdownMenuItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 11, gap: 12 },
  weekDropdownMenuItemActive: { backgroundColor: COLORS.lightPurple },
  weekDropdownMenuDivider: { borderBottomWidth: 1, borderBottomColor: COLORS.surface3 },
  weekDropdownMenuText: { fontSize: 14, fontWeight: '500', color: COLORS.text },
  weekDropdownMenuTextActive: { color: COLORS.primary, fontWeight: '700' },

  weekSummary: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 20 },
  weekSummaryValue: { fontSize: 24, fontWeight: '400', color: COLORS.text },
  weekSummaryLabel: { fontSize: 13, color: COLORS.subtext, marginTop: 2 },

  // Bar chart area
  weekChartArea: { flexDirection: 'row', height: 130, marginTop: 24 },
  weekYAxis: { width: 40, position: 'relative' },
  weekYLabel: { fontSize: 10, color: COLORS.subtext },
  weekBarsArea: { flex: 1, position: 'relative', borderBottomWidth: 1, borderBottomColor: COLORS.border },
  weekTargetLine: {
    position: 'absolute', left: 0, right: 0, height: 0,
    borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: '#E57373',
    zIndex: 1,
  },
  barsRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: '100%' },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%', position: 'relative' },
  barCalLabel: { position: 'absolute', left: 0, right: 0, textAlign: 'center', fontSize: 9, color: COLORS.subtext, marginBottom: 3, fontWeight: '600' },
  bar: { width: '60%', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  barEmpty: { height: 2, backgroundColor: COLORS.border },
  weekDayRow: { flexDirection: 'row', marginLeft: 40, marginTop: 6, marginBottom: 8 },
  weekDayCol: { flex: 1, alignItems: 'center' },
  barLabel: { fontSize: 9, color: COLORS.subtext },
  barDate: { fontSize: 9, color: COLORS.subtext },
  targetRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  targetDash: { width: 20, height: 0, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: COLORS.danger, marginRight: 6 },
  targetLabel: { fontSize: 11, color: COLORS.danger },

  // Calendar (Modern UI)
  calOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  calBox: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 24, width: '88%', shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 24, elevation: 12 },
  calHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 },
  calNavBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.lightOrange, alignItems: 'center', justifyContent: 'center' },
  calMonthText: { fontSize: 17, fontWeight: '700', color: COLORS.text },
  calDayLabels: { flexDirection: 'row', marginBottom: 12 },
  calDayLabel: { flex: 1, textAlign: 'center', fontSize: 13, fontWeight: '700', color: COLORS.subtext },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', width: '100%' },
  calCell: {
    width: '14.28%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calCellSelected: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
  },
  calCellToday: { backgroundColor: COLORS.lightOrange },
  calCellLogged: { backgroundColor: COLORS.lightOrange, borderRadius: 12 },
  calCellTextLogged: { fontWeight: '700' },
  legendRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendLabel: { fontSize: 11, color: COLORS.subtext, marginLeft: 4, fontWeight: '500' },
  calCellText: { fontSize: 14, color: COLORS.text, fontWeight: '500' },
  calCellTextSelected: { color: COLORS.white, fontWeight: '700' },
  calCellTextToday: { color: COLORS.primary, fontWeight: '700' },
  calCellTodayActive: {
    backgroundColor: COLORS.lightOrange,
    borderWidth: 2,
    borderColor: COLORS.primary,
    borderRadius: 12,
  },
  calTodayBtn: {
    marginTop: 16,
    height: 50,
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  calTodayBtnText: { fontSize: 15, fontWeight: '700', color: COLORS.white },

  // Tracker Input Modal
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: Platform.OS === 'ios' ? 40 : 24,
    shadowColor: '#000', shadowOpacity: 0, shadowRadius: 0, elevation: 0,
  },
  modalHandle: { width: 40, height: 4, backgroundColor: COLORS.border, borderRadius: 2, alignSelf: 'center', marginBottom: 20 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 24 },
  modalIconWrap: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  modalTitle: { flex: 1, fontSize: 18, fontWeight: '700', color: COLORS.text, marginLeft: 12 },
  modalCloseBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', },

  inputGroup: { marginBottom: 16 },
  inputLabel: { fontSize: 13, fontWeight: '600', color: COLORS.subtext, marginBottom: 8 },
  inputRow: { flexDirection: 'row', alignItems: 'center' },
  textInput: {
    flex: 1,
    height: 50,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 16,
    fontSize: 16,
    color: COLORS.text,
    backgroundColor: COLORS.surface2,
  },
  unitBadge: {
    marginLeft: 10,
    backgroundColor: COLORS.surface3,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    minWidth: 55,
    alignItems: 'center',
  },
  unitText: { fontSize: 13, fontWeight: '600', color: COLORS.subtext },

  saveBtn: {
    marginTop: 8,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { fontSize: 16, fontWeight: '700', color: COLORS.white },
}));
