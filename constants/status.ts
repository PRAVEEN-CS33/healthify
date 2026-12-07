/**
 * One traffic-light scale for every consumption bar in the app (Home + Insights).
 * Softened tones so a red bar reads as "attention", not an error.
 */
export const STATUS = {
  low: '#E57373',     // soft red
  medium: '#E8B86D',  // muted amber
  good: '#4CAF7D',    // calm green
};

/**
 * Percentage of goal → status color.
 *   < 50%  low      (red)
 *   50–80% medium   (amber)
 *   ≥ 80%  good     (green)
 * `limit` nutrients (calories, carbs, fats, sodium) flip once you overshoot:
 *   > 110% medium, > 130% low.
 */
export const statusColor = (pct: number, limit = false) => {
  if (limit && pct > 130) return STATUS.low;
  if (limit && pct > 110) return STATUS.medium;
  if (pct >= 80) return STATUS.good;
  if (pct >= 50) return STATUS.medium;
  return STATUS.low;
};

/** Convenience for current/goal pairs. */
export const statusFor = (current: number, goal: number, limit = false) =>
  statusColor(goal > 0 ? (current / goal) * 100 : 0, limit);
