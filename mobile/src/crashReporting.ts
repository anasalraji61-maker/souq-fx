import type { Breadcrumb, ErrorEvent } from '@sentry/react-native';

type SentryModule = typeof import('@sentry/react-native');

let sentryModule: SentryModule | null = null;
let sentryLoaded = false;

/**
 * SDK 58 / Expo Go: `@sentry/react-native` is a native module that does NOT exist inside Expo Go.
 * A static `import * as Sentry` at the top of this file (imported from index.ts before the app
 * mounts) crashed the JS bundle in Expo Go. Load it lazily and quietly disable crash reporting when
 * the native module is absent — same approach as `iap.ts` for react-native-purchases.
 */
function sentrySdk(): SentryModule | null {
  if (sentryLoaded) return sentryModule;
  sentryLoaded = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@sentry/react-native') as SentryModule & { default?: SentryModule };
    sentryModule = mod && typeof mod.init === 'function' ? mod : (mod?.default ?? null);
  } catch {
    sentryModule = null;
  }
  return sentryModule;
}

/**
 * قرار أنس ١٣: تبليغ الأعطال الآلي (Sentry، الطبقة المجانية). بدونه انهيار التطبيق عند متداول لا
 * يصل خبره إلى أحد.
 *
 * **شرطا القرار:** لا بيانات شخصية ولا محتوى الدفتر في التقرير. لذلك:
 * - `sendDefaultPii: false`، ولا لقطة شاشة ولا شجرة عناصر ولا تتبّع أداء ولا إعادة جلسة.
 * - `beforeSend` يحذف المستخدم والطلب (ترويسات/كوكيز/جسم) و`extra`، ويقصّ نصّ الخطأ.
 * - `beforeBreadcrumb` يُسقط سجلّ الكونسول واللمس والإدخال (قد يحمل وصف زرّ أو نصّاً كتبه
 *   المتداول)، ويُبقي من طلبات الشبكة الطريقة والمسار ورمز الحالة وحدها — بلا نطاق ولا استعلام.
 *
 * **بلا مفتاح لا شيء يحدث:** `EXPO_PUBLIC_SENTRY_DSN` من بيئة البناء (لا يُكتب بالمستودع). غيابه
 * = لا تهيئة ولا طلب شبكة. رفع خرائط المصدر (إضافة `@sentry/react-native` بـ`app.json` +
 * `SENTRY_AUTH_TOKEN`) يُضاف حين يُنشأ الحساب — بدون الرمز كانت ستُفشل بناء EAS.
 */
const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN;

/** نصّ الخطأ يُقصّ هنا — سطر يدلّ على العطل، لا مساحة لنصّ طويل نسخه الخطأ من مدخلات المتداول. */
const MESSAGE_MAX = 200;

/** فئات الأثر التي قد تحمل نصّاً من المتداول (سجلّ، وصف زرّ، حقل إدخال) — تُسقط كلها. */
const DROPPED_BREADCRUMBS = new Set(['console', 'touch', 'ui.input', 'ui.click', 'ui.textinput']);

let started = false;

function clip(text: string | undefined): string | undefined {
  if (text == null) return text;
  return text.length > MESSAGE_MAX ? `${text.slice(0, MESSAGE_MAX - 1)}…` : text;
}

/** «https://host/api/trades/7?x=1» ⇒ «/api/trades/7». */
function pathOnly(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const noQuery = url.split(/[?#]/)[0];
  const m = noQuery.match(/^[a-z]+:\/\/[^/]+(\/.*)?$/i);
  return m ? m[1] || '/' : noQuery;
}

function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  if (crumb.category && DROPPED_BREADCRUMBS.has(crumb.category)) return null;
  if (crumb.type === 'http' || crumb.category === 'fetch' || crumb.category === 'xhr') {
    const d = crumb.data ?? {};
    return {
      ...crumb,
      message: undefined,
      data: { method: d.method, url: pathOnly(d.url), status_code: d.status_code },
    };
  }
  return { ...crumb, message: clip(crumb.message) };
}

function scrubEvent(event: ErrorEvent): ErrorEvent {
  delete event.user;
  delete event.request;
  delete event.extra;
  delete event.server_name;
  event.message = clip(event.message);
  for (const ex of event.exception?.values ?? []) ex.value = clip(ex.value);
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs
      .map(scrubBreadcrumb)
      .filter((b): b is Breadcrumb => b != null);
  }
  return event;
}

/** يُستدعى مرة واحدة قبل تركيب التطبيق (`index.ts`). */
export function initCrashReporting(): void {
  if (started || !DSN) return;
  const S = sentrySdk();
  if (!S) return; // Expo Go: native Sentry module absent — reporting stays off quietly
  try {
    S.init({
      dsn: DSN,
      sendDefaultPii: false,
      attachScreenshot: false,
      attachViewHierarchy: false,
      tracesSampleRate: 0,
      maxBreadcrumbs: 30,
      beforeBreadcrumb: scrubBreadcrumb,
      beforeSend: scrubEvent,
    });
    started = true;
  } catch {
    started = false; // never let crash reporting break app start
  }
}

/** خطأ عرضٍ التقطه `AppErrorBoundary` (لا يصل إلى المعالج العام وحده). */
export function reportError(error: unknown): void {
  if (!started) return;
  try {
    sentrySdk()?.captureException(error);
  } catch {
    /* reporting must never break the UI */
  }
}
