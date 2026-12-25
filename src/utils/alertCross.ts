/**
 * Alert-crossing logic for real server quotes (L1 review fix).
 *
 * A fixed threshold such as `|price - target| <= 0.0003` is meaningless across instruments: 0.0003 is
 * ~3 pips on EURUSD, ~0.03 yen on USDJPY and ~$0.30 on XAUUSD — so the default `crosses` alert could
 * never fire on gold or yen. Instead we compare the PREVIOUS real quote and the CURRENT real quote
 * against the target: a crossing needs the previous price on one side and the current price at (or
 * beyond) the target on the other side. Price-scale agnostic.
 */
export type AlertConditionLike =
  | 'above'
  | 'below'
  | 'greater_than'
  | 'less_than'
  | 'crosses'
  | 'crosses_up'
  | 'crosses_down'
  | string;

/**
 * True when an alert with `condition` and `target` should fire given the previous and current real
 * prices. `above`/`below` only need the current price; the crossing conditions need a previous real
 * price (first quote after start never counts as a crossing).
 */
export function alertCrosses(
  condition: AlertConditionLike,
  prev: number | null | undefined,
  curr: number,
  target: number,
): boolean {
  if (!Number.isFinite(curr) || !Number.isFinite(target)) return false;
  const hasPrev = typeof prev === 'number' && Number.isFinite(prev);
  switch (condition) {
    case 'greater_than':
    case 'above':
      return curr >= target;
    case 'less_than':
    case 'below':
      return curr <= target;
    case 'crosses':
      if (!hasPrev) return false;
      return (prev < target && curr >= target) || (prev > target && curr <= target);
    case 'crosses_up':
      return hasPrev && prev < target && curr >= target;
    case 'crosses_down':
      return hasPrev && prev > target && curr <= target;
    default:
      return false;
  }
}
