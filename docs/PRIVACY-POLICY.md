# MATRIX — سياسة الخصوصية / Privacy Policy

> **المرجع الرسمي (المنشور):** صفحة `public/legal/privacy.html` — تُخدَم على `/legal/privacy.html` ضمن تطبيق الويب (تُنسخ من `public/` إلى `dist/legal/` عند البناء).
> **آخر مزامنة:** 2026-12-25 · **تاريخ السريان:** 25 كانون الأول 2026 (2026-12-25) · **التواصل:** anasalraji61@gmail.com.
> القيم الحيّة (البريد وتاريخ السريان) تُقرأ من `public/legal/legal.js` (`SITE.contactEmail` · `effectiveDate` · `effectiveDateAr`)؛ عند أي اختلاف **فالصفحة هي المرجع**، وأي تعديل يُطبَّق على `public/legal/privacy.html` ثم يُحدَّث هذا الملف.
> لا خانات فارغة هنا: هذه نسخة مطابقة للصفحة، لا مسودة.

## العربية

**سياسة الخصوصية لتطبيق MATRIX** — سارية من 25 كانون الأول 2026، وتنطبق على موقع MATRIX وتطبيقاته للهاتف وسطح المكتب.

**باختصار:** نجمع أقل قدر ممكن من البيانات لتشغيل التطبيق. لا نبيع بياناتك، ولا نعرض إعلانات، ولا نستخدم أدوات تتبّع إعلانية. يمكنك استخدام التطبيق بدون حساب، ويمكنك حذف حسابك وبياناته في أي وقت.

### 1. من نحن
MATRIX منصة تعليمية للتحليل الفني لأسواق العملات والمعادن. لسنا وسيطاً مالياً، ولا نستلم أموالاً للتداول، ولا ننفّذ صفقات حقيقية نيابةً عنك. للتواصل بشأن الخصوصية: anasalraji61@gmail.com.

### 2. البيانات التي نجمعها
| البيانات | متى | لماذا |
|---|---|---|
| اسم المستخدم، البريد الإلكتروني، كلمة المرور (نحفظها مشفّرة بخوارزمية تجزئة ولا نستطيع قراءتها) | عند إنشاء حساب فقط | تسجيل الدخول ومزامنة بياناتك بين أجهزتك |
| معرّف عشوائي للجهاز (لا يحتوي اسمك ولا رقم هاتفك) | عند أول فتح للتطبيق | حفظ بياناتك على الجهاز قبل إنشاء حساب، ونقلها إلى حسابك عند تسجيل الدخول |
| المحتوى الذي تنشئه: قوائم المراقبة، التنبيهات، الرسومات على الشارت، تخطيطات الشاشة، سجل الصفقات التدريبية، تقدّم الأكاديمية | عندما تحفظها | تقديم الميزات نفسها التي طلبتها |
| رسائل المجتمع والرسائل الخاصة وأفكار التداول والتصويت | عندما تنشرها | عرضها للمستخدمين الآخرين حسب الميزة |
| رمز الإشعارات للهاتف (Push token) | إذا سمحت بالإشعارات | إرسال تنبيهات الأسعار التي أنشأتها |
| أسئلتك للمساعد الذكي، وصور الشارت التي ترفعها له | عندما تستخدم المساعد | الحصول على شرح تعليمي من نموذج الذكاء الاصطناعي |
| بيانات الاشتراك والمشتريات (عند تفعيل الاشتراكات المدفوعة في تطبيق iOS/Android): معرّف حسابك الرقمي (app user ID)، سجلّ الشراء/الاستعادة، وبيانات الجهاز الأساسية (الطراز ونظام التشغيل وإصدار التطبيق) | عند فتح صفحة الاشتراكات أو الشراء/الاستعادة داخل التطبيق | إدارة الاشتراكات والتحقق من الشراء عبر RevenueCat ومتجرَي Apple/Google |
| تقارير الأعطال — عند تفعيلها بمفتاح `EXPO_PUBLIC_SENTRY_DSN` في بناء التطبيق: نوع الخطأ ومكانه في الكود، سطر نصّ قصير (≤ 200 حرف)، طراز الجهاز ونظام تشغيله وإصدار التطبيق، وآخر طلبات الشبكة (الطريقة والمسار والنتيجة فقط) | عند حدوث عطل في التطبيق فقط | إصلاح الأعطال وتشخيصها (Sentry — مزوّد خدمة) |
| سجلات تقنية مؤقتة (عنوان IP، وقت الطلب، نوع الخطأ) | تلقائياً مع كل طلب | الحماية من إساءة الاستخدام، وإصلاح الأعطال |

لا نجمع: موقعك الجغرافي الدقيق، جهات الاتصال، الصور من معرضك (إلا صورة تختار رفعها بنفسك)، بيانات بطاقات الدفع، أو أي بيانات صحية.

