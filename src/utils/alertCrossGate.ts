import { alertCrosses } from './alertCross';

/**
 * F1 (Claude review): decides when a price alert fires, for real server quotes only.
 *
 * - `above` / `below` (and the legacy greater_than/less_than names) fire as soon as the current
 *   real price satisfies them.
 * - Crossing conditions (`crosses`, `crosses_up`, `crosses_down`) are evaluated ONLY on a quote
 *   that arrived after the alert was created or re-activated. An alert created when the last two
 *   quotes already straddled the target must never fire on that old crossing.
 *
 * Pure (no React, no timers): `evaluate(alerts, prices, seq)` returns the ids that should fire now.
 * `prices[symbol]` = last real price; `seq[symbol]` = quote sequence number (increments on every new
 * real quote). State is kept per alert id, including across re-activations.
 */
export type GateAlert = {
  id: string;
  symbol: string;
  condition: string;
  targetPrice: number;
  active: boolean;
  triggered?: boolean;
};

type GateState = {
  armed: boolean;
  /** quote sequence of the symbol when the alert was created / re-activated */
  armedSeq: number;
  /** price the next new quote is compared against (arm-time price, then the previous new quote) */
  prev: number | null;
  /** last quote sequence already used for a crossing evaluation */
  lastSeq: number;
};

const LEVEL_CONDITIONS = new Set(['above', 'below', 'greater_than', 'less_than']);

export class AlertCrossGate {
  private states = new Map<string, GateState>();

  reset(): void {
    this.states.clear();
  }

  evaluate(alerts: GateAlert[], prices: Record<string, number>, seq: Record<string, number>): string[] {
    const liveIds = new Set(alerts.map((a) => a.id));
    for (const id of Array.from(this.states.keys())) {
      if (!liveIds.has(id)) this.states.delete(id);
    }

    const hits: string[] = [];
    for (const alert of alerts) {
      const cur = prices[alert.symbol];
      const curSeq = seq[alert.symbol] ?? 0;
      const live = alert.active && !alert.triggered;
      let st = this.states.get(alert.id);
      if (!live) {
        // Triggered, deactivated or removed: the next activation re-arms from scratch.
        if (st) st.armed = false;
        continue;
      }

      if (!st || !st.armed) {
        // New alert, or one re-activated after being off/triggered: arm from THIS moment.
        // `prev` is the real price known at creation, so the first quote arriving afterwards can
        // count as a crossing from the creation-time price — but quotes already seen cannot.
        st = {
          armed: true,
          armedSeq: curSeq,
          prev: typeof cur === 'number' ? cur : null,
          lastSeq: curSeq,
        };
        this.states.set(alert.id, st);
        if (LEVEL_CONDITIONS.has(alert.condition) && typeof cur === 'number' && alertCrosses(alert.condition, null, cur, alert.targetPrice)) {
          hits.push(alert.id);
        }
        continue;
      }

      if (typeof cur !== 'number') continue;
      if (LEVEL_CONDITIONS.has(alert.condition)) {
        if (alertCrosses(alert.condition, null, cur, alert.targetPrice)) hits.push(alert.id);
        continue;
      }

      // Crossing: only a quote that arrived after arming, and at most once per quote sequence.
      if (curSeq <= st.armedSeq || curSeq <= st.lastSeq) continue;
      st.lastSeq = curSeq;
      if (st.prev !== null && alertCrosses(alert.condition, st.prev, cur, alert.targetPrice)) {
        hits.push(alert.id);
      }
      st.prev = cur;
    }
    return hits;
  }
}
