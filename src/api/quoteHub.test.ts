#!/usr/bin/env tsx
/**
 * F2 self-test — fair quote scheduling in quoteHub.
 *
 * Requirements (Claude review): oldest-attempt-first round-robin so a long list cannot starve the
 * tail; the active cell symbol is always attempted first; with the 8/min provider budget, 12 symbols
 * polled every 10s must all be fetched within 2 minutes; never more than 8 network fetches in any
 * sliding 60s window; dedupe/cached answers do not spend budget.
 *
 * Run: npx tsx src/api/quoteHub.test.ts
 */
import assert from 'node:assert/strict';
import { createQuoteHub, QUOTE_BUDGET_PER_MIN } from './quoteHub';
import type { MarketQuote } from './market';

let failures = 0;
async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    console.log('PASS ' + name);
  } catch (err) {
    failures += 1;
    console.error('FAIL ' + name + ' :: ' + (err as Error).message);
  }
}

function fakeQuote(sym: string): MarketQuote {
  return {
    symbol: sym,
    price: 1.2345,
    bid: 1.2345,
    ask: 1.2346,
    spread: 0.1,
    dataKind: 'provider',
    asOf: new Date(0).toISOString(),
    marketOpen: true,
    isDemo: false,
    changePct: 0.1,
  } as unknown as MarketQuote;
}

const SYMBOLS = Array.from({ length: 12 }, (_, i) => `SYM${i}`);
const ACTIVE = 'SYM0';

await check('12 symbols polled every 10s for 2 minutes: all fetched, active first, ≤8 per window', async () => {
  let clock = 0;
  const fetched: { sym: string; at: number }[] = [];
  const hub = createQuoteHub({
    now: () => clock,
    fetchQuote: async (sym) => {
      fetched.push({ sym, at: clock });
      return fakeQuote(sym);
    },
  });

  for (let tick = 0; tick <= 120; tick += 10) {
    clock = tick * 1000;
    await hub.fetchQuotesFair([...SYMBOLS], { priority: [ACTIVE] });
  }

  const firstAt = new Map<string, number>();
  for (const f of fetched) if (!firstAt.has(f.sym)) firstAt.set(f.sym, f.at);
  for (const sym of SYMBOLS) {
    assert.ok(firstAt.has(sym), `symbol ${sym} was never fetched within 2 minutes`);
    assert.ok(firstAt.get(sym)! <= 120_000, `symbol ${sym} took too long (${firstAt.get(sym)}ms)`);
  }
  assert.equal(new Set(fetched.map((f) => f.sym)).size, 12, 'all 12 symbols fetched');
  assert.equal(fetched[0].sym, ACTIVE, 'the active symbol must be attempted first');

  // active cell refreshed in each 60s window
  for (const [from, to] of [
    [0, 60_000],
    [60_000, 120_000],
  ] as const) {
    assert.ok(
      fetched.some((f) => f.sym === ACTIVE && f.at >= from && f.at < to),
      `active symbol was not refreshed in window ${from}-${to}`,
    );
  }

  // never more than 8 network fetches in any sliding 60s window
  const times = fetched.map((f) => f.at).sort((a, b) => a - b);
  // ticks 0..120 = three budget windows (0, 60s, 120s) -> at most 3 × 8 fetches
  assert.ok(times.length <= QUOTE_BUDGET_PER_MIN * 3, `unexpected number of fetches: ${times.length}`);
  for (const start of times) {
    const inWindow = times.filter((t) => t >= start && t < start + 60_000).length;
    assert.ok(inWindow <= QUOTE_BUDGET_PER_MIN, `${inWindow} fetches in a 60s window (max ${QUOTE_BUDGET_PER_MIN})`);
  }
});

