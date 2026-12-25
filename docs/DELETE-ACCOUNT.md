# MATRIX — حذف الحساب والبيانات / Delete account

> **المرجع الرسمي (المنشور):** صفحة `public/legal/delete-account.html` — تُخدَم على `/legal/delete-account.html` ضمن تطبيق الويب (وتُربط من `public/legal/privacy.html` — القسم 6).
> **آخر مزامنة:** 2026-12-25 · **التواصل:** anasalraji61@gmail.com (القيمة الحيّة في `public/legal/legal.js` → `SITE.contactEmail`).
> الصفحة هي المرجع؛ هذا الملف نسخة مطابقة لها. الحذف داخل التطبيق ينفّذه `DELETE /api/auth/account` (`backend/main.py` → `db.delete_user_account`).

## العربية

**حذف حساب MATRIX وبياناتك** — الحذف نهائي ولا يمكن التراجع عنه.

### الطريقة 1: من داخل التطبيق
1. افتح التطبيق وسجّل الدخول.
2. اذهب إلى **حسابي**.
3. اضغط **حذف الحساب**، واكتب اسم المستخدم للتأكيد.

### الطريقة 2: من صفحة الويب
افتح `/legal/delete-account.html`، أدخل اسم المستخدم أو البريد الإلكتروني وكلمة المرور، فعّل مربّع التأكيد، ثم اضغط زر الحذف. تُنفَّذ العملية عبر الخادم فوراً.

### الطريقة 3: بالبريد الإلكتروني
إذا لم تعد تستطيع الدخول إلى حسابك، راسلنا من البريد المسجّل في الحساب على anasalraji61@gmail.com بعنوان «حذف الحساب». سننفّذ الطلب خلال 30 يوماً بعد التحقق من ملكيتك للحساب.

### ما يُحذف فوراً
البريد وكلمة المرور والجلسات · التنبيهات وقوائم المراقبة · الرسومات والتخطيطات · سجل الصفقات التدريبية وتقدّم الأكاديمية · رموز الإشعارات · رسائل المجموعات والمحادثات الخاصة · ما حفظه جهازك بلا حساب (تنبيهات، صفقات، تخطيطات، قائمة متابعة).

### ما يبقى بدون اسمك
أفكار الصفقات التي نشرتها (عليها أصوات مستخدمين آخرين) تبقى بلا اسم ناشر · البلاغات التي أرسلتها عن محتوى مخالف تبقى (سببها من قائمة ثابتة) · سجلّات العمولات (لأعضاء آخرين في شجرة الإحالة ولحسابك) تبقى بلا اسم لأنها سجلّ مالي، وموضعك في الشجرة برمز إحالة جديد لا يحمل اسمك ولا يُسجَّل به أحد بعدها.

### اشتراك مدفوع عبر المتجر؟
حذف الحساب **لا يلغي** اشتراكك في App Store أو Google Play تلقائياً — ألغِه من إعدادات متجرك. تبقى سجلّات الشراء لدى المتجر وRevenueCat للمدة التي يقتضيها القانون المالي (انظر سياسة الخصوصية، القسمان 4 و5).

### ما على جهازك
الرسومات والإعدادات وقائمة الحظر على جهازك تُحذف بإلغاء تثبيت التطبيق. حذف الحساب من جهاز يحذف معه ما حفظه ذلك الجهاز بلا حساب.

---

## English

**Delete your MATRIX account and data** — deletion is permanent and cannot be undone.

1. **In the app:** sign in → *Account* → **Delete account** → type your username to confirm.
2. **On this page** (`/legal/delete-account.html`): enter your username or e-mail and password, tick the confirmation box and press the red button.
3. **By e-mail:** if you cannot sign in, write from your account e-mail to anasalraji61@gmail.com with the subject "Delete account". We complete verified requests within 30 days.

**Deleted immediately:** your e-mail, password, sessions, alerts, watchlists, drawings, layouts, practice journal, academy progress, push tokens, group messages, direct conversations, votes, and what the device saved without an account.

**What stays without your name:** trade ideas you posted (others have voted on them) remain with no author; abuse reports you filed remain (their reason is from a fixed list); commission records — of other members of the referral tree and those recorded for your own account — remain without your name as a financial record, and your place in the tree moves to a new referral code that carries no name and accepts no new sign-ups.

**Paid store subscription?** Deleting your account does **not** automatically cancel an App Store or Google Play subscription — cancel it in your store settings. Purchase records remain with the store and RevenueCat as long as accounting law requires (see Privacy Policy, sections 4 and 5).

**On your device:** drawings, settings and block list are erased when you uninstall the app.
