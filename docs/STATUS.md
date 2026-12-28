# MATRIX — الحالة

**آخر تحديث: 2026-12-25 (Asia/Baghdad) · الفرع `launch/wave-1` · موجة الإطلاق 1 (L1–L5)**
هذا الملف يسرد **ما ثبت بالكود والاختبارات فقط**؛ ما ينتظر قرارًا أو تنفيذًا يدويًا في قسم منفصل. (استبدل حالة 2026-09-27 القديمة.)

## الاختبارات والبناء — 2026-12-25
| الحزمة | النتيجة | الدليل |
|---|---|---|
| CI على GitHub (`.github/workflows/ci.yml`) | ✅ **أخضر** — 3 وظائف: web 11/11 · mobile 9/9 · backend 8/8 | run #51803585050 (63c6a3b1) ثم #51804540958 (b553dc22) — `conclusion=success` |
| Web `src/` — أنواع | 0 أخطاء (`tsc -p tsconfig.json --noEmit`) | محليًا وعلى CI |
| Web `src/` — بناء | ✅ `vite build` | محليًا وعلى CI |
| Web `src/` — اختبارات | `test:safety` ✅ · `test:alerts` 9/9 ✅ (EURUSD · XAUUSD · USDJPY) | `npm run test` |
| Mobile — أنواع | 0 أخطاء على Linux (CI). على Windows: خطآن قديمان فقط (تعارض حالة أحرف `BarCountdown.tsx`/`barCountdown.ts`) | CI mobile job |
| Mobile — selftests | **127/127** ناجحة (≈50ث محليًا؛ وعلى CI) | `bash scripts/run-selftests.sh` (tsx أُضيف إلى `mobile/devDependencies`) |
| Backend — pytest | ✅ على CI (Linux). محليًا Windows: **3685 ناجح · 2 متخطّى · 7 فشل · 10 أخطاء** — كل الفشل/الأخطاء بيئية (8 × `time.tzset` غير موجود على Windows · 4 × سكربت selftests يحتاج bash · 1 × `fcntl`)، والعدد 3685+12 = 3697 = خط الأساس 3690 + 7 اختبارات L2 الجديدة ⇒ لا انحدار | `backend/tests/test_launch_limits_wave1.py` (جديد) |
| أمان الحزم — Mobile (`npm audit --omit=dev`) | 24 ثغرة (2 حرجة، 11 عالية، 11 متوسطة) ⇒ **7** (0 حرجة، 2 عالية، 5 متوسطة) بعد `npm audit fix` بلا `--force` | `mobile/package-lock.json` (L4) |
| بناء EAS / جهاز حقيقي | **لم يُجرَّب بعد** | — |

## ما أُنجز في الموجة 1
- **L1 — ويب بلا أسعار مختلقة:** حُذفت `generateCandles` و`Math.random` المحرّك للأسعار من `src/`؛ الفشل ⇒ «غير متاح» بلا شمعة ولا سعر؛ `alertCross.ts` يحسب العبور بين سعرين حقيقيين (يعمل على EURUSD/XAUUSD/USDJPY)؛ `quoteHub.ts` موحّد لـApp+TerminalScreen (dedupe + سقف 8 جلب/دقيقة)؛ تنبيهات الرموز غير المعروضة تُفحص؛ إشعار لكل تنبيه؛ «—» بدل 0 في المساعد.
- **L2 — حماية تكلفة الخادم:** `API_RATE_LIMIT_PER_MIN` الافتراضي 600 (كان 100000)؛ سقوف يومية مستقلة لكل مسار: `/api/academy/interrupt` 300 · `/api/academy/tts` 100 (env: `MATRIX_ACADEMY_INTERRUPT_DAILY` / `MATRIX_ACADEMY_TTS_DAILY`)؛ المالك: حساب ← install ← IP؛ **الكاش لا يُحسب** (ElevenLabs/Piper)؛ 429 عند السقف؛ حد طول النص 5000 (422).
- **L3 — بناء قابل للتكرار:** `package-lock.json` للجذر + `tsx ^4.23.15` في mobile + `.env.example` (57 اسمًا بلا قيم) + CI (pytest · web · mobile).
- **L4 — ثغرات الحزم:** 24 ⇒ 7؛ الباقي (2 عالية + 5 متوسطة: سلسلة `expo→@expo/fingerprint→minimatch` وسلسلة `react-native-svg→css-select/domutils/css-what`) لا يُغلق إلا بـ`--force` (تنزيل كبير يخالف SDK 57) — مُوثَّق في تقرير L4. `expo` بقي على SDK 57 (57.0.34).
- **L5 — وثائق المتجر:** `public/legal/privacy.html` و`delete-account.html` هما المرجع (بريد ‎anasalraji61@gmail.com وتاريخ 2026-12-25 في `public/legal/legal.js`)، وأُضيف إفصاح RevenueCat/الاشتراكات وسياسة الإلغاء؛ `docs/PRIVACY-POLICY.md` و`docs/DELETE-ACCOUNT.md` صارا مطابقين للصفحتين بلا خانات فارغة؛ `docs/STORE-PRIVACY.md` حُدّث (البند 16: `react-native-purchases ^10.11.0` + `iap.ts` + webhook؛ `expo-av` أُزيلت ← `expo-audio ~57.0.5`؛ 23 تبعية)؛ `docs/RELEASE-MOBILE.md` صُحّح في مواضعه المعلّمة.

