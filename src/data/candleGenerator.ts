import { Candle, Timeframe } from '../types/market';

/** Timeframe duration in seconds */
export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1D': 86400,
};

/**
 * Checks if a UTC timestamp falls within forex weekend closure
 * (Friday 21:00 UTC / 5 PM NY until Sunday 21:00 UTC / 5 PM NY).
 */
export function isWeekendTimestamp(unixSeconds: number): boolean {
  const d = new Date(unixSeconds * 1000);
  const day = d.getUTCDay(); // 0 = Sun, 6 = Sat
  const hour = d.getUTCHours();
  if (day === 6) return true; // Saturday all day
  if (day === 5 && hour >= 21) return true; // Friday after close
  if (day === 0 && hour < 21) return true; // Sunday before open
  return false;
}

/** Update the newest candle with a new tick */
export function updateLastCandleWithTick(candles: Candle[], tickPrice: number, timeframe: Timeframe): Candle[] {
  if (candles.length === 0) return candles;
  const updated = [...candles];
  const lastIndex = updated.length - 1;
  const lastCandle = { ...updated[lastIndex] };
  const interval = TIMEFRAME_SECONDS[timeframe];
  const now = Math.floor(Date.now() / 1000);

  // Check if we should form a new candle or update current
  if (now - lastCandle.time >= interval) {
    const newCandle: Candle = {
      time: Math.floor(now / interval) * interval,
      open: lastCandle.close,
      high: Math.max(lastCandle.close, tickPrice),
      low: Math.min(lastCandle.close, tickPrice),
      close: tickPrice,
      volume: 1,
    };
    return [...updated.slice(1), newCandle];
  } else {
    lastCandle.close = tickPrice;
    lastCandle.high = Math.max(lastCandle.high, tickPrice);
    lastCandle.low = Math.min(lastCandle.low, tickPrice);
    lastCandle.volume += 1;
    updated[lastIndex] = lastCandle;
    return updated;
  }
}
