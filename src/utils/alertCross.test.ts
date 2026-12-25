#!/usr/bin/env tsx
/**
 * Self-test for `alertCrosses` (L1 review requirement): crossing must work across instrument scales
 * — EURUSD (4-5 decimals), XAUUSD (~2600) and USDJPY (~157) — where the old fixed 0.0003 threshold
 * never fired on gold/yen.
 *
 * Run: npx tsx src/utils/alertCross.test.ts
 */
import assert from 'node:assert/strict';
import { alertCrosses } from './alertCross';
import { AlertCrossGate } from './alertCrossGate';

let failures = 0;
function check(name: string, fn: () => void): void {
  try {
    fn();
    console.log('PASS ' + name);
  } catch (err) {
    failures += 1;
    console.error('FAIL ' + name + ' :: ' + (err as Error).message);
  }
}

check('EURUSD: 1.0850 -> 1.0852 crosses up 1.0851', () => {
  assert.equal(alertCrosses('crosses_up', 1.085, 1.0852, 1.0851), true);
  assert.equal(alertCrosses('crosses', 1.085, 1.0852, 1.0851), true);
  assert.equal(alertCrosses('crosses_down', 1.085, 1.0852, 1.0851), false);
});

check('EURUSD: staying above target is not a crossing', () => {
  assert.equal(alertCrosses('crosses_up', 1.0852, 1.0854, 1.0851), false);
  assert.equal(alertCrosses('crosses', 1.0852, 1.0854, 1.0851), false);
});

check('XAUUSD: 2650 -> 2652 crosses 2651 (old 0.0003 threshold would never fire)', () => {
  assert.equal(alertCrosses('crosses_up', 2650, 2652, 2651), true);
  assert.equal(alertCrosses('crosses', 2650.5, 2651.2, 2651), true);
  assert.equal(alertCrosses('crosses_down', 2652, 2650, 2651), true);
  assert.equal(alertCrosses('crosses_up', 2652, 2650, 2651), false);
});

check('USDJPY: 157.42 -> 157.45 crosses 157.44', () => {
  assert.equal(alertCrosses('crosses_up', 157.42, 157.45, 157.44), true);
  assert.equal(alertCrosses('crosses', 157.42, 157.45, 157.44), true);
  assert.equal(alertCrosses('crosses_down', 157.42, 157.45, 157.44), false);
  // previous quote already at the target -> not a crossing
  assert.equal(alertCrosses('crosses_up', 157.44, 157.46, 157.44), false);
});

check('reaching the target exactly counts as crossing', () => {
  assert.equal(alertCrosses('crosses_up', 1.0849, 1.085, 1.085), true);
  assert.equal(alertCrosses('crosses_down', 1.0851, 1.085, 1.085), true);
  assert.equal(alertCrosses('crosses', 1.0849, 1.085, 1.085), true);
});

check('crosses_down: 1.0852 -> 1.0849 crosses 1.0850 down', () => {
  assert.equal(alertCrosses('crosses_down', 1.0852, 1.0849, 1.085), true);
  assert.equal(alertCrosses('crosses', 1.0852, 1.0849, 1.085), true);
  assert.equal(alertCrosses('crosses_up', 1.0852, 1.0849, 1.085), false);
});

check('above/below need only the current price', () => {
  assert.equal(alertCrosses('above', null, 1.086, 1.085), true);
  assert.equal(alertCrosses('below', null, 1.084, 1.085), true);
  assert.equal(alertCrosses('below', undefined, 1.086, 1.085), false);
  assert.equal(alertCrosses('greater_than', 1.08, 1.09, 1.085), true);
  assert.equal(alertCrosses('less_than', 1.09, 1.08, 1.085), true);
});

check('no crossing without a previous real price', () => {
  assert.equal(alertCrosses('crosses', null, 1.0852, 1.0851), false);
  assert.equal(alertCrosses('crosses_up', undefined, 1.0852, 1.0851), false);
  assert.equal(alertCrosses('crosses_down', null, 1.0852, 1.0851), false);
});

check('invalid numbers and unknown conditions never fire', () => {
  assert.equal(alertCrosses('above', 1.0, NaN, 1.0), false);
  assert.equal(alertCrosses('crosses', 1.0, 1.1, NaN), false);
  assert.equal(alertCrosses('whatever', 1.0, 1.1, 1.05), false);
});

// ── F1: AlertCrossGate — crossing only on a quote that arrived AFTER the alert was created ─────

