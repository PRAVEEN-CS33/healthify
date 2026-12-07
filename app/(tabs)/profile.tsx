import { themedColors, themedStyles } from '@/constants/theme';
import { useTheme } from '@/context/ThemeContext';
import { calcMealMacros, caloriesFromMacros, distributeMealBudgets } from '@/constants/mealMacros';
import { MealConfig, useApp } from '@/context/AppContext';
import { describeAIConfig, getAIConfig, loadAIConfig } from '@/services/aiConfig';
import BottomSheet from '@/components/bottom-sheet';
import DefaultAvatar from '@/components/default-avatar';
import ThemeSlider from '@/components/theme-slider';
import { TimePickerPanel } from '@/components/time-picker-sheet';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert, Image, Keyboard, Platform, SafeAreaView, ScrollView, StatusBar, StyleSheet,
  Text, TextInput, TouchableOpacity, View
} from 'react-native';

const COLORS = themedColors({ green: '#2D9B6F' });

const MEAL_ICONS: Record<string, string> = {
  Breakfast: 'sunny-outline',
  'Morning Snack': 'cafe-outline',
  Lunch: 'restaurant-outline',
  'Evening Snack': 'ice-cream-outline',
  Dinner: 'moon-outline',
};

const SettingRow = ({ icon, title, sub, onPress }: any) => (
  <TouchableOpacity style={styles.settingRow} onPress={onPress}>
    <View style={styles.settingIcon}>
      <Ionicons name={icon} size={20} color={COLORS.subtext} />
    </View>
    <View style={{ flex: 1, marginLeft: 12 }}>
      <Text style={styles.settingTitle}>{title}</Text>
      {sub ? <Text style={styles.settingSub}>{sub}</Text> : null}
    </View>
    <Ionicons name="chevron-forward" size={16} color={COLORS.subtext} />
  </TouchableOpacity>
);

// ── Generic Input Modal ──
const InputModal = ({ visible, title, fields, onSave, onClose, footer, derive }: {
  visible: boolean;
  title: string;
  fields: { key: string; label: string; value: string; unit?: string }[];
  onSave: (values: Record<string, string>) => void;
  onClose: () => void;
  /** Optional live hint rendered below the inputs, given the current values. */
  footer?: (values: Record<string, string>) => React.ReactNode;
  /**
   * Optional: when a field changes, return other fields to update alongside it
   * (e.g. recalculate macros when calories change).
   */
  derive?: (key: string, value: string, values: Record<string, string>) => Record<string, string> | void;
}) => {
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(fields.map(f => [f.key, f.value]))
  );

  const handleChange = (key: string, value: string) => {
    setValues(prev => {
      const next = { ...prev, [key]: value };
      const extra = derive?.(key, value, next);
      return extra ? { ...next, ...extra } : next;
    });
  };

  React.useEffect(() => {
    if (visible) {
      setValues(Object.fromEntries(fields.map(f => [f.key, f.value])));
    }
  }, [visible]);

  return (
    <BottomSheet visible={visible} onClose={onClose}>
          <Text style={styles.modalTitle}>{title}</Text>
          {fields.map(f => (
            <View key={f.key} style={styles.inputGroup}>
              <Text style={styles.inputLabel}>{f.label}</Text>
              <View style={styles.inputRow}>
                <TextInput
                  style={styles.modalInput}
                  value={values[f.key]}
                  onChangeText={v => handleChange(f.key, v)}
                  keyboardType="numeric"
                  selectTextOnFocus
                />
                {f.unit ? <Text style={styles.unitText}>{f.unit}</Text> : null}
              </View>
            </View>
          ))}
          {footer ? footer(values) : null}
          <View style={styles.modalBtns}>
            <TouchableOpacity style={styles.modalCancel} onPress={onClose}>
              <Text style={styles.modalCancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalSave} onPress={() => { onSave(values); onClose(); }}>
              <Text style={styles.modalSaveText}>Save</Text>
            </TouchableOpacity>
          </View>
    </BottomSheet>
  );
};

