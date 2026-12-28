# أول نسخة تجريبية على أندرويد (Expo / EAS) — خطوات أنس على Windows

> **للتجربة فقط.** هذه الخطوات تُنتج APK داخليًا (`preview`) وتوصله بخادم يعمل على اللابتوب عبر رابط https مؤقت.
> **لا تُنفَّذ من طرف الوكيل**، ولا تُكتب كلمة مرور Expo أو أي رمز/توكن في المحادثة — تسجيل الدخول يتم على جهازك.
> المصدر: `mobile/eas.json` (ملف `preview` موجود: APK، توزيع داخلي، بيئة `preview`) و`mobile/src/apiHost.ts` (يقرأ `EXPO_PUBLIC_API_URL` أولًا).

## 0) قبل البدء — ما تحتاجه
- حساب **Expo مجاني** (تُنشئه أنت): <https://expo.dev/signup> — أو سجّل الدخول إن كان لديك حساب.
- هاتف **أندرويد** + كابل/شبكة، وسماح بتثبيت التطبيقات من خارج المتجر (Install unknown apps).
- PowerShell على `C:\Users\AkarTech\Downloads\souq-fx` (Node 20+ موجود عندك: 24).
- اتصال إنترنت؛ واللابتوب يبقى **مشغّلًا وموصولًا** ما دامت التجربة (الخادم عليه).
- أدوات اختيارية: `cloudflared` للرابط المؤقت (لا يحتاج حسابًا) — أو `ngrok` (يحتاج حسابًا مجانيًا).

## 1) سجّل الدخول إلى Expo (على جهازك فقط)
```powershell
cd C:\Users\AkarTech\Downloads\souq-fx\mobile
npx eas-cli@latest login
```
- اختر **Log in with browser** إن ظهر الخيار (أسهل/أأمن) ثم أكمل في المتصفح.
- لا ترسل اسم المستخدم/كلمة المرور/رمز `EXPO_TOKEN` في أي محادثة.
- للتحقق: `npx eas-cli@latest whoami` → يجب أن يطبع اسم حسابك.

## 2) اربط المشروع بحسابك (`eas init`) — مرة واحدة
```powershell
npx eas-cli@latest init
```
- وافق على إنشاء مشروع EAS (اسم مقترح: `matrix` / slug `matrix`، الحساب: حسابك).
- سيُضيف إلى `mobile/app.json` تقريبًا:
  ```json
  "extra": { "appName": "MATRIX", "eas": { "projectId": "…uuid…" } }
  ```
  وربما `"owner": "<اسم حسابك>"` في جذر `expo`.
- **مهم:** `projectId` ضروري ليسجّل التطبيق **رمز إشعارات Expo Push** (`mobile/src/notifications.ts` يقرأ `extra.eas.projectId`) — بدونه لا إشعارات على الأجهزة.
- لا تُلصق الـ`projectId` هنا؛ يكفي أن تخبرني «تمّ init» لأراجعه (اختياريًا: `git diff mobile/app.json`).

## 3) شغّل الخادم على اللابتوب (نافذة PowerShell أولى — اتركها مفتوحة)
```powershell
cd C:\Users\AkarTech\Downloads\souq-fx\backend
python run_api.py
```
- يعمل على المنفذ `8110` (يقرأ `.env` من جذر المشروع: مفاتيح Twelve Data/OpenRouter… حسب الموجود عندك).
- تحقّق محليًا: افتح في المتصفح <http://127.0.0.1:8110/api/health> → يجب أن يظهر `{"status":"ok",...}`.
- إن أعطى `python` خطأ «No module named uvicorn/fastapi»: جرّب `.\venv\Scripts\python.exe run_api.py`.

## 4) اجعل الخادم متاحًا بـhttps مؤقتًا (نافذة ثانية — اتركها مفتوحة)
**الطريقة الأسهل — Cloudflare Quick Tunnel (بلا حساب):**
```powershell
winget install --id Cloudflare.cloudflared
```
أغلق النافذة وافتح PowerShell جديدة ثم:
```powershell
cloudflared tunnel --url http://127.0.0.1:8110
```
- سيظهر في السجل رابط مثل: `https://xxxx-xxxx-xxxx.trycloudflare.com` — **انسخه**.
- اختبره من الهاتف/المتصفح: `https://xxxx…trycloudflare.com/api/health` → `{"status":"ok",...}`.
- ملاحظات: الرابط **يتغيّر كل مرة** تُعيد فيها تشغيل cloudflared؛ واللابتوب يجب أن يبقى شغّالًا ومتصلًا؛ هذا رابط تجربة فقط وليس للإطلاق.
- بديل: `ngrok http 8110` (يحتاج حساب ngrok مجاني + `ngrok config add-authtoken`).

