import { test, expect } from '@playwright/test';

/**
 * S5 — the built web against a KEYLESS backend (no Twelve Data / OpenRouter / ElevenLabs keys).
 *
 * Expected (L1: no fabricated prices or candles):
 *  - the SPA opens (title + shell visible) and finishes loading;
 *  - the active chart cell shows its empty state «غير متاح» (not a silent blank canvas, not a candle chart);
 *  - every chart response carries zero candles and every quote response carries a null price;
 *  - the watchlist shows placeholders (—), and the page text contains no price-like number.
 */
test.describe('built web · keyless backend (S5)', () => {
  test('page opens, shows «غير متاح», and renders no price or candle', async ({ page }) => {
    // A fresh visitor: skip the onboarding tour and force Arabic (the default anyway).
    await page.addInitScript(() => {
      try {
        localStorage.setItem('matrix_onboarding_seen', 'true');
        localStorage.setItem('matrix_lang', 'ar');
      } catch {
        /* storage blocked — the test still works with the default language */
      }
    });

    const chartBodies: Array<{ candles?: unknown[]; data_source?: { kind?: string } }> = [];
    const quoteBodies: Array<Record<string, unknown>> = [];
    page.on('response', async (res) => {
      const url = res.url();
      if (res.status() !== 200) return;
      try {
        if (url.includes('/api/charts/')) chartBodies.push(await res.json());
        else if (url.includes('/api/market/quote/')) quoteBodies.push(await res.json());
      } catch {
        /* not JSON — ignored */
      }
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // 1) the built SPA shell opens and the active chart cell is mounted (symbol · timeframe label)
    await expect(page).toHaveTitle(/MATRIX/);
    await expect(page.getByText('EURUSD · 15m').first()).toBeVisible({ timeout: 30_000 });

    // 2) the chart cell shows the explicit unavailable state instead of candles
    await expect(page.getByText('غير متاح', { exact: true }).first()).toBeVisible({ timeout: 30_000 });

    // 3) the chart canvas exists (the chart area is mounted) — the empty-state overlay covers it
    expect(await page.locator('canvas').count()).toBeGreaterThanOrEqual(1);

    // 4) the market APIs really returned no data (wait until both kinds of calls have settled)
    await expect.poll(() => chartBodies.length, { timeout: 30_000 }).toBeGreaterThan(0);
    await expect.poll(() => quoteBodies.length, { timeout: 30_000 }).toBeGreaterThan(0);

    for (const body of chartBodies) {
      expect(Array.isArray(body.candles), 'chart response has a candles array').toBe(true);
      expect(body.candles!.length, 'no candle was returned for the keyless backend').toBe(0);
      expect(body.data_source?.kind, 'chart data_source says unavailable').toBe('unavailable');
    }
    for (const body of quoteBodies) {
      expect(body.price, 'quote price is null (no fabricated price)').toBeNull();
      expect(body.source, 'quote source says unavailable').toBe('unavailable');
    }

    // 5) no price-like number appears anywhere in the visible page text
    //    (forex 1.0678 / gold 2,634.50 / oil 68.123 …) — watchlist cells must be placeholders (—).
    const text = await page.evaluate(() => document.body.innerText);
    const priceLike = text.match(/\b\d{1,3}[.,]\d{2,5}\b/g) ?? [];
    expect(priceLike, 'no price-like number in the page text: ' + priceLike.join(', ')).toEqual([]);
    expect(text).toContain('—'); // watchlist price placeholder
  });
});