await check('priority symbol is served first even when it is last in the list and never attempted', async () => {
  let clock = 0;
  const order: string[] = [];
  const hub = createQuoteHub({
    now: () => clock,
    fetchQuote: async (sym) => {
      order.push(sym);
      return fakeQuote(sym);
    },
  });
  const list = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];
  const got = await hub.fetchQuotesFair(list, { priority: ['L'] });
  assert.equal(order[0], 'L', 'priority symbol first');
  assert.equal(got.size, 8, 'budget 8 used in the first batch');
  assert.ok(got.has('L'));
  // next window: the 4 never-attempted symbols (A..D) come before a refetch of the others
  clock = 60_000;
  order.length = 0;
  await hub.fetchQuotesFair(list, { priority: ['L'] });
  // first batch took L + A..G, so the NEVER-attempted symbols left are H,I,J,K: they must be
  // served before any refetch of A..G (oldest-attempt-first, after the priority symbol).
  assert.equal(order[0], 'L', 'priority symbol first again in the new window');
  assert.deepEqual(order.slice(1, 5).sort(), ['H', 'I', 'J', 'K'], `never-attempted symbols first, got ${order.join(',')}`);
  // all 12 have now been fetched
  const all = new Set([...got.keys(), ...order]);
  for (const sym of list) assert.ok(all.has(sym), `symbol ${sym} still not fetched after 2 windows`);
});

await check('dedupe: cached / in-flight answers do not spend budget', async () => {
  let clock = 1_000;
  let calls = 0;
  const hub = createQuoteHub({
    now: () => clock,
    fetchQuote: async (sym) => {
      calls += 1;
      return fakeQuote(sym);
    },
  });
  const a = await hub.fetchQuoteShared('EURUSD');
  assert.ok(a);
  clock = 2_000;
  const b = await hub.fetchQuoteShared('eurusd');
  assert.equal(b?.symbol, 'EURUSD');
  clock = 3_000;
  const batch = await hub.fetchQuotesFair(['EURUSD', 'EURUSD']);
  assert.equal(batch.get('EURUSD')?.symbol, 'EURUSD');
  assert.equal(calls, 1, 'same symbol within 6s is served from cache — one network call only');
  assert.equal(hub.quoteBudgetRemaining(3_000), QUOTE_BUDGET_PER_MIN - 1, 'cache hits spend no budget');
  clock = 10_000; // past the 6s dedupe window → refetch
  await hub.fetchQuoteShared('EURUSD');
  assert.equal(calls, 2);
});

await check('in-flight request is shared (no duplicate network call for the same symbol)', async () => {
  let resolveFetch!: (q: MarketQuote) => void;
  let calls = 0;
  const hub = createQuoteHub({
    now: () => 5_000,
    fetchQuote: (sym) =>
      new Promise<MarketQuote>((resolve) => {
        calls += 1;
        resolveFetch = resolve;
        void sym;
      }),
  });
  const p1 = hub.fetchQuoteShared('XAUUSD');
  const p2 = hub.fetchQuotesFair(['XAUUSD', 'XAUUSD']);
  resolveFetch(fakeQuote('XAUUSD'));
  const [q1, q2] = await Promise.all([p1, p2]);
  assert.equal(q1?.symbol, 'XAUUSD');
  assert.equal(q2.get('XAUUSD')?.symbol, 'XAUUSD');
  assert.equal(calls, 1, 'only one network call for the shared in-flight symbol');
});

await check('budget exhaustion returns fewer quotes (caller keeps previous values) — no throw', async () => {
  let clock = 0;
  const hub = createQuoteHub({ now: () => clock, fetchQuote: async (sym) => fakeQuote(sym) });
  // burn the 8/min budget with 8 distinct symbols
  const first = await hub.fetchQuotesFair(['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7']);
  assert.equal(first.size, 8);
  assert.equal(hub.quoteBudgetRemaining(0), 0);
  const second = await hub.fetchQuotesFair(['S8', 'S9']);
  assert.equal(second.size, 0, 'no budget left inside the same minute');
  clock = 60_000;
  const third = await hub.fetchQuotesFair(['S8', 'S9']);
  assert.equal(third.size, 2, 'budget refills after the 60s window slides');
});

if (failures > 0) {
  console.error(`quoteHub.selftest: ${failures} FAILED`);
  process.exit(1);
}
console.log('quoteHub.selftest: ALL PASS');