// ── Meal Settings Modal ──
const MealSettingsModal = ({ visible, configs, dailyCalories, onSave, onClose }: {
  visible: boolean;
  configs: MealConfig[];
  dailyCalories: number;
  onSave: (configs: MealConfig[]) => void;
  onClose: () => void;
}) => {
  const [localConfigs, setLocalConfigs] = useState<MealConfig[]>(configs);
  // Budget inputs are kept as strings so the user can clear/retype freely.
  const [budgetText, setBudgetText] = useState<Record<string, string>>({});
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTime, setNewTime] = useState('');
  const [newBudget, setNewBudget] = useState('');
  // Which time is being picked: an existing meal's index, or 'new' for the add form.
  const [timeTarget, setTimeTarget] = useState<number | 'new' | null>(null);
  const listRef = React.useRef<ScrollView>(null);
  const openTime = (t: number | 'new') => { Keyboard.dismiss(); setTimeTarget(t); };
  // Bring the new-meal form into view when it opens (it sits at the end of the list).
  React.useEffect(() => { if (showAdd) setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50); }, [showAdd]);
  const timeValue = timeTarget === 'new' ? newTime : timeTarget !== null ? localConfigs[timeTarget]?.time : undefined;

  React.useEffect(() => {
    if (visible) {
      setLocalConfigs(configs.map(c => ({ ...c })));
      setBudgetText(Object.fromEntries(configs.map(c => [c.name, String(c.budget)])));
      setShowAdd(false);
      setNewName(''); setNewTime(''); setNewBudget('');
    }
  }, [visible]);

  const enabledTotal = localConfigs
    .filter(m => m.enabled)
    .reduce((s, m) => s + (parseInt(budgetText[m.name] ?? '') || 0), 0);
  const diff = dailyCalories - enabledTotal;
  const balanced = diff === 0;

  const toggle = (index: number) => {
    setLocalConfigs(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], enabled: !updated[index].enabled };
      return updated;
    });
  };

  const setTime = (index: number, time: string) => {
    setLocalConfigs(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], time };
      return updated;
    });
  };

  const applyBudgetsFromText = (list: MealConfig[]) =>
    list.map(m => ({ ...m, budget: parseInt(budgetText[m.name] ?? '') || 0 }));

  const autoBalance = () => {
    const distributed = distributeMealBudgets(dailyCalories, applyBudgetsFromText(localConfigs));
    setLocalConfigs(distributed);
    setBudgetText(Object.fromEntries(distributed.map(c => [c.name, String(c.budget)])));
  };

  const addMeal = () => {
    const name = newName.trim();
    if (!name) { Alert.alert('Meal name required', 'Give your meal a name, e.g. "Post-workout".'); return; }
    if (localConfigs.some(m => m.name.toLowerCase() === name.toLowerCase())) {
      Alert.alert('Already exists', `You already have a meal called "${name}".`); return;
    }
    const budget = parseInt(newBudget) || 0;
    const meal: MealConfig = { name, enabled: true, budget, time: newTime.trim() || '—', emoji: '🍽️', custom: true };
    setLocalConfigs(prev => [...prev, meal]);
    setBudgetText(prev => ({ ...prev, [name]: String(budget) }));
    setShowAdd(false);
    setNewName(''); setNewTime(''); setNewBudget('');
  };

  // Immediate removal: the sheet is a draft until "Save Changes", so Cancel still undoes it.
  // (Alert.alert is a no-op on web, which is why the old confirm never fired there.)
  const removeMeal = (name: string) => {
    setLocalConfigs(prev => prev.filter(m => m.name !== name));
    setBudgetText(prev => { const n = { ...prev }; delete n[name]; return n; });
  };

  const handleSave = () => {
    const withBudgets = applyBudgetsFromText(localConfigs);
    if (!withBudgets.some(m => m.enabled)) {
      Alert.alert('No meals enabled', 'Enable at least one meal to track.'); return;
    }
    onSave(withBudgets);
    onClose();
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeight="88%">
      {timeTarget !== null ? (
        /* Same sheet, different body: pick the time here, then return to the list */
        <TimePickerPanel
          value={timeValue}
          title={timeTarget === 'new' ? 'Meal time' : `${localConfigs[timeTarget]?.name} time`}
          onSelect={t => {
            if (timeTarget === 'new') setNewTime(t);
            else setTime(timeTarget, t);
          }}
          onClose={() => setTimeTarget(null)}
        />
      ) : (
        <>
          <Text style={styles.modalTitle}>Meals & Schedule</Text>
          <Text style={styles.modalSubtitle}>Toggle meals, set a time and a calorie portion for each</Text>

          <ScrollView ref={listRef} showsVerticalScrollIndicator={false} style={{ maxHeight: 380, flexShrink: 1 }} keyboardShouldPersistTaps="handled">
            {localConfigs.map((meal, i) => (
              <View key={meal.name} style={[styles.mealRow, !meal.enabled && { opacity: 0.55 }]}>
                <TouchableOpacity onPress={() => toggle(i)} style={[styles.radio, meal.enabled && styles.radioActive]}>
                  {meal.enabled && <View style={styles.radioDot} />}
                </TouchableOpacity>
                <View style={styles.mealIconWrap}>
                  <Ionicons
                    name={(MEAL_ICONS[meal.name] || 'restaurant-outline') as any}
                    size={18}
                    color={COLORS.primary}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.mealName} numberOfLines={1}>{meal.name}</Text>
                  <TouchableOpacity
                    style={styles.timeChip}
                    onPress={() => openTime(i)}
                    disabled={!meal.enabled}
                    hitSlop={6}
                  >
                    <Ionicons name="time-outline" size={12} color={COLORS.subtext} />
                    <Text style={styles.timeChipText}>{meal.time || 'Set time'}</Text>
                    <Ionicons name="chevron-down" size={12} color={COLORS.subtext} />
                  </TouchableOpacity>
                </View>
                <View style={styles.budgetInputWrap}>
                  <TextInput
                    style={styles.budgetInput}
                    value={budgetText[meal.name] ?? ''}
                    onChangeText={v => setBudgetText(prev => ({ ...prev, [meal.name]: v.replace(/[^0-9]/g, '') }))}
                    keyboardType="numeric"
                    selectTextOnFocus
                    editable={meal.enabled}
                  />
                  <Text style={styles.budgetUnit}>Cal</Text>
                </View>
                {meal.custom ? (
                  <TouchableOpacity onPress={() => removeMeal(meal.name)} style={styles.mealDeleteBtn} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${meal.name}`}>
                    <View style={styles.mealRemoveCircle}>
                      <Ionicons name="close" size={14} color={COLORS.subtext} />
                    </View>
                  </TouchableOpacity>
                ) : <View style={styles.mealDeleteBtn} />}
              </View>
            ))}

            {showAdd ? (
              <View style={styles.addMealBox}>
                <View style={styles.addMealHeader}>
                  <View style={styles.addMealIcon}>
                    <Ionicons name="restaurant-outline" size={16} color={COLORS.primary} />
                  </View>
                  <Text style={styles.addMealTitle}>New meal</Text>
                </View>

                <Text style={styles.fieldLabel}>Name</Text>
                <TextInput
                  style={styles.fieldInput}
                  value={newName}
                  onChangeText={setNewName}
                  placeholder="e.g. Post-workout"
                  placeholderTextColor={COLORS.muted}
                  autoFocus
                  returnKeyType="done"
                />

                <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Time</Text>
                    <TouchableOpacity style={styles.fieldInput} onPress={() => openTime('new')} activeOpacity={0.7}>
                      <View style={styles.fieldInner}>
                        <Ionicons name="time-outline" size={16} color={newTime ? COLORS.primary : COLORS.muted} />
                        <Text style={[styles.fieldValue, !newTime && { color: COLORS.muted }]}>{newTime || 'Pick a time'}</Text>
                        <Ionicons name="chevron-down" size={14} color={COLORS.muted} style={{ marginLeft: 'auto' }} />
                      </View>
                    </TouchableOpacity>
                  </View>
                  <View style={{ width: 120 }}>
                    <Text style={styles.fieldLabel}>Calories</Text>
                    <View style={[styles.fieldInput, styles.fieldInner]}>
                      <TextInput
                        style={styles.fieldValueInput}
                        value={newBudget}
                        onChangeText={v => setNewBudget(v.replace(/[^0-9]/g, ''))}
                        placeholder="0"
                        placeholderTextColor={COLORS.muted}
                        keyboardType="numeric"
                      />
                      <Text style={styles.fieldUnit}>Cal</Text>
                    </View>
                  </View>
                </View>
                <Text style={styles.fieldHint}>Leave calories at 0 to give it a typical share on save.</Text>

                <View style={[styles.modalBtns, { marginTop: 14 }]}>
                  <TouchableOpacity style={styles.modalCancel} onPress={() => setShowAdd(false)}>
                    <Text style={styles.modalCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.modalSave, { backgroundColor: COLORS.green }]} onPress={addMeal}>
                    <Text style={styles.modalSaveText}>Add Meal</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <TouchableOpacity style={styles.addMealRow} onPress={() => setShowAdd(true)}>
                <Ionicons name="add-circle-outline" size={20} color={COLORS.primary} />
                <Text style={styles.addMealText}>Add custom meal</Text>
              </TouchableOpacity>
            )}
          </ScrollView>

          {/* Total vs daily budget */}
          <View style={[styles.totalBar, !balanced && styles.totalBarWarn]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.totalText}>
                Total <Text style={{ fontWeight: '800' }}>{enabledTotal}</Text> / {dailyCalories} Cal
              </Text>
              <Text style={styles.totalHint}>
                {balanced
                  ? 'Matches your daily calorie budget'
                  : diff > 0
                    ? `${diff} Cal unassigned — will be spread on save`
                    : `${-diff} Cal over budget — will be scaled down on save`}
              </Text>
            </View>
            {!balanced && (
              <TouchableOpacity style={styles.balanceBtn} onPress={autoBalance}>
                <Ionicons name="scale-outline" size={14} color={COLORS.primary} />
                <Text style={styles.balanceBtnText}>Auto-balance</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.modalBtns}>
            <TouchableOpacity style={styles.modalCancel} onPress={onClose}>
              <Text style={styles.modalCancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalSave} onPress={handleSave}>
              <Text style={styles.modalSaveText}>Save Changes</Text>
            </TouchableOpacity>
          </View>
        </>
      )}
    </BottomSheet>
  );
};

export default function ProfileScreen() {
  const { isDark, preference } = useTheme();
  const router = useRouter();
  const {
    DAILY_GOALS, updateGoals,
    mealConfigs, updateMealConfigs,
    updateProfile, profileName: globalName, profileImage: globalImage
  } = useApp();
  const [activeModal, setActiveModal] = useState<string | null>(null);

  // AI provider summary for the Settings row; refreshed when returning from /settings.
  const [aiSummary, setAiSummary] = useState(() => describeAIConfig(getAIConfig()));
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadAIConfig().then(() => { if (alive) setAiSummary(describeAIConfig(getAIConfig())); });
      return () => { alive = false; };
    }, [])
  );

  const [profileName, setProfileName] = useState(globalName);
  const [profileImage, setProfileImage] = useState<string | null>(globalImage);

  const [editName, setEditName] = useState(globalName);

  useEffect(() => {
    setProfileName(globalName);
    setProfileImage(globalImage);
    setEditName(globalName);
  }, [globalName, globalImage]);

  const handlePickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.5,
    });

    if (!result.canceled && result.assets && result.assets.length > 0) {
      setProfileImage(result.assets[0].uri);
    }
  };

  const handleSaveProfile = async () => {
    const finalName = editName.trim() || profileName;
    updateProfile(finalName, profileImage);
    setActiveModal(null);
  };

  const enabledCount = mealConfigs.filter(m => m.enabled).length;
  const enabledNames = mealConfigs.filter(m => m.enabled).map(m => m.name).join(' • ');

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Profile</Text>
        <Text style={styles.headerSub}>Personal settings</Text>
      </View>
      <View style={styles.headerBorder}>
        <View style={styles.headerLineLight} />
        <View style={styles.headerLineDark} />
      </View>
      <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>

        <TouchableOpacity style={[styles.card, styles.profileCard]} onPress={() => setActiveModal('editprofile')} activeOpacity={0.75}>
          {/* Same light-grey ringed circle as the other row icons, photo inside */}
          <View style={styles.settingIcon}>
            {profileImage ? (
              <Image source={{ uri: profileImage }} style={styles.avatarImageSm} />
            ) : (
              <DefaultAvatar size={28} />
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0, marginLeft: 12 }}>
            <Text style={styles.profileName} numberOfLines={1}>{profileName}</Text>
            <Text style={styles.profileSub}>Tap to edit name &amp; photo</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={COLORS.subtext} />
        </TouchableOpacity>

        {/* Theme: light · system · dark */}
        <View style={[styles.card, styles.themeRow]}>
          <View style={styles.settingIcon}>
            <Ionicons name={preference === 'system' ? 'phone-portrait-outline' : isDark ? 'moon' : 'sunny'} size={20} color={COLORS.subtext} />
          </View>
          <View style={{ flex: 1, marginLeft: 12, minWidth: 0 }}>
            <Text style={styles.settingTitle}>Appearance</Text>
            <Text style={styles.settingSub} numberOfLines={1}>
              {preference === 'system' ? `System · ${isDark ? 'Dark' : 'Light'}` : isDark ? 'Dark' : 'Light'}
            </Text>
          </View>
          <ThemeSlider />
        </View>

        <View style={styles.card}>
          <SettingRow
            icon="restaurant-outline"
            title="Calorie & Macro Goals"
            sub={`${DAILY_GOALS.calories} Cal • P ${DAILY_GOALS.protein}g • C ${DAILY_GOALS.carbs}g • F ${DAILY_GOALS.fats}g • Fi ${DAILY_GOALS.fibre}g`}
            onPress={() => setActiveModal('nutrition')}
          />
          <View style={styles.divider} />
          <SettingRow
            icon="cafe-outline"
            title="Meals & Schedule"
            sub={`${enabledCount} meals active • ${enabledNames}`}
            onPress={() => setActiveModal('meals')}
          />
          <View style={styles.divider} />
          <SettingRow icon="flame-outline" title="Workout Calorie Goal" sub={`${DAILY_GOALS.workout} cal`} onPress={() => setActiveModal('workout')} />
        </View>

        <View style={styles.card}>
          <SettingRow
            icon="sparkles-outline"
            title="AI Provider"
            sub={aiSummary}
            onPress={() => router.push('/settings')}
          />
        </View>

        <View style={{ height: 110 }} />
      </ScrollView>

      {/* ── Calorie & Macro Goals Modal ── */}
      <InputModal
        visible={activeModal === 'nutrition'}
        title="Calorie & Macro Goals"
        fields={[
          { key: 'calories', label: 'Daily Calorie Budget', value: DAILY_GOALS.calories.toString(), unit: 'Cal' },
          { key: 'protein', label: 'Protein', value: DAILY_GOALS.protein.toString(), unit: 'g' },
          { key: 'carbs', label: 'Carbs', value: DAILY_GOALS.carbs.toString(), unit: 'g' },
          { key: 'fats', label: 'Fats', value: DAILY_GOALS.fats.toString(), unit: 'g' },
          { key: 'fibre', label: 'Fibre', value: DAILY_GOALS.fibre.toString(), unit: 'g' },
        ]}
        onSave={(v) => {
          const calories = parseInt(v.calories) || DAILY_GOALS.calories;
          const macros = {
            protein: parseInt(v.protein) || DAILY_GOALS.protein,
            carbs: parseInt(v.carbs) || DAILY_GOALS.carbs,
            fats: parseInt(v.fats) || DAILY_GOALS.fats,
            fibre: parseInt(v.fibre) || DAILY_GOALS.fibre,
          };
          const macrosChanged = (Object.keys(macros) as (keyof typeof macros)[]).some(k => macros[k] !== DAILY_GOALS[k]);
          // Only calories changed → macros & meal portions scale proportionally (handled in context).
          // Any macro edited → save exactly what was typed.
          updateGoals(macrosChanged ? { calories, ...macros } : { calories });
        }}
        onClose={() => setActiveModal(null)}
        derive={(key, value) => {
          // Typing a new calorie budget recalculates the macros live, keeping the
          // current protein/carb/fat split. The macro fields stay editable after.
          if (key !== 'calories') return;
          const cal = parseInt(value);
          if (!cal || cal <= 0) return;
          const base = DAILY_GOALS.calories > 0
            ? DAILY_GOALS
            : { ...DAILY_GOALS, ...calcMealMacros(cal) };
          const r = DAILY_GOALS.calories > 0 ? cal / DAILY_GOALS.calories : 1;
          return {
            protein: String(Math.round(base.protein * r)),
            carbs: String(Math.round(base.carbs * r)),
            fats: String(Math.round(base.fats * r)),
            fibre: String(Math.round(base.fibre * r)),
          };
        }}
        footer={(v) => {
          const calories = parseInt(v.calories) || 0;
          const implied = caloriesFromMacros({
            protein: parseInt(v.protein) || 0,
            carbs: parseInt(v.carbs) || 0,
            fats: parseInt(v.fats) || 0,
          });
          const gap = implied - calories;
          const off = calories > 0 && Math.abs(gap) > calories * 0.05;
          return (
            <Text style={[styles.footerHint, off && { color: '#D97706' }]}>
              ≈ {implied} Cal from these macros (4/4/9 per g){off ? ` — ${gap > 0 ? '+' : ''}${gap} Cal vs budget` : ' — matches budget'}.
              {' '}Macros auto-fill from the budget; edit any of them to fine-tune. Meal portions scale to the new total.
            </Text>
          );
        }}
      />

      {/* ── Steps/Workout/Water/Sleep Modals ── */}
      <InputModal visible={activeModal === 'workout'} title="Workout Calorie Goal" fields={[{ key: 'workout', label: 'Calories to Burn', value: DAILY_GOALS.workout.toString(), unit: 'cal' }]} onSave={(v) => { const w = parseInt(v.workout); if (w > 0) updateGoals({ workout: w }); }} onClose={() => setActiveModal(null)} />

      {/* ── Meal Settings Modal ── */}
      <MealSettingsModal
        visible={activeModal === 'meals'}
        configs={mealConfigs}
        dailyCalories={DAILY_GOALS.calories}
        onSave={updateMealConfigs}
        onClose={() => setActiveModal(null)}
      />

      {/* ── Edit Profile Modal ── */}
      <BottomSheet visible={activeModal === 'editprofile'} onClose={() => setActiveModal(null)}>
            <Text style={styles.modalTitle}>Edit Profile</Text>

            <View style={{ alignItems: 'center', marginVertical: 20 }}>
              <TouchableOpacity onPress={handlePickImage} style={[styles.avatar, styles.avatarLarge]}>
                {profileImage ? (
                  <Image source={{ uri: profileImage }} style={styles.avatarImageLarge} />
                ) : (
                  <DefaultAvatar size={86} />
                )}
                <View style={[styles.avatarEditBadge, { width: 28, height: 28, borderRadius: 14 }]}>
                  <Ionicons name="camera" size={16} color={COLORS.white} />
                </View>
              </TouchableOpacity>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 12 }}>
                <Text style={{ fontSize: 13, color: COLORS.primary, fontWeight: '600' }} onPress={handlePickImage}>
                  {profileImage ? 'Change Photo' : 'Add Photo'}
                </Text>
                {profileImage && (
                  // Back to the default avatar; saved with "Save Profile" like any other change
                  <Text style={{ fontSize: 13, color: COLORS.subtext, fontWeight: '600' }} onPress={() => setProfileImage(null)}>
                    Use Default
                  </Text>
                )}
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Name</Text>
              <View style={styles.inputRow}>
                <TextInput
                  style={styles.modalInput}
                  value={editName}
                  onChangeText={setEditName}
                  placeholder="Enter your name"
                />
              </View>
            </View>

            <View style={[styles.modalBtns, { marginTop: 16 }]}>
              <TouchableOpacity style={styles.modalCancel} onPress={() => setActiveModal(null)}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSave} onPress={handleSaveProfile}>
                <Text style={styles.modalSaveText}>Save Profile</Text>
              </TouchableOpacity>
            </View>
      </BottomSheet>

    </SafeAreaView>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg, paddingTop: StatusBar.currentHeight ?? 0 },
  header: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 10,
    backgroundColor: COLORS.bg,
  },
  headerBorder: { height: 3 },
  headerLineLight: { height: 2, backgroundColor: 'rgba(149, 14, 219, 0.15)' },
  headerLineDark: { height: 1, backgroundColor: COLORS.primary },
  headerTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  headerSub: { fontSize: 13, fontWeight: '700', color: COLORS.primary, marginTop: 4 },
  container: { flex: 1, padding: 16 },

  profileCard: { flexDirection: 'row', alignItems: 'center', padding: 14, marginTop: 8, alignSelf: 'stretch', width: '100%' },
  avatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: 38, height: 38, borderRadius: 19 },
  avatarImageSm: { width: 28, height: 28, borderRadius: 14, overflow: 'hidden' },
  // Light-grey ring like the row icons; padding keeps a small gap between ring and photo
  avatarLarge: { width: 96, height: 96, borderRadius: 48, overflow: 'visible', padding: 3, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  // Image keeps its own clip: `overflow: visible` on an Image lets the picture escape the rounded corners on web
  avatarImageLarge: { width: 86, height: 86, borderRadius: 43, overflow: 'hidden' },
  avatarText: { fontSize: 32, fontWeight: '800', color: COLORS.white },
  avatarEditBadge: { position: 'absolute', bottom: -2, right: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: COLORS.text, borderWidth: 2, borderColor: COLORS.surface, alignItems: 'center', justifyContent: 'center' },
  profileName: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  profileSub: { fontSize: 12, color: COLORS.subtext, marginTop: 2, lineHeight: 18 },

  sectionTitle: { fontSize: 13, fontWeight: '700', color: COLORS.subtext, marginBottom: 8, marginTop: 4, textTransform: 'uppercase', letterSpacing: 0.5 },
  card: { backgroundColor: COLORS.surface, borderRadius: 16, marginBottom: 16, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 6, elevation: 2 },
  settingRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  themeRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  settingIcon: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: COLORS.surface,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 6, elevation: 0,
    borderWidth: 1, borderColor: COLORS.borderLight,
  },
  settingTitle: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  settingSub: { fontSize: 12, color: COLORS.subtext, marginTop: 2, lineHeight: 18 },
  divider: { height: 1, backgroundColor: COLORS.border, marginHorizontal: 16 },

  // Bottom sheet modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 36, shadowColor: '#000', shadowOpacity: 0, elevation: 0 },
  modalHandle: { width: 40, height: 4, backgroundColor: COLORS.border, borderRadius: 2, alignSelf: 'center', marginBottom: 20 },
  modalTitle: { fontSize: 20, fontWeight: '700', color: COLORS.text, marginBottom: 4 },
  modalSubtitle: { fontSize: 14, color: COLORS.subtext, marginBottom: 20 },
  inputGroup: { marginBottom: 16 },
  inputLabel: { fontSize: 13, fontWeight: '600', color: COLORS.subtext, marginBottom: 8 },
  inputRow: { flexDirection: 'row', alignItems: 'center' },
  modalInput: {
    flex: 1, height: 50, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12,
    paddingHorizontal: 16, fontSize: 18, fontWeight: '700', color: COLORS.text, backgroundColor: COLORS.surface2,
  },
  unitText: { fontSize: 14, fontWeight: '600', color: COLORS.subtext, marginLeft: 12 },
  modalBtns: { flexDirection: 'row', gap: 12, marginTop: 8 },
  modalCancel: { flex: 1, paddingVertical: 14, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center' },
  modalCancelText: { fontSize: 15, fontWeight: '600', color: COLORS.subtext },
  modalSave: { flex: 1, paddingVertical: 14, borderRadius: 14, backgroundColor: COLORS.primary, alignItems: 'center' },
  modalSaveText: { fontSize: 15, fontWeight: '700', color: COLORS.white },

  // Meal settings row
  mealRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: COLORS.surface3 },
  mealIconWrap: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: COLORS.surface,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 6, elevation: 3,
    borderWidth: 1, borderColor: COLORS.borderLight,
  },
  mealEmoji: { fontSize: 28 },
  mealName: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  mealTime: { fontSize: 12, color: COLORS.subtext, marginTop: 2 },
  timeChip: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginTop: 3, paddingVertical: 2 },
  timeChipText: { fontSize: 12, color: COLORS.subtext, fontWeight: '600' },

  // New-meal form
  addMealHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  addMealIcon: { width: 28, height: 28, borderRadius: 14, backgroundColor: COLORS.lightOrange, alignItems: 'center', justifyContent: 'center' },
  addMealTitle: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  fieldLabel: { fontSize: 12, fontWeight: '600', color: COLORS.subtext, marginBottom: 6 },
  fieldInput: {
    height: 46, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12,
    paddingHorizontal: 14, backgroundColor: COLORS.surface, fontSize: 14, color: COLORS.text,
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  fieldInner: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fieldValue: { fontSize: 14, color: COLORS.text, fontWeight: '600' },
  fieldValueInput: {
    flex: 1, fontSize: 14, color: COLORS.text, fontWeight: '600', paddingVertical: 0, height: '100%',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  fieldUnit: { fontSize: 12, color: COLORS.subtext, fontWeight: '600' },
  fieldHint: { fontSize: 11, color: COLORS.subtext, marginTop: 8 },
  budgetInputWrap: { flexDirection: 'row', alignItems: 'center' },
  budgetInput: {
    width: 62, height: 36, borderWidth: 1, borderColor: COLORS.border, borderRadius: 10,
    paddingHorizontal: 8, fontSize: 14, fontWeight: '700', color: COLORS.text,
    backgroundColor: COLORS.surface2, textAlign: 'right',
  },
  budgetUnit: { fontSize: 11, color: COLORS.subtext, marginLeft: 4, fontWeight: '600' },
  mealDeleteBtn: { width: 24, alignItems: 'flex-end', justifyContent: 'center' },
  mealRemoveCircle: { width: 22, height: 22, borderRadius: 11, backgroundColor: COLORS.surface3, alignItems: 'center', justifyContent: 'center' },
  addMealRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 14 },
  addMealText: { fontSize: 14, fontWeight: '600', color: COLORS.primary },
  addMealBox: { backgroundColor: COLORS.surface2, borderRadius: 16, padding: 14, marginTop: 10, borderWidth: 1, borderColor: COLORS.border },
  totalBar: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.greenBg,
    borderRadius: 12, padding: 12, marginTop: 12, marginBottom: 12,
  },
  totalBarWarn: { backgroundColor: COLORS.amberBg },
  totalText: { fontSize: 14, color: COLORS.text, fontWeight: '600' },
  totalHint: { fontSize: 11, color: COLORS.subtext, marginTop: 2 },
  balanceBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 8,
    borderRadius: 10, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border,
  },
  balanceBtnText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  footerHint: { fontSize: 12, color: COLORS.subtext, lineHeight: 18, marginBottom: 12, marginTop: -4 },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: COLORS.gray300, alignItems: 'center', justifyContent: 'center' },
  radioActive: { borderColor: COLORS.primary },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: COLORS.primary },

  // Food prefs tabs
  prefTabs: { flexDirection: 'row', gap: 8, marginBottom: 16, marginTop: 12 },
  prefTab: { flex: 1, paddingVertical: 10, borderRadius: 10, backgroundColor: COLORS.surface3, alignItems: 'center' },
  prefTabActive: { backgroundColor: COLORS.primary },
  prefTabText: { fontSize: 13, fontWeight: '600', color: COLORS.subtext },
  prefTabTextActive: { color: COLORS.white },

  // Chips
  chipSectionTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 8, marginBottom: 10 },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: COLORS.surface3, borderWidth: 1, borderColor: COLORS.border },
  chipActive: { backgroundColor: COLORS.lightPurple, borderColor: COLORS.primary },
  chipDanger: { backgroundColor: COLORS.redBg, borderColor: COLORS.redBorder },
  chipGreen: { backgroundColor: COLORS.greenBg, borderColor: COLORS.greenBorder },
  chipText: { fontSize: 13, fontWeight: '500', color: COLORS.text },
  chipTextActive: { color: COLORS.primary, fontWeight: '600' },
  chipTextDanger: { color: COLORS.danger, fontWeight: '600' },
  chipTextGreen: { color: COLORS.green, fontWeight: '600' },

  // Add input row
  addRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  addInput: {
    flex: 1, height: 44, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12,
    paddingHorizontal: 14, fontSize: 14, color: COLORS.text, backgroundColor: COLORS.surface2,
  },
  addBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: COLORS.green, alignItems: 'center', justifyContent: 'center' },
}));
