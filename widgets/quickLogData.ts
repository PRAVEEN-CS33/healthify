import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Today's calories for the home-screen widget, read straight from storage so it
 * works from the widget's background task as well as from inside the app.
 * Uses the same keys as AppContext (`day_<date>` and `daily_goals`).
 */
export interface QuickLogData {
  eaten: number;
  goal: number;
}

export const DEFAULT_WIDGET_GOAL = 1800;

export const readQuickLogData = async (): Promise<QuickLogData> => {
  let eaten = 0;
  let goal = DEFAULT_WIDGET_GOAL;
  try {
    const [dayRaw, goalsRaw] = await Promise.all([
      AsyncStorage.getItem(`day_${new Date().toDateString()}`),
      AsyncStorage.getItem('daily_goals'),
    ]);
    if (dayRaw) {
      const day = JSON.parse(dayRaw);
      Object.values(day?.meals || {}).forEach((meal: any) => {
        (meal?.items || []).forEach((item: any) => { eaten += Number(item?.calories) || 0; });
      });
    }
    if (goalsRaw) {
      const g = Number(JSON.parse(goalsRaw)?.calories);
      if (g > 0) goal = g;
    }
  } catch { /* storage unreadable: show zeros rather than nothing */ }
  return { eaten: Math.round(eaten), goal };
};