check('F1: a new alert does NOT fire on a crossing that happened before it was created', () => {
  const gate = new AlertCrossGate();
  const alert = { id: 'late', symbol: 'EURUSD', condition: 'crosses', targetPrice: 1.0851, active: true, triggered: false };
  // Last two quotes before the alert existed: 1.0850 -> 1.0852 (crossed 1.0851 up).
  const prices: Record<string, number> = { EURUSD: 1.0852 };
  const seq: Record<string, number> = { EURUSD: 2 };
  assert.deepEqual(gate.evaluate([alert], prices, seq), []);
  // Next quote is the same price (or higher): still the OLD crossing, must not fire.
  seq.EURUSD = 3;
  prices.EURUSD = 1.0852;
  assert.deepEqual(gate.evaluate([alert], prices, seq), []);
  seq.EURUSD = 4;
  prices.EURUSD = 1.0854;
  assert.deepEqual(gate.evaluate([alert], prices, seq), []);
  // A real down-cross after creation fires (1.0854 -> 1.0848).
  seq.EURUSD = 5;
  prices.EURUSD = 1.0848;
  assert.deepEqual(gate.evaluate([alert], prices, seq), ['late']);
});

check('F1: alert created before the move fires on the first quote that crosses after it', () => {
  const gate = new AlertCrossGate();
  const alert = { id: 'fresh', symbol: 'EURUSD', condition: 'crosses_up', targetPrice: 1.0851, active: true, triggered: false };
  const prices: Record<string, number> = { EURUSD: 1.0849 };
  const seq: Record<string, number> = { EURUSD: 1 };
  assert.deepEqual(gate.evaluate([alert], prices, seq), []); // armed at 1.0849
  seq.EURUSD = 2;
  prices.EURUSD = 1.0852;
  assert.deepEqual(gate.evaluate([alert], prices, seq), ['fresh']);
});

check('F1: a re-activated alert ignores the earlier crossing and fires only on a new cross', () => {
  const gate = new AlertCrossGate();
  const base = { id: 're', symbol: 'XAUUSD', condition: 'crosses', targetPrice: 2651, active: true, triggered: false };
  const prices: Record<string, number> = { XAUUSD: 2650 };
  const seq: Record<string, number> = { XAUUSD: 1 };
  assert.deepEqual(gate.evaluate([base], prices, seq), []);
  seq.XAUUSD = 2;
  prices.XAUUSD = 2652;
  assert.deepEqual(gate.evaluate([base], prices, seq), ['re']); // crossed up
  // Triggered -> unarmed.
  assert.deepEqual(gate.evaluate([{ ...base, triggered: true }], prices, seq), []);
  // Re-activated at 2652 (already above the target): the old 2650 -> 2652 crossing must not re-fire.
  seq.XAUUSD = 3;
  assert.deepEqual(gate.evaluate([{ ...base, triggered: false }], prices, seq), []);
  seq.XAUUSD = 4;
  prices.XAUUSD = 2652;
  assert.deepEqual(gate.evaluate([{ ...base, triggered: false }], prices, seq), []);
  // A fresh cross after re-activation (2652 -> 2650.5) fires.
  seq.XAUUSD = 5;
  prices.XAUUSD = 2650.5;
  assert.deepEqual(gate.evaluate([{ ...base, triggered: false }], prices, seq), ['re']);
});

check('F1: deactivating then re-activating re-arms from the current quote', () => {
  const gate = new AlertCrossGate();
  const alert = { id: 'tog', symbol: 'USDJPY', condition: 'crosses_down', targetPrice: 157.44, active: true, triggered: false };
  const prices: Record<string, number> = { USDJPY: 157.45 };
  const seq: Record<string, number> = { USDJPY: 1 };
  assert.deepEqual(gate.evaluate([alert], prices, seq), []);
  seq.USDJPY = 2;
  prices.USDJPY = 157.42; // down-cross while active
  assert.deepEqual(gate.evaluate([alert], prices, seq), ['tog']);
  // Off, then on again at the same quote sequence: must NOT fire on the old pair.
  assert.deepEqual(gate.evaluate([{ ...alert, active: false }], prices, seq), []);
  assert.deepEqual(gate.evaluate([{ ...alert, active: true }], prices, seq), []);
  seq.USDJPY = 3;
  prices.USDJPY = 157.42;
  assert.deepEqual(gate.evaluate([{ ...alert, active: true }], prices, seq), []);
  // New up-cross after re-activation fires for crosses_down? no — only the matching direction.
  seq.USDJPY = 4;
  prices.USDJPY = 157.46;
  assert.deepEqual(gate.evaluate([{ ...alert, active: true }], prices, seq), []);
  seq.USDJPY = 5;
  prices.USDJPY = 157.43;
  assert.deepEqual(gate.evaluate([{ ...alert, active: true }], prices, seq), ['tog']);
});

check('F1: above/below still fire immediately from the current real price', () => {
  const gate = new AlertCrossGate();
  const prices: Record<string, number> = { EURUSD: 1.086 };
  const seq: Record<string, number> = { EURUSD: 1 };
  const above = { id: 'ab', symbol: 'EURUSD', condition: 'above', targetPrice: 1.085, active: true, triggered: false };
  const below = { id: 'be', symbol: 'EURUSD', condition: 'below', targetPrice: 1.085, active: true, triggered: false };
  assert.deepEqual(gate.evaluate([above, below], prices, seq), ['ab']);
});

if (failures > 0) {
  console.error(`alertCross.selftest: ${failures} FAILED`);
  process.exit(1);
}
console.log('alertCross.selftest: ALL PASS');
