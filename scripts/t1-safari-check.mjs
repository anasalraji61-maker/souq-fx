#!/usr/bin/env node
/**
 * T1 — Safari/iPhone trial check (Playwright, 440px mobile viewport, 2x).
 *
 * Run against the server started by `scripts/preview-server.ps1 -Web` (the server serves the
 * exported mobile web at the tunnel/local origin; the page and /api share the same origin):
 *
 *   node scripts/t1-safari-check.mjs http://127.0.0.1:8110
 *   node scripts/t1-safari-check.mjs https://xxxx.app.lhr.life      # the tunnel link
 *
 * What it proves:
 *  1. the page opens at 440px and the onboarding tour can be skipped;
 *  2. a REAL chart renders — /api/charts gives 200 with candles, price-like numbers are visible
 *     and the empty-state «غير متاح» is NOT shown;
 *  3. an account can be REGISTERED from the browser (حساب → تسجيل): welcome + username appear;
 *  4. logout then LOGIN with the same credentials works and shows the username again.
 */
import { chromium } from 'playwright';

const base = (process.argv[2] || process.env.T1_URL || 'http://127.0.0.1:8110').replace(/\/+$/, '');
const suffix = Date.now().toString(36).slice(-6);
const user = `t1_${suffix}`;
const pass = 'T1pass1234';
const email = `${user}@example.com`;
const shot = process.env.T1_SHOT || '';

function check(cond, msg) {
  if (!cond) {
    console.error('FAIL — ' + msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  console.log('ok — ' + msg);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 440, height: 900 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'ar-IQ',
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
});
const page = await context.newPage();

let chartCalls = 0;
let chartCallsWithCandles = 0;
const auth = [];
page.on('response', async (r) => {
  const u = r.url();
  try {
    if (u.includes('/api/charts/') && r.status() === 200) {
      chartCalls += 1;
      const j = await r.json();
      if (Array.isArray(j.candles) && j.candles.length > 0) chartCallsWithCandles += 1;
    }
    if ((u.endsWith('/api/auth/register') || u.endsWith('/api/auth/login')) && r.request().method() === 'POST') {
      auth.push({ path: u.replace(base, ''), status: r.status() });
    }
  } catch {
    /* non-JSON */
  }
});

try {
  await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForTimeout(3500);

  // Skip the first-run tour if it is open.
  const skip = page.getByText('تخطي', { exact: true }).first();
  if (await skip.isVisible().catch(() => false)) {
    await skip.click();
    await page.waitForTimeout(700);
  }
  check((await page.title()).includes('MATRIX'), `page opened at 440px — title: ${await page.title()}`);

  // Real chart: wait up to 45s for data + price-like numbers in the page text, and no empty state.
  let body = '';
  let chartOk = false;
  for (let i = 0; i < 45; i++) {
    body = await page.evaluate(() => document.body.innerText);
    const prices = body.match(/\b\d{1,3}[.,]\d{2,5}\b/g) || [];
    chartOk = chartCallsWithCandles > 0 && prices.length > 0 && !body.includes('غير متاح');
    if (chartOk) break;
    await sleep(1000);
  }
  check(chartCalls > 0, `chart API called (${chartCalls} /api/charts calls, ${chartCallsWithCandles} with candles)`);
  check(chartCallsWithCandles > 0, `chart API returned real candles (${chartCallsWithCandles} responses)`);
  check(chartOk, 'chart shows real prices and no «غير متاح» empty state');

  // Account tab → register tab.
  await page.getByText('حساب', { exact: true }).last().click({ timeout: 15_000 });
  await page.waitForTimeout(1200);
  await page.getByText('تسجيل', { exact: true }).first().click({ timeout: 15_000 });
  await page.waitForTimeout(500);
  await page.getByLabel('الاسم').fill(user);
  await page.getByLabel('الإيميل').fill(email);
  await page.getByLabel('كلمة المرور').fill(pass);
  await page.getByText('إنشاء حساب', { exact: true }).last().click({ timeout: 15_000 });

  let registered = false;
  for (let i = 0; i < 25; i++) {
    body = await page.evaluate(() => document.body.innerText);
    if (body.includes('تسجيل خروج') && body.includes(user)) {
      registered = true;
      break;
    }
    await sleep(700);
  }
  check(registered, `registered from the browser — welcome @${user} visible (auth: ${JSON.stringify(auth)})`);
  check(auth.some((a) => a.path === '/api/auth/register' && a.status === 200), 'POST /api/auth/register → 200 from the page origin');

  // Logout → login with the same account.
  await page.getByText('تسجيل خروج', { exact: true }).first().click({ timeout: 15_000 });
  await page.waitForTimeout(1200);
  // The form may still be in register mode; pick the login tab (first «دخول» = the tab).
  await page.getByText('دخول', { exact: true }).first().click({ timeout: 15_000 });
  await page.waitForTimeout(500);
  await page.getByLabel('الاسم').fill(user);
  await page.getByLabel('كلمة المرور').fill(pass);
  await page.getByText('دخول', { exact: true }).last().click({ timeout: 15_000 });

  let loggedIn = false;
  for (let i = 0; i < 25; i++) {
    body = await page.evaluate(() => document.body.innerText);
    if (body.includes('تسجيل خروج') && body.includes(user)) {
      loggedIn = true;
      break;
    }
    await sleep(700);
  }
  check(loggedIn, `logged in again from the browser — @${user} visible`);
  check(auth.some((a) => a.path === '/api/auth/login' && a.status === 200), 'POST /api/auth/login → 200 from the page origin');

  if (shot) await page.screenshot({ path: shot });
  console.log(`\nT1 SAFARI CHECK OK — ${base} @440px · real chart · register + login as ${user}`);
} catch (err) {
  console.error(String(err && err.message ? err.message : err).slice(0, 500));
  process.exitCode = 1;
} finally {
  await browser.close();
}
