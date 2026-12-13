/**
 * Which meal a quick log belongs to.
 * A meal named in what was said wins ("… for breakfast"); otherwise the enabled
 * meal whose scheduled time is closest to now.
 */
export interface PickableMeal { name: string; time?: string; enabled?: boolean }

/** "8:00 AM" → minutes since midnight; undefined when unparseable. */
export const parseMealTime = (t?: string): number | undefined => {
  if (!t) return undefined;
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*$/i.exec(t);
  if (!m) return undefined;
  let h = Number(m[1]) % 24;
  const min = Number(m[2] || 0);
  const ap = m[3]?.toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return h * 60 + min;
};

const SNACK_WORDS = ['snack', 'snacks'];

export const pickMeal = (meals: PickableMeal[], spoken: string, now: Date = new Date()): string | null => {
  const enabled = meals.filter(m => m.enabled !== false);
  if (enabled.length === 0) return null;
  const text = spoken.toLowerCase();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  // A meal already past is likelier than one still to come, so time ahead counts 1.5×.
  // Yesterday's dinner stays reachable after midnight (backward wrap), but no wrap forward.
  const distance = (m: PickableMeal) => {
    const t = parseMealTime(m.time);
    if (t === undefined) return Infinity;
    const back = t <= nowMin ? nowMin - t : nowMin + 1440 - t;
    const ahead = t >= nowMin ? (t - nowMin) * 1.5 : Infinity;
    return Math.min(back, ahead);
  };
  const nearest = (list: PickableMeal[]) => [...list].sort((a, b) => distance(a) - distance(b))[0];

  // Full meal name spoken, e.g. "lunch", "morning snack".
  const named = enabled.filter(m => text.includes(m.name.toLowerCase()));
  if (named.length) return nearest(named).name;
  // Just "snack": the nearest snack.
  if (SNACK_WORDS.some(w => new RegExp(`\\b${w}\\b`).test(text))) {
    const snacks = enabled.filter(m => /snack/i.test(m.name));
    if (snacks.length) return nearest(snacks).name;
  }
  return nearest(enabled).name;
};