## 5) أعطِ التطبيق عنوان الخادم (متغير بيئة EAS — بيئة `preview`)
`EXPO_PUBLIC_API_URL` يُدمَج في الحزمة وقت البناء، لذا يجب ضبطه **قبل** `eas build`:
```powershell
cd C:\Users\AkarTech\Downloads\souq-fx\mobile
npx eas-cli@latest env:set preview --name EXPO_PUBLIC_API_URL --value "https://xxxx…trycloudflare.com" --visibility plaintext
```
- `env:set` هو الأمر الحالي (eas-cli 21+؛ ينشئ القيمة أو يحدّثها). إن ظهرت رسالة أن الأمر مهجور فحدّث `eas-cli` عبر `@latest`.
```powershell
# (اختياري) للتأكد من القيمة المحفوظة:
npx eas-cli@latest env:list preview
```
- أو من لوحة Expo: مشروعك → **Environment variables** → بيئة `preview` → أضف `EXPO_PUBLIC_API_URL` بالقيمة نفسها.
- **لا** تضع هذه القيمة في `mobile/app.json` ولا في مستودع git.
- إن تغيّر رابط النفق لاحقًا: أعد الأمر نفسه بالقيمة الجديدة (`npx eas-cli@latest env:set preview --name EXPO_PUBLIC_API_URL --value "https://<الجديد>" --visibility plaintext`) **ثم أعد البناء** — لا يكفي تحديث القيمة وحدها.

## 6) ابنِ نسخة `preview` لأندرويد (APK داخلي)
```powershell
cd C:\Users\AkarTech\Downloads\souq-fx\mobile
npx eas-cli@latest build --platform android --profile preview
```
- أول مرة قد يسأل عن مفتاح أندرويد (Keystore): اختر **Let EAS generate** (الافتراضي) أو «Generate new keystore».
- انتظر دقائق (طابور Expo ثم بناء)؛ ستظهر رسالة `Build finished` مع رابط/QR لتنزيل الـAPK.
- نزّل الـAPK على الهاتف (أو امسح QR الهاتف) وثبّته مع السماح بالتثبيت من خارج المتجر.

## 7) جرّب على الهاتف
- افتح **MATRIX**: إن وصل للخادم ستظهر شارتات وأسعار حقيقية؛ إن ظهر **«غير متاح»** فالاتصال بالخادم فاشل.
- جرّب: تسجيل/دخول · قائمة متابعة · تنبيه سعر · رسم على الشارت · الأكاديمية.
- إن فشل الاتصال: (أ) تأكد أن نافذة `run_api.py` ونافذة `cloudflared` ما زالتا تعملان؛ (ب) افتح `https://<النفق>/api/health` من متصفح الهاتف؛ (ج) تأكد أن `EXPO_PUBLIC_API_URL` كانت مضبوطة **قبل** البناء وأنك أعدت البناء بعد تغيير الرابط.
- `eas init` يجعل `projectId` موجودًا فيعمل تسجيل Expo Push token؛ **الإشعارات الفعلية على أندرويد** تحتاج رفع بيانات Firebase Cloud Messaging (FCM) إلى Expo (`eas credentials`) — خطوة لاحقة، ليست لازمة لأول تجربة.

## 8) بعد التجربة
- أغلق النوافذ (cloudflared / run_api) عند الانتهاء — النفق مؤقت والرابط غير ثابت.
- **للإطلاق:** نحتاج خادمًا دائمًا بعنوان https ثابت (استضافة مدفوعة صغيرة — انقطاع الكهرباء/الإنترنت عندك يوقف التطبيق لكل المستخدمين). بعد اختيار الاستضافة: اضبط `EXPO_PUBLIC_API_URL` على العنوان الدائم (بيئة `production`) + مفاتيح الخادم (OpenRouter/Sentry/RevenueCat…)، ثم `build --profile production`، ثم رفع المتجرين.
- ما أُنجز في التجربة لا يُرسل للمتجرين؛ `preview` APK للتجربة الداخلية فقط.

## ما لا تفعله
- لا ترسل اسم المستخدم/كلمة المرور/رمز Expo في الشات، ولا تضعها في `app.json` أو أي ملف متعقَّب.
- لا تشغّل `eas build` قبل ضبط `EXPO_PUBLIC_API_URL` (وإلا بُني التطبيق بلا عنوان خادم ولن يتصل).
- لا تستخدم رابط النفق في نسخة الإطلاق.
- لا تعمل `eas init` على فرع آخر غير `launch/wave-1` (أو غيّر `app.json` في غير مكانه).