## حقائق الكود التي تخصّ المتجر (مُتحقَّق منها 2026-12-25)
- **الاشتراكات:** `react-native-purchases ^10.11.0` في `mobile/package.json`؛ `mobile/src/iap.ts` (`P.configure({ apiKey, appUserID: String(userId) })`) + `SubscriptionPlansPanel.tsx`؛ بناء EAS أصلي على iOS/Android فقط (الويب: لا زرّ شراء)؛ التفعيل عبر webhook `/api/billing/revenuecat/webhook` ومفاتيح `REVENUECAT_*` في بيئة الخادم. **لا تظهر باقات للشراء قبل ضبط المفاتيح/المنتجات**.
- **الصوت:** `expo-audio ~57.0.5` (لا `expo-av`)؛ `app.json`: plugin `expo-audio` بـ`microphonePermission: false` و`android.blockedPermissions: RECORD_AUDIO`.
- **الخصوصية:** صفحات `public/legal/` (privacy · delete-account · terms · risk · about) تعمل ضمن بناء الويب على `/legal/…`؛ لا خانات فارغة (legal.js). تمثيل بيانات المتجر وفق الكود في `docs/STORE-PRIVACY.md`.

## ⏳ ينتظر قرارًا/تنفيذًا (ليس بالكود)
1. **نشر الخادم العام https + نطاق** ثم وضع رابطَي الخصوصية وحذف الحساب في المتجرَين (الصفحتان جاهزتان).
2. **بناء EAS/حسابات المتجرَين** (لم يُجرَّب أي بناء EAS بعد) + مفاتيح `REVENUECAT_*` ومنتجات/عرض بالمتجرَين إن أُريد تفعيل الاشتراكات.
3. **Sentry**: `EXPO_PUBLIC_SENTRY_DSN` (بدونه لا تقارير أعطال ولا يُعلَن Crash Data).
4. **OpenRouter** على خادم الإنتاج (بدونه قوالب ثابتة لا شرح).
5. **ترخيص Twelve Data / شروط ForexFactory** (التقويم) — لم يُراجع قانونيًا.
6. **قرارات أنس المؤكدة (26 ديسمبر، أكّدها نصيًا 28 ديسمبر):** إطلاق الويب من **`src/`** · **إخفاء أسعار الدخول/الوقف/الهدف من «إجماع المؤشرات»** في نسخة المتجر مع إبقاء الاتجاه والتصويت (`SHOW_CONSENSUS_PRICE_LEVELS = false` في `mobile/src/featureFlags.ts` + `IndicatorForecastPanel.tsx`) · **تأجيل دعم الآيباد** (`supportsTablet: false` في `mobile/app.json`). ما زال معلّقًا: تصنيف RevenueCat/OpenRouter في الإفصاح.

## قيود معروفة (لا تُخفى)
- Windows فقط: تعارض حالة أحرف `BarCountdown` يُظهر خطأي `tsc` للموبايل محليًا؛ الاختبارات المعتمدة على `time.tzset`/`fcntl`/`bash` تفشل محليًا وتنجح على Linux CI.
- الباقي من ثغرات `npm audit`: 7 (2 عالية، 5 متوسطة) لا تُغلق دون تنزيل كبير يخالف SDK 57.
- `docs/RELEASE-MOBILE.md` ملف سجلّ طويل (2970+ سطرًا)؛ تحديث 2026-12-25 في أعلاه يعلو على أي سطر أقدم يتعارض معه.