### 3. مع من نشارك البيانات
- **مزوّد بيانات الأسعار** (Twelve Data): يطلب خادمنا منه الأسعار والشموع. لا نرسل له أي بيانات عنك.
- **مزوّد الذكاء الاصطناعي** (مثل OpenRouter أو Google Gemini): يستلم نص سؤالك أو الصورة التي ترفعها للمساعد فقط، ليعيد الإجابة. لا نرسل له اسمك ولا بريدك.
- **RevenueCat ومتجرا التطبيقات** (Apple / Google) — عند تفعيل الاشتراكات المدفوعة داخل التطبيق: يستلم RevenueCat معرّف حسابك الرقمي وسجلّ المشتريات وبيانات الجهاز الأساسية لإدارة الاشتراك واستعادته؛ ويعالج المتجران الدفع. لا يستلم RevenueCat بريدك ولا كلمة مرورك ولا رقم بطاقتك.
- **خدمة الإشعارات** (Expo / Apple / Google): تستلم رمز الإشعار ونص التنبيه لتوصيله إلى هاتفك.
- **Sentry** (Functional Software, Inc. — تقارير الأعطال، **عند التفعيل** بمفتاح `EXPO_PUBLIC_SENTRY_DSN` في بناء التطبيق): عند حدوث عطل يرسل جهازك إليه مباشرةً تقريراً تقنياً: نوع الخطأ ومكانه بالكود، سطراً قصيراً من نصّه (≤ 200 حرف)، طراز الجهاز ونظام التشغيل وإصدار التطبيق، وآخر طلبات الشبكة (طريقتها ومسارها ونتيجتها فقط). **لا يحتوي التقرير** بريدك ولا اسمك ولا معرّف حسابك ولا لقطة شاشة ولا ما تكتبه في التطبيق أو دفترك، وهو غير مرتبط بحسابك، ويُحفظ مدة محدودة ثم يُحذف. عند عدم تفعيل المفتاح لا يُرسَل أي تقرير.
- **مزوّد الاستضافة**: خوادمنا مستأجرة من شركة استضافة تخزّن البيانات نيابةً عنا.
- **الجهات القانونية**: فقط إذا ألزمنا القانون بذلك.

لا نبيع بياناتك ولا نؤجّرها، ولا نشاركها لأغراض إعلانية.

### 4. الاشتراكات والمدفوعات
الاشتراكات المدفوعة غير مفعّلة في نسخة الويب حالياً. في تطبيقي iOS/Android — عند تفعيل الاشتراكات — تتم المدفوعات عبر متجر التطبيقات (Apple / Google) وتُدار الاشتراكات عبر RevenueCat؛ لا نحفظ رقم بطاقتك على خوادمنا. إلغاء الاشتراك يتم من إعدادات متجرك، ويبقى سجلّ الشراء لدى المتجر وRevenueCat لأغراض محاسبية وقانونية.

### 5. مدة الاحتفاظ
- جلسة تسجيل الدخول تنتهي بعد 30 يوماً، أو عند تسجيل الخروج.
- بيانات حسابك تبقى ما دام الحساب موجوداً.
- السجلات التقنية نحتفظ بها لفترة محدودة لأغراض الأمان وإصلاح الأعطال فقط.
- سجلّات الاشتراكات والمشتريات تبقى لدى المتجر وRevenueCat للمدة التي يقتضيها القانون المالي؛ حذف الحساب لا يلغي الاشتراك الجاري — ألغِه من إعدادات متجرك.
- عند حذف الحساب تُحذف البيانات فوراً كما هو موضّح في القسم 6.

### 6. حذف الحساب والبيانات
يمكنك حذف حسابك من داخل التطبيق: **حسابي ← حذف الحساب**، أو من صفحة **حذف الحساب** على الموقع (`/legal/delete-account.html`). عند الحذف:
- **يُحذف فوراً:** بريدك، كلمة المرور، جلساتك، تنبيهاتك، قوائم المراقبة، الرسومات والتخطيطات، سجل الصفقات التدريبية، تقدّم الأكاديمية، رموز الإشعارات، رسائلك في المجموعات، ومحادثاتك الخاصة.
- **يُستبدل اسمك** بمعرّف مجهول في الأفكار العامة التي نشرتها (لأن عليها أصوات مستخدمين آخرين)، وفي سجلات الإحالة الخاصة بمستخدمين آخرين.
- **تبقى بدون هويتك:** البلاغات التي أرسلتها عن محتوى مخالف، حتى لا يعود المحتوى المخالف للظهور.

البيانات المحفوظة على جهازك فقط (بدون حساب) تُحذف بمسح بيانات التطبيق أو حذفه من الجهاز.

