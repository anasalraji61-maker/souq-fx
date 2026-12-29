# أول نسخة تجريبية على أندرويد (Expo / EAS) — خطوات أنس على Windows

> **للتجربة فقط.** أمر واحد يشغّل الخادم على اللابتوب + نفق https مؤقت: `scripts\preview-server.ps1`.
> **لا تُنفَّذ خطوات `eas login/init/build` من طرف الوكيل**، ولا تُكتب كلمة مرور Expo أو أي رمز في المحادثة.
> المصدر: `mobile/eas.json` (ملف `preview`: APK توزيع داخلي، بيئة `preview`) · `mobile/src/apiHost.ts` (يقرأ `EXPO_PUBLIC_API_URL` أولًا) · `scripts/preview-server.ps1`.

## 0) قبل البدء (مرة واحدة)
- حساب **Expo مجاني**: <https://expo.dev/signup> (أنت تنشئه).
- هاتف **أندرويد** + السماح بتثبيت التطبيقات من خارج المتجر.
- PowerShell في `C:\Users\AkarTech\Downloads\souq-fx` (Node 20+ موجود عندك).
- `.env` موجود في جذر المشروع (مفاتيحك) وPython يشغّل الخادم — السكربت يتحقق منهما ويعطي رسالة واضحة إن نقص شيء.
- **النفق:** إن كان `cloudflared` مثبّتًا يستعمله السكربت؛ وإن لم يكن (أو لم يصل رابطه) يستخدم تلقائيًا **localhost.run عبر ssh** المدمج في Windows بلا حساب. لتثبيت cloudflared: `winget install --id Cloudflare.cloudflared` (اختياري).

## 1) سجّل الدخول إلى Expo واربط المشروع (مرة واحدة)
```powershell
cd C:\Users\AkarTech\Downloads\souq-fx\mobile
npx eas-cli@latest login     # اختر Log in with browser إن ظهر
npx eas-cli@latest init      # وافق على إنشاء مشروع EAS (اسم مقترح: matrix)
```
- `eas init` يكتب في `mobile/app.json`: `extra.eas.projectId` (وربما `owner`). **`projectId` ضروري** ليسجّل التطبيق رمز إشعارات Expo Push (`notifications.ts` يقرأه).
- للتحقق: `npx eas-cli@latest whoami`.

## 2) شغّل الخادم + النفق بأمر واحد (نافذة PowerShell أولى — اتركها مفتوحة)
```powershell
cd C:\Users\AkarTech\Downloads\souq-fx
powershell -ExecutionPolicy Bypass -File scripts\preview-server.ps1
```
ماذا يفعل السكربت؟
1. يتأكد أن المنفذ `8110` غير مشغول (وإلا يرفض المتابعة ولا يقتل أي عملية).
2. يتأكد من `.env` وPython (fastapi/uvicorn/ملفات backend) — رسالة عربية واضحة إن نقص شيء.
3. يشغّل الخادم `python run_api.py` وينتظر `http://127.0.0.1:8110/api/health` = ok.
4. يفتح نفق https مؤقت: **cloudflared** أولًا؛ إن لم يصل رابطه (مثلًا DNS الخاص بـtrycloudflare غير منشور) ينتقل تلقائيًا إلى **localhost.run عبر ssh**. يتحقق من `/api/health` **عبر الرابط**.
5. يطبع: رابط https + **أمر `eas env:set` جاهزًا للنسخ** + أمر البناء.
6. `Ctrl+C` (أو إغلاق النافذة) يوقف **الخادم والنفق اللذين شغّلهما فقط** (بالـPID). لا يثبّت شيئًا ولا يطبع أي مفتاح.

> للتجربة الآلية فقط: `-ExitAfterSeconds 20` (يتوقف تلقائيًا بعد 20ث من الجاهزية).

## 3) انسخ أمر `eas env:set` الذي طبعه السكربت (نافذة PowerShell ثانية)
سيبدو مثلًا:
```powershell
cd C:\Users\AkarTech\Downloads\souq-fx\mobile
npx eas-cli@latest env:set preview --name EXPO_PUBLIC_API_URL --value "https://xxxx…app.lhr.life" --visibility plaintext
```
- `EXPO_PUBLIC_API_URL` يُدمج في الحزمة **وقت البناء** ⇒ يجب ضبطه **قبل** `eas build`.
- إن تغيّر رابط النفق لاحقًا: أعد الأمر نفسه بالقيمة الجديدة **ثم أعد البناء**.
- البديل من لوحة Expo: مشروعك ← **Environment variables** ← بيئة `preview` ← أضف `EXPO_PUBLIC_API_URL` بالقيمة.
- **لا** تضع الرابط في `app.json` ولا في git.

## 4) ابنِ نسخة `preview` لأندرويد
```powershell
cd C:\Users\AkarTech\Downloads\souq-fx\mobile
npx eas-cli@latest build --platform android --profile preview
```
- أول مرة قد يسأل عن مفتاح أندرويد (Keystore): اختر **Let EAS generate** (الافتراضي).
- بعد دقائق: `Build finished` مع رابط/QR لتنزيل الـAPK → نزّله على الهاتف وثبّته (اسمح بالتثبيت من خارج المتجر).

