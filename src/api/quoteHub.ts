import { getQuote, type MarketQuote } from './market';

/**
 * Shared, deduped, budgeted quote fetcher for App + TerminalScreen.
 *
 * - **Dedupe:** the same symbol requested twice within `DEDUPE_MS` — or while its request is still in
 *   flight — returns the same result, so App.tsx and TerminalScreen.tsx never fetch a symbol twice.
 * - **Provider budget:** the shared provider key allows ~8 quote requests per minute, so a sliding
 *   60s window caps the network fetches at `QUOTE_BUDGET_PER_MIN`.
 * - **Fairness (Claude review F2):** `fetchQuotesFair` orders pending symbols **oldest-attempt-first**
 *   and always puts the `priority` symbols (the active cell) first, so a long list (12+ symbols,
 *   alert-only symbols, several cells) cannot starve symbols at the end: with 8 fetches/min all
 *   12 symbols are served within 2 minutes and the active cell is refreshed in every window.
 *   Cached / in-flight quotes do not spend budget.
 */
export const QUOTE_BUDGET_PER_MIN = 8;
const WINDOW_MS = 60_000;
const DEDUPE_MS = 6_000;

export type QuoteFetcher = (symbol: string) => Promise<MarketQuote>;
type HubDeps = { fetchQuote?: QuoteFetcher; now?: () => number };
export type FairFetchOptions = { priority?: readonly string[] };

export function createQuoteHub(deps: HubDeps = {}) {
  const fetchQuote: QuoteFetcher = deps.fetchQuote ?? getQuote;
  const now = deps.now ?? (() => Date.now());
  const cache = new Map<string, { at: number; quote: MarketQuote }>();
  const inflight = new Map<string, Promise<MarketQuote>>();
  const stamps: number[] = [];
  // last network attempt per symbol (never attempted -> absent -> -Infinity in the ordering)
  const lastAttempt = new Map<string, number>();

  function prune(t: number): void {
    while (stamps.length > 0 && t - stamps[0] >= WINDOW_MS) stamps.shift();
  }

  function remaining(t = now()): number {
    prune(t);
    return Math.max(0, QUOTE_BUDGET_PER_MIN - stamps.length);
  }

  function withinBudget(t: number): boolean {
    prune(t);
    if (stamps.length >= QUOTE_BUDGET_PER_MIN) return false;
    stamps.push(t);
    return true;
  }

  function startFetch(sym: string, t: number): Promise<MarketQuote> {
    lastAttempt.set(sym, t);
    const p = fetchQuote(sym)
      .then((quote) => {
        cache.set(sym, { at: now(), quote });
        return quote;
      })
      .finally(() => {
        inflight.delete(sym);
      });
    inflight.set(sym, p);
    return p;
  }

  /** Single-symbol path (App.tsx / other callers): same dedupe + shared budget. */
  async function fetchQuoteShared(symbol: string): Promise<MarketQuote | null> {
    const sym = symbol.trim().toUpperCase();
    if (!sym) return null;
    const t = now();
    const hit = cache.get(sym);
    if (hit && t - hit.at < DEDUPE_MS) return hit.quote;
    const pending = inflight.get(sym);
    if (pending) return pending;
    if (!withinBudget(t)) return null;
    return startFetch(sym, t);
  }

  /**
   * Fair batch for TerminalScreen (and App when it has several symbols):
   * 1) cached / in-flight symbols are answered first (no budget spent),
   * 2) pending symbols are sorted: `priority` first, then oldest attempt first (never-attempted
   *    come before everyone), and fetched until the per-minute budget is exhausted.
   * Returns the quotes obtained in this call (may be fewer than requested).
   */
  async function fetchQuotesFair(symbols: readonly string[], opts: FairFetchOptions = {}): Promise<Map<string, MarketQuote>> {
    const out = new Map<string, MarketQuote>();
    const wanted = Array.from(new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)));
    const t0 = now();
    const pending: string[] = [];
    for (const sym of wanted) {
      const hit = cache.get(sym);
      if (hit && t0 - hit.at < DEDUPE_MS) {
        out.set(sym, hit.quote);
        continue;
      }
      const shared = inflight.get(sym);
      if (shared) {
        try {
          out.set(sym, await shared);
        } catch {
          /* ignore — caller keeps its previous value */
        }
        continue;
      }
      pending.push(sym);
    }
    const prio = new Set((opts.priority ?? []).map((s) => s.trim().toUpperCase()));
    pending.sort((a, b) => {
      const pa = prio.has(a) ? 0 : 1;
      const pb = prio.has(b) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return (lastAttempt.get(a) ?? -Infinity) - (lastAttempt.get(b) ?? -Infinity);
    });
    for (const sym of pending) {
      const t = now();
      if (!withinBudget(t)) break;
      try {
        out.set(sym, await startFetch(sym, t));
      } catch {
        // ignore single-symbol failure; its turn comes again on a later tick
      }
    }
    return out;
  }

  function reset(): void {
    cache.clear();
    inflight.clear();
    stamps.length = 0;
    lastAttempt.clear();
  }

  return { fetchQuoteShared, fetchQuotesFair, quoteBudgetRemaining: remaining, reset };
}

const defaultHub = createQuoteHub();

export const fetchQuoteShared = defaultHub.fetchQuoteShared;
export const fetchQuotesFair = defaultHub.fetchQuotesFair;
export const quoteBudgetRemaining: (now?: number) => number = defaultHub.quoteBudgetRemaining;
export function resetQuoteHubForTests(): void {
  defaultHub.reset();
}