### 7. حقوقك
يحق لك أن تطلب نسخة من بياناتك، أو تصحيحها، أو حذفها، أو أن تعترض على معالجتها. راسلنا على anasalraji61@gmail.com، وسنرد خلال 30 يوماً.

### 8. الأطفال
التطبيق غير موجّه لمن هم دون 18 عاماً، ولا نجمع بياناتهم عن قصد. إذا علمنا بوجود حساب لقاصر فسنحذفه.

### 9. الأمان
نخزّن كلمات المرور مشفّرة بالتجزئة، ونستخدم اتصالاً مشفّراً (HTTPS) عند تفعيل النطاق الرسمي، ونقيّد الوصول إلى الخوادم. لا يوجد نظام آمن 100%، لذلك استخدم كلمة مرور قوية لا تستخدمها في مكان آخر.

### 10. التعديلات
قد نحدّث هذه السياسة. سنغيّر تاريخ السريان أعلاه، ونُعلمك داخل التطبيق عند أي تغيير جوهري.

## English (mirror of the page)

**MATRIX Privacy Policy** — Effective 25 December 2026. Applies to the MATRIX website, mobile and desktop apps.

**Summary:** we collect the minimum data needed to run the app. We do not sell your data, show ads, or use advertising trackers. You can use the app without an account and delete your account and its data at any time.

1. **Who we are** — MATRIX is an educational technical-analysis platform for forex and metals markets; not a broker, no client funds, no real trades. Privacy contact: anasalraji61@gmail.com.
2. **Data we collect** — account data (username, e-mail, hashed password); random device identifier; content you create (watchlists, alerts, drawings, layouts, practice journal, academy progress); community content; push token; AI assistant questions/images; **subscription and purchase data when paid subscriptions are enabled in the iOS/Android app** (numeric account ID / app user ID, purchase/restore record, basic device data: model, OS, app version — used by RevenueCat and the Apple/Google stores to manage and verify the subscription); **crash reports only when enabled with the `EXPO_PUBLIC_SENTRY_DSN` build key** (error type and place in the code, a short message line ≤ 200 chars, device model/OS/app version, recent network requests — method, path and result only); temporary technical logs. We do not collect precise location, contacts, photo library access beyond an image you upload, card numbers or health data.
3. **Sharing** — Twelve Data (market data; no personal data); AI provider (only the text/image you send, without your name or e-mail); **RevenueCat and the app stores (Apple / Google)** when subscriptions are enabled in the app (RevenueCat receives your numeric account ID, purchase history and basic device data to manage and restore your subscription; the stores process the payment; RevenueCat does not receive your e-mail, password or card number); Expo/Apple/Google notifications (push token + alert text); **Sentry** (Functional Software, Inc. — crash reporting, **when enabled** with the `EXPO_PUBLIC_SENTRY_DSN` build key: error type and place in the code, a short message line ≤ 200 chars, device model/OS/app version, recent network requests — method, path and result only; **not** your e-mail, username, account ID, screenshots or anything you typed, not linked to your account, kept for a limited period; without the key no report is sent); hosting provider; authorities when legally required. We never sell or rent personal data or share it for advertising.
4. **Subscriptions and payments** — Paid plans are not active on the web version yet. In the iOS/Android apps, once enabled, payments are processed by the app stores (Apple / Google) and subscriptions are managed through RevenueCat; we do not store card numbers. Cancel in your store settings; the store and RevenueCat keep the purchase record for accounting and legal purposes.
5. **Retention** — Sessions expire after 30 days or at sign-out; account data is kept while the account exists; technical logs for a limited period; subscription and purchase records are kept by the store and RevenueCat as long as accounting law requires; deleting your account does not cancel an active store subscription.
6. **Account and data deletion** — in the app (**Account → Delete account**) or on the delete-account page (`/legal/delete-account.html`): e-mail, password, sessions, alerts, watchlists, drawings, layouts, practice journal, academy progress, push tokens, group messages and direct conversations are deleted immediately; public trade ideas remain with your name replaced by an anonymous identifier; referral records of other users and abuse reports remain without your identity.
7–10. **Your rights** (access/correction/deletion/objection via anasalraji61@gmail.com, reply within 30 days); **Children** (not for under 18); **Security** (hashed passwords, HTTPS on the official domain, restricted server access); **Changes** (new text published on the page with an updated effective date, material changes announced in the app).

## مراجع التحقق (لا تُنشر)
- الصفحة: `public/legal/privacy.html` · القيم: `public/legal/legal.js` · صفحة الحذف: `public/legal/delete-account.html`.
- المصدر التقني لجدول البيانات: `backend/db.py` · `mobile/src/api.ts` (install id) · `mobile/src/iap.ts` و`mobile/src/components/SubscriptionPlansPanel.tsx` (RevenueCat) · `mobile/src/crashReporting.ts` (Sentry). راجع `docs/STORE-PRIVACY.md` للتفصيل وفق الكود.