## 5) جرّب على الهاتف
- افتح **MATRIX**: إن وصل للخادم تظهر شارتات وأسعار حقيقية؛ إن ظهر **«غير متاح»** فالاتصال بالخادم فشل.
- جرّب: تسجيل/دخول · قائمة متابعة · تنبيه سعر · رسم على الشارت · الأكاديمية.
- إن فشل الاتصال: (أ) نافذة `preview-server.ps1` ما زالت مفتوحة؟ (ب) افتح `https://<الرابط>/api/health` من متصفح الهاتف؛ (ج) هل ضُبط `EXPO_PUBLIC_API_URL` **قبل** البناء؟
- `eas init` يجعل `projectId` موجودًا فيعمل تسجيل Expo Push token؛ **الإشعارات الفعلية على أندرويد** تحتاج رفع بيانات Firebase Cloud Messaging (FCM) إلى Expo — خطوة لاحقة، ليست لازمة لأول تجربة.

## 6) بعد التجربة
- اضغط `Ctrl+C` في نافذة السكربت — يوقف الخادم والنفق. (النفق مؤقت والرابط يتغيّر كل تشغيل.)
- **للإطلاق:** خادم https دائم (استضافة مدفوعة صغيرة + قرص دائم لـSQLite)، ثم `EXPO_PUBLIC_API_URL` للـ`production`، مفاتيح الخادم (OpenRouter/Sentry/RevenueCat…)، `build --profile production`، ثم المتجران.

## تجربة سريعة من Safari (T1 — بلا حساب متجر ولا بناء APK)

```powershell
cd C:\Users\AkarTech\Downloads\souq-fx
powershell -ExecutionPolicy Bypass -File scripts\preview-server.ps1 -Web
```
- يبني واجهة `mobile/` للويب (`expo export --platform web` إلى `%TEMP%\matrix-mobile-web`، خارج المستودع) ثم يقدّمها الخادم نفسه؛ الصفحة و`/api` على **نفس الأصل** (إصلاح T1 في `apiHost.ts`: عند https أو منفذ 8110 يستخدم أصل الصفحة بلا `:8110`).
- يطبع **رابط https واحدًا** — افتحه من Safari على الآيفون (أو أي متصفح). يوقف مؤقتًا `mobile/.env.local` (كي لا يُدمج `EXPO_PUBLIC_API_URL` قديم في حزمة الويب) ثم يعيده.
- **عبر localhost.run**: الحزمة ~5MB والسرعة ~5KB/s ⇒ التحميل عبر النفق بطيء جدًا. الأسرع: **نفس الواي فاي** — `http://<IP اللابتوب>:8110` (مثلًا `http://192.168.0.192:8110`) أو **ngrok** السريع (حساب مجاني + authtoken).
- فحص آلي للرابط (440px): `node scripts/t1-safari-check.mjs <الرابط>` — شارت حقيقي + تسجيل + خروج + دخول.
- بعدها: **Expo Go** (يحتاج T2: ترقية SDK 58) — انظر `docs/PREVIEW-IPHONE.md`.

## ⚠️ خصوصية التجربة على الهاتف (اقرأ قبل التجربة)
- **كل حركة التطبيق في التجربة تمر عبر نفق طرف ثالث** (cloudflared من Cloudflare، أو localhost.run كبديل عبر ssh) — بما فيها كلمات المرور والرموز أثناء الدخول/التسجيل.
- لذلك: **استخدم حسابًا تجريبيًا فقط وكلمة مرور غير مستعملة في أي مكان آخر** (ولا تكرّرها لحساب بنك/بريد)، ولا تُدخل بيانات حقيقية حسّاسة أثناء التجربة.
- **ملاحظة عن البديل:** `localhost.run` عبر ssh أُضيف لأن `trycloudflare` لم يعمل وقت الاختبار (DNS غير منشور)، وهو يتصل بـ`StrictHostKeyChecking=no`. إبقاء هذا البديل **قرار أنس**؛ لإزالته أخبرني وأكتفي بـcloudflared.
- النفق **للتجربة فقط** — للإطلاق خادم https دائم تملكه أنت (Caddy في `docker-compose.yml`).

## ما جُرِّب فعلًا (2026-12-28، على جهاز أنس)
- `preview-server.ps1` شُغّل فعليًا: المنفذ مشغول ⇒ رسالة عربية ورفض بلا قتل أي عملية · cloudflared غير مثبّت ⇒ تنبيه ثم localhost.run عبر ssh ونجح (`/api/health` عبر الرابط = ok، ثم أُوقفت العمليتان) · cloudflared موجود ⇒ سجّل نفقًا لكن DNS الخاص بـtrycloudflare لم يُنشر (DoH=NXDOMAIN) فانتقل تلقائيًا إلى localhost.run ونجح.
- لم يُجرَّب بعد: `eas login/init/build` على حسابك، ولا التثبيت على هاتف حقيقي (خطواتك أعلاه).

## ما لا تفعله
- لا ترسل اسم المستخدم/كلمة المرور/رمز `EXPO_TOKEN` في أي محادثة، ولا تضعها في ملف متعقَّب.
- لا تشغّل `eas build` قبل ضبط `EXPO_PUBLIC_API_URL`.
- لا تستخدم رابط النفق في نسخة الإطلاق، ولا تعمل `eas init` على فرع غير `launch/wave-1`.
