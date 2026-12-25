import { getQuote, type MarketQuote } from './market';

/**
 * Shared, deduped, budgeted quote fetcher for App + TerminalScreen (L1 review fix).
 *
 * - **Dedupe:** the same symbol requested twice within `DEDUPE_MS` — or while its request is still in
 *   flight — returns the same result. App.tsx and TerminalScreen.tsx both poll quotes; without this
 *   each symbol could be fetched twice per tick.
 * - **Provider budget:** the shared provider key allows ~8 quote requests per minute (it is shared
 *   with the robot), so we keep a sliding 60s window and never issue more than
 *   `QUOTE_BUDGET_PER_MIN` network fetches. Callers receive `null` when the budget is exhausted; the
 *   current price simply stays as-is until a later tick. Cached/real quotes only — demo quotes are
 *   filtered by the callers, as before.
 */
export const QUOTE_BUDGET_PER_MIN = 8;
const WINDOW_MS = 60_000;
const DEDUPE_MS = 6_000;

type CacheEntry = { at: number; quote: MarketQuote };
const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<MarketQuote>>();
const stamps: number[] = [];

function prune(now: number): void {
  while (stamps.length > 0 && now - stamps[0] >= WINDOW_MS) stamps.shift();
}

function withinBudget(now: number): boolean {
  prune(now);
  if (stamps.length >= QUOTE_BUDGET_PER_MIN) return false;
  stamps.push(now);
  return true;
}

/** Remaining network quote fetches in the current 60s window (diagnostics / tests). */
export function quoteBudgetRemaining(now = Date.now()): number {
  prune(now);
  return Math.max(0, QUOTE_BUDGET_PER_MIN - stamps.length);
}

/**
 * Fetch one quote through the shared hub. Returns the same promise/result for simultaneous calls of
 * the same symbol, serves a just-fetched quote from cache, and returns `null` once the per-minute
 * budget is spent (caller keeps its previous value until the next tick).
 */
export async function fetchQuoteShared(symbol: string): Promise<MarketQuote | null> {
  const sym = symbol.trim().toUpperCase();
  if (!sym) return null;
  const now = Date.now();
  const hit = cache.get(sym);
  if (hit && now - hit.at < DEDUPE_MS) return hit.quote;
  const pending = inflight.get(sym);
  if (pending) return pending;
  if (!withinBudget(now)) return null;
  const p = getQuote(sym)
    .then((quote) => {
      cache.set(sym, { at: Date.now(), quote });
      return quote;
    })
    .finally(() => {
      inflight.delete(sym);
    });
  inflight.set(sym, p);
  return p;
}

/** Test helper: clear cache, in-flight map and budget stamps. */
export function resetQuoteHubForTests(): void {
  cache.clear();
  inflight.clear();
  stamps.length = 0;
}
