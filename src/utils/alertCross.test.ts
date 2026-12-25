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

if (failures > 0) {
  console.error(`alertCross.selftest: ${failures} FAILED`);
  process.exit(1);
}
console.log('alertCross.selftest: ALL PASS');
