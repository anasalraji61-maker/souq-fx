# نشر باك-إند MATRIX على استضافة عامة — لماذا هذا حاسم للإطلاق

**اكتُشفت هذه الفجوة أثناء مراجعة جاهزية الإطلاق (2026-09-16، محادثة مباشرة).**

## المشكلة بالضبط

الباك-إند (`backend/`) حالياً يشتغل فقط محلياً على لابتوب أنس:

- التطبيق يكتشف عنوان الخادم تلقائياً بالتطوير (مضيف صفحة الويب أو مضيف Metro + `:8110`،
  `mobile/src/apiHost.ts`) — أي عنوان اللابتوب على **شبكة محلية خاصة**، غير قابل للوصول من أي جهاز
  خارج نفس شبكة الواي فاي. والبناء المستقلّ لا يعرف عنواناً إلا من `EXPO_PUBLIC_API_URL`
  (حُذف `extra.apiUrl` المنزلي من `app.json` في 2026-09-26)، ولا خادم عام يُوضع فيه بعد.
- `desktop/main.js` → نفس الشيء افتراضياً (`127.0.0.1:8110`)، والويب المحمَّل بداخله
  (`WEB_URL`) أيضاً `127.0.0.1:8081` — أي أن ملف exe الحالي مجرّد غلاف يفتح متصفحاً داخلياً على
  سيرفر Expo المحلي، ولن يعمل إطلاقاً على أي جهاز غير جهاز أنس نفسه وقت تشغيل السيرفر.

**النتيجة**: بالوضع الحالي، حتى لو نُشر التطبيق على App Store/Google Play أو وُزِّع ملف exe/dmg،
**لن يعمل لأي مستخدم حقيقي** — كل الميزات المتصلة بالخادم (تسجيل دخول، شموع حقيقية، تنبيهات،
واتش-ليست، عمولات، …) ستفشل فوراً لأنها تحاول الوصول لعنوان لا يوجد إلا داخل شبكة أنس المنزلية.

هذا أهم عائق تقني حالياً — أهم حتى من صقل الواجهة، لأن واجهة مثالية بلا خادم يعمل عامةً عديمة
الفائدة لأي مستخدم خارج شبكة أنس.

## الحل المطلوب (يحتاج قرار/حساب أنس — لا يقدر Claude يكمله بمفرده)

1. **اختيار استضافة** للباك-إند (يدعم FastAPI + WebSocket + قرص دائم لملف `matrix.db`):
   - **Railway** أو **Render** — أسهل للبدء، باقة مجانية محدودة كافية للاختبار المبكر، ترقية
     مدفوعة بسيطة لاحقاً. الخيار المُوصى به لضيق الوقت (أسبوعان).
   - **Fly.io** — مشابه، دعم جيد للـWebSocket والأقراص الدائمة.
   - **VPS عادي** (DigitalOcean/Hetzner/Linode) — أقصى تحكم لكن يحتاج إعداد يدوي أكثر (nginx،
     شهادة SSL، إلخ) — غير مناسب لضغط الوقت الحالي إلا لو عنده خبرة سابقة بهذا.
2. **حساب + نطاق (domain)**: يحتاج حساب أنس الشخصي على المنصة المختارة (بريد/دفع أحياناً) — قرار
   تكلفة حقيقية، لا يقدر Claude ينشئه.
3. **قرص دائم (persistent volume)** لملف `matrix.db` — بدونه، كل إعادة نشر تمحو كل بيانات
   المستخدمين المسجَّلين والتنبيهات المحفوظة من الصفر. كل المنصات أعلاه تدعم هذا لكن يحتاج تفعيلاً
   صريحاً بإعدادات المشروع على تلك المنصة.

   **اربط القرص على `/data` — لا شيء آخر.** `backend/Dockerfile` يضبط
   `MATRIX_DB_PATH=/data/matrix.db`، فالقاعدة تُكتب هناك وحدها. **ولا تربطه على `/app`
   إطلاقاً**: ذلك يحجب شيفرة التطبيق نفسها. إن فرضت المنصّة مساراً آخر، غيّر المتغيّر
   `MATRIX_DB_PATH` بإعدادات البيئة ليطابقه — المجلّد يُنشأ تلقائياً عند أول إقلاع.

   **⚠️ إن كانت هناك قاعدة قائمة قبل هذا التغيير**: الصورة كانت تكتب `/app/matrix.db`.
   أي نشر سابق كانت بياناته ضائعة أصلاً مع كل إعادة نشر (لا قرص يحملها)، فلا شيء يُنقَل.
   أما نسخة الـVPS/اللابتوب المحلية فلا يمسّها التغيير: بلا المتغيّر يبقى المسار
   `backend/matrix.db` حرفياً كما كان.

   **ملف ثانٍ على القرص نفسه: `candle_cache.db`** (backend `d9b10b0`) — يُنشأ بجانب `matrix.db`
   (`/data/candle_cache.db` بالصورة؛ المتغيّر `MATRIX_CANDLE_CACHE_PATH` يغيّره إن لزم). فيه شموع
   السوق المجلوبة من المزوّد ووقت جلبها **فقط** — لا مستخدمين ولا دفتر ولا تنبيهات. بدونه كانت كل
   إعادة تشغيل تفرغ المخزن، فتطلب قائمة المتابعة 16 رمزاً دفعة واحدة وتصطدم بحدّ المزوّد (8/دقيقة
   بالخطة المجانية) ⇒ نصف الصفوف بلا سعر. **النسخ الاحتياطي لـ`matrix.db` وحده**؛ حذف
   `candle_cache.db` آمن (يمتلئ من جديد) لكنه يعيد تلك الدفعة عند أول إقلاع.
4. **مفاتيح API** (Twelve Data، OpenRouter، ElevenLabs إن استُخدمت) — تُضبط كمتغيرات بيئة (environment
   variables) على منصة الاستضافة، بنفس أسماء `.env.example`، **بدل** ملف `.env` محلي.
5. **بعد النشر**: يجب تحديث:
   - `EXPO_PUBLIC_API_URL` في بيئتي EAS `preview`/`production` بالرابط العام الجديد
     (`docs/RELEASE-MOBILE.md` §0 «عنوان الخادم»)، ثم إعادة البناء — لا تعديل على `app.json`.
   - `desktop/main.js` → قيم `WEB_URL`/`API_URL` الافتراضية (أو تمريرهما كمتغيرات بيئة وقت البناء).

## ما جهّزه Claude مسبقاً (كودي بحت، جاهز فور اختيار المنصة)

- `backend/Dockerfile` — صورة Docker بسيطة قياسية (Python 3.12 + `requirements.txt` +
  `run_api.py`)، متوافقة مباشرة مع Railway/Render/Fly.io (الثلاثة تدعم نشر Dockerfile مباشرة بلا
  إعداد إضافي).

بمجرد قرار أنس للمنصة وإنشاء الحساب، النشر الفعلي خطوات قليلة قياسية (ربط المستودع أو رفع الصورة)
— ثم Claude يكمل خطوة تحديث `app.json`/`desktop/main.js` بالرابط الجديد فور توفره.

## 🐳 حزمة نشر جاهزة بأمر واحد (S3 — 2026-12-28): Docker Compose + Caddy + https تلقائي

`docker-compose.yml` + `Caddyfile` + `backend/Dockerfile` (متعدد المراحل) = خادم كامل بلا ارتباط بشركة استضافة معيّنة:

- **صورة واحدة** (`backend/Dockerfile`، سياق البناء جذر المستودع): مرحلة `node:22` تبني ويب `src/` (`npm ci && npm run build` ⇒ `dist/` يشمل `legal/*`)، ثم `python:3.12-slim` تشغّل الخادم و`spa_static.py` يخدم `FRONTEND_DIST_DIR=/app/web` ⇒ `/` و`/legal/*` و`/api/*` من أصل واحد (بلا CORS).
- **`.dockerignore`**: قائمة سماح — لا يدخل سياق البناء `.env` ولا `*.db` ولا `backend/tests` ولا `venv`/`backups`/`audio_cache` ولا `node_modules`/`mobile`/`desktop`/الأرشيفات.
- **Caddy** (`caddy:2-alpine`): المنافذ 80/443 فقط هي المكشوفة، شهادة Let's Encrypt تلقائية لنطاق `MATRIX_DOMAIN`، يمرّر `X-Forwarded-For` إلى `app:8110`.
- **القرص الدائم:** `matrix-data:/data` (قاعدة `matrix.db` + `candle_cache.db` + كاش الصوت) — الحسابات والتنبيهات تبقى بعد كل `restart`/إعادة نشر.
- **`MATRIX_FORWARDED_ALLOW_IPS`:** عنوان Caddy داخل شبكة compose ليس 127.0.0.1؛ ثبّتنا لعنوان Caddy الثابت `172.28.0.10` (الشبكة `matrix-net` 172.28.0.0/24) ووضعناه في `environment:` لخدمة `app` (لا `*`). إن غيّرت الشبكة/العنوان هنا فغيّر المتغيّر معه.

### خطوات النشر
1. على الخادم (VPS بـ2GB يكفي): ثبّت Docker + compose، وجّه نطاقًا (A/AAAA) إلى عنوان الخادم، وافتح 80/443.
2. `cp .env.example .env` ثم املأ المفاتيح (Twelve Data…) وأضف سطرًا: `MATRIX_DOMAIN=matrix.example.com` (أو صدّر المتغير في الصدفة).
3. `docker compose up -d --build` — أول بناء يأخذ دقائق (npm + pip).
4. تحقّق: `curl -fsS https://matrix.example.com/api/health` → `{"status":"ok",...}` · `https://matrix.example.com/` · `https://matrix.example.com/legal/privacy.html`.
5. سجّل حسابًا من التطبيق/الموقع ثم `docker compose restart app` (أو `up -d --build` مجددًا) وتأكد أن الحساب والتنبيه باقيان (القرص `matrix-data`).
6. حدّث `EXPO_PUBLIC_API_URL` (بيئتا EAS `preview`/`production`) بالرابط الدائم ثم أعد بناء التطبيق.
- **بديل بلا compose (PaaS يقبل Dockerfile):** `docker build -f backend/Dockerfile -t matrix-app .` ثم `docker run -d -p 8110:8110 -v matrix-data:/data --env-file .env matrix-app` — لكن على PaaS اضبط `MATRIX_FORWARDED_ALLOW_IPS` حسب وكيل المنصة (فقرة M2 أعلاه).
- **ما يختبره CI (مهمة `docker` في `.github/workflows/ci.yml`):** `docker compose config`، بناء الصورة، تشغيلها بقرص دائم: `/api/health` + `/` + `/legal/privacy.html` + `/legal/delete-account.html`، تسجيل حساب وإنشاء تنبيه، `docker restart`، ثم صلاحية توكن ما قبل إعادة التشغيل + دخول جديد + بقاء التنبيه (السكربت `scripts/docker_smoke.py`). **ثم اختبار Playwright على الحاوية نفسها (بلا مفاتيح):** الصفحة تفتح، تظهر «غير متاح»، ولا يظهر سعر ولا شمعة (`e2e/web-keyless.spec.ts`).

## 💾 استعادة النسخة الاحتياطية (S4 — 2026-12-28)

**أين النسخ؟** الخادم يأخذ نسخة SQLite متسقة تلقائيًا (online backup → فحص → gzip) كل `MATRIX_BACKUP_EVERY_H` (افتراضي 24 ساعة) إلى `MATRIX_BACKUP_DIR` (افتراضي `<مجلد القاعدة>/backups` ⇒ في Docker `/data/backups/`)، ويُبقي الأحدث `MATRIX_BACKUP_KEEP` (14)، و`MATRIX_BACKUPS=0` يوقفها. لوحة الإدارة تُدرج/تُشغّل/تُنزّل النسخ.

**الأداة:** `backend/restore_backup.py` (يستدعي `ops.restore_backup`): يفكّ gzip إلى ملف مؤقت بجانب الهدف، يشغّل `PRAGMA integrity_check` (لازم `ok`)، يطبع عدد الحسابات والتنبيهات، ثم `os.replace` ذري. عند أي فشل يُحذف المؤقت ولا يُمس الهدف. **لا يعدّل النسخة `.gz`**، ويرفض الاستبدال فوق ملف موجود إلا بـ`--overwrite`؛ وعند الاستبدال يزيل `-wal`/`-shm` القديمين (بقايا القاعدة القديمة).

### الاستعادة على Docker Compose (الإنتاج)
1. **جرّب على مسار جديد أولًا (بلا إيقاف الخادم):**
   ```bash
   docker compose exec app python restore_backup.py --backup /data/backups/matrix-YYYYMMDD-HHMMSS.db.gz --dest /data/restore-check.db
   docker compose exec app rm -f /data/restore-check.db     # بعد قراءة النتيجة
   ```
   يطبع `integrity: "ok"` و`users`/`alerts` — تأكّد أنها أرقام منطقية.
2. **الاستبدال الفعلي (أوقف الكتابة أولًا):**
   ```bash
   docker compose stop app
   docker compose run --rm --no-deps app python restore_backup.py --backup /data/backups/matrix-YYYYMMDD-HHMMSS.db.gz --dest /data/matrix.db --overwrite
   docker compose start app
   curl -fsS https://<domain>/api/health
   ```
   `docker compose run --rm --no-deps app` يستخدم نفس الصورة والبيئة وقرص `/data`؛ لا يبدأ caddy ولا نسخة ثانية من app (الأصلية متوقفة). ثم `start`.
3. **تحقّق:** سجّل الدخول بحساب موجود وتأكّد أن التنبيهات/الدفتر كما كانت في وقت النسخة.
4. **بدون compose (حاوية واحدة):**
   ```bash
   docker stop matrix-app
   docker run --rm --entrypoint python -v matrix-data:/data matrix-app:local restore_backup.py --backup /data/backups/<name>.db.gz --dest /data/matrix.db --overwrite
   docker start matrix-app
   ```
   (اسم الحاوية/الحجم حسب إعدادك.)
5. **محليًا (بلا Docker):**
   ```powershell
   cd backend
   python restore_backup.py --backup backups\matrix-YYYYMMDD-HHMMSS.db.gz --dest restore-check.db
   # أوقف الخادم ثم: python restore_backup.py --backup backups\<name>.db.gz --dest matrix.db --overwrite
   ```

**تحذيرات:** لا تستبدل قاعدة والخادم يعمل (WAL/كتّاب آخرون)؛ لا تحذف آخر نسخة قبل التأكد؛ `candle_cache.db` (شموع فقط) لا يُستعاد ولا يلزم — يُعاد من المزوّد. `/data` يحمل `matrix.db` و`backups/` معًا؛ انسخ النسخ خارج الخادم دوريًا: `docker compose cp app:/data/backups ./backups-$(date +%F)`.

**الاختبار الآلي:** `backend/tests/test_restore_backup_s4.py` — يأخذ نسخة من قاعدة فيها حساب + تنبيه، يستعيدها في **مسار جديد**، ويتحقق: `integrity_check=ok` · `users=1` · `alerts=1` · الصف كما هو · التوكن القديم يعمل · دخول جديد بكلمة المرور نفسها · التنبيه يظهر · النسخة `.gz` لم تتغير · رفض الاستبدال بلا `overwrite` · الاستبدال مع `overwrite` يزيل `-wal/-shm` · نسخة تالفة/مسار مفقود/traversal لا يمسّ الهدف · CLI يعيد 0/1. (مع `test_ops_backups_errors.py`: **16 ناجح** محليًا.)

## 🔴 الرابط العام يجب أن يكون **https** لا http (وإلا فشل التطبيق المنشور كلياً — 2026-09-22)

عنوان التطوير اليوم `http://<IP اللابتوب>:8110`، ووضع رابط عام **بـhttp** في `EXPO_PUBLIC_API_URL` يبدو ناجحاً
على جهاز التطوير ويفشل فشلاً كاملاً بالنسخة المنشورة:

- **iOS**: سياسة App Transport Security تمنع أي اتصال بـ`http://` بنسخة الإصدار افتراضياً، ولا
  استثناء بـ`app.json` (`infoPlist` فيه `ITSAppUsesNonExemptEncryption` فقط). كل طلب — دخول،
  شموع، تنبيهات — يُرفض قبل أن يغادر الجهاز. وطلب استثناء ATS من أبل يحتاج تبريراً بالمراجعة
  ويُرفض عادةً لتطبيق ماليّ، فالحل هو https لا الاستثناء.
- **أندرويد**: النصّ الصريح ممنوع افتراضياً كذلك من targetSdk 28 فصاعداً بلا إعداد صريح.
- **سطح المكتب**: يعمل بـhttp تقنياً، لكن رابطاً واحداً للجميع أبسط من رابطين.

Railway وRender وFly.io تعطي نطاقاً بشهادة https جاهزة بلا عمل إضافي — فهذا مجاناً بأيٍّ منها.
**VPS عادي وحده يحتاج انتباهاً**: شهادة (Let's Encrypt/Caddy/nginx) قبل ربط التطبيق به، وإلا
كان الباك-إند «منشوراً» والتطبيق لا يصله. ولا يُسلَّم أي بناء للمتجرين قبل أن يكون الرابط
`https://…` ومُجرَّباً من خارج شبكة أنس.

## 🌐 خلف Proxy: IP الزائر الحقيقي للحدود والحصص (M2 — 2026-12-25)

كل الحدود تعتمد على `request.client.host`: حدّ 600/دقيقة لكل IP، تسجيل 20/ساعة/IP، «نسيت كلمة المرور» 5/15د/IP، **والطبقات اليومية** (سقف IP لكل مسار + حصص الضيوف). خلف reverse proxy (Caddy/nginx على VPS، أو وكيل Railway/Render/Fly) يرى الخادم **IP الوكيل** ما لم يثق بـ`X-Forwarded-For` — فيصير كل الزوار IPًّا واحدًا: سقف عام واحد للجميع، وتسجيل/نسيان مشتركان، وحصص ضيوف مشتركة.

- **الافتراضي `MATRIX_FORWARDED_ALLOW_IPS=127.0.0.1`**: يثق بـ`X-Forwarded-For` القادم من Caddy/nginx على **نفس الجهاز** فقط (`run_api.py` يضبط `proxy_headers=True` و`forwarded_allow_ips=<القيمة>`). هذا هو الإعداد الصحيح لنشر VPS مع Caddy/nginx محليًا.
- **على PaaS (Railway/Render/Fly…)**: وكيل المنصة ليس 127.0.0.1 — اضبط `MATRIX_FORWARDED_ALLOW_IPS` على **عنوان/نطاق وكيل المنصة** (من لوحة المنصة أو من `X-Forwarded-For` المرصود)، أو شغّل Caddy على نفس الحاوية إن أمكن. وإلا فكل المستخدمين يُحسبون IPًّا واحدًا.
- **`*` وأي شبكة بادئة `/0` (مثل `0.0.0.0/0` و`::/0` وأشكالها مثل `0.0.0.0/00`) مرفوضة** (كلها ثقة بكل الوسطاء): `run_api.py` يتحقق عبر `ipaddress` فيطبع تحذيرًا واضحًا ويرجع إلى `127.0.0.1`، لأنها تسمح لأي عميل بانتحال `X-Forwarded-For` وتجاوز كل حدود الـIP.
- **بعد النشر تحقّق من IPين مختلفين** (هاتف على الشبكة الخلوية وآخر على Wi‑Fi): راقب ألّا يتشارك الزائران عدّاد IP واحدًا (سجلات `route_usage` أو حصة الضيف).
- المتغير مضاف إلى `.env.example` (بلا قيمة).

## مراجعة بلاغات المحتوى (شرط أبل 1.2 — 2026-09-22)

محادثة المجموعة وأفكار الصفقات محتوى ينشئه المستخدمون، وأبل تشترط إبلاغاً + حظراً + **تصرّف المطوّر
على البلاغات خلال 24 ساعة**. ما هو جاهز: زر «⋯» على كل رسالة/فكرة (إبلاغ أو حظر محلي)، العنصر يختفي
عند المُبلِّغ فوراً وعن الجميع بعد بلاغات 3 حسابات مختلفة، والروابط مرفوضة عند النشر.

للمراجعة اليدوية: اضبط متغيّر البيئة `MATRIX_MODERATION_TOKEN` بقيمة سرية طويلة على منصة الاستضافة
(بدونه المسار غير موجود — 404). ثم:

```bash
# قائمة البلاغات (العنصر، عدد البلاغات، الأسباب، النص، هل أُخفي عن الجميع)
curl -H "X-Moderation-Token: $TOKEN" https://<api>/api/moderation/reports
# حذف نهائي لعنصر مسيء، أو إسقاط البلاغات عنه ("dismiss") فيعود ظاهراً
curl -X POST -H "X-Moderation-Token: $TOKEN" -H "Content-Type: application/json" \
  -d '{"kind":"group_message","target_id":"<id>","action":"remove"}' https://<api>/api/moderation/action
```

## تغليف تطبيق سطح المكتب الفعلي (exe/dmg) — خطوات ينفّذها أنس يدوياً (2026-09-16)

**لماذا يدوياً**: Claude لا يقدر يشغّل أوامر بناء (npm/expo/electron-builder) على جهاز أنس مباشرة —
فقط تعديل الكود ومراجعته. `desktop/` (Electron shell) و`desktop/build/icon.ico`+`icon.icns`
(أيقونات حقيقية مولَّدة من `mobile/assets/icon.png` هذا التشغيل) جاهزان بالكامل كودياً، الخطوات
التالية فقط بناء فعلي محلي:

1. **تصدير واجهة الموبايل كويب** (من مجلد `mobile/`):
   ```
   cd mobile
   npx expo export --platform web
   ```
   يُنتج مجلد `mobile/dist/` (حزمة ويب ثابتة قابلة للتشغيل بلا خادم Metro حي).
2. **نسخ الحزمة إلى `desktop/web-build/`** (الاسم الذي يقرأه `desktop/main.js` فعلياً —
   الثابت `BUNDLED_WEB_DIR`):
   ```
   xcopy /E /I mobile\dist desktop\web-build
   ```
   (أو نسخ يدوي عادي بمستكشف الملفات — المهم اسم المجلد `web-build` بالضبط داخل `desktop/`).

   **الحزمة تُخدَم بمخطّط `matrix://app` لا بـ`file://`** (`desktop/main.js`): `expo export`
   يكتب بـ`index.html` مساراً مطلقاً من الجذر (`/_expo/static/js/web/entry-<hash>.js`) لأن
   `experiments.baseUrl` غير مضبوط، وبأصل `file://` كان ذلك يُحلّ إلى جذر قرص المستخدم فتظهر
   **نافذة سوداء صامتة** (تحميل الـhtml ينجح، فلا تظهر حتى صفحة التعذّر). فلا تُغيَّر طريقة
   التحميل إلى `loadFile` مجدَّداً، ولو بدت أبسط.
3. **تثبيت تبعيات Electron** (مرة واحدة، أو بعد أي تحديث لـ`desktop/package.json`):
   ```
   cd desktop
   npm install
   ```
4. **تجربة سريعة قبل البناء** (اختيارية لكنها تكشف عطباً قبل إنتاج حزمة كاملة): من `desktop/`
   `npm start` يفتح التطبيق بالنسخة المضمَّنة إن وُجدت، و`npm run dev` يفتحه محمَّلاً حيّاً من
   `MATRIX_WEB_URL`. **الأمران يعملان على ويندوز وماك ولينكس معاً** (`electron .` من `node_modules/.bin`
   والراية `--dev` بدل `set` الويندوزية) — وهذا ما يسمح بتجربة التطبيق على الـMac الذي يُبنى عليه
   الـdmg بالخطوة التالية. `start-desktop.bat` بجذر المستودع يبقى كما هو لتشغيل ويندوز بنقرة.
5. **البناء الفعلي**:
   - ويندوز (exe): `npm run dist` — يُنتج `desktop/dist/MATRIX-Charts-Setup-<version>.exe`
     (مثبِّت NSIS، أيقونة `build/icon.ico` مضمَّنة تلقائياً حسب إعداد `package.json`).
   - ماك (dmg): `npm run dist:mac` — **يجب تشغيله على جهاز Mac فعلي** (`electron-builder` لا يقدر
     يبني حزمة `.dmg` موقَّعة من ويندوز/لينكس) — يُنتج `desktop/dist/MATRIX-Charts-<version>.dmg`.
6. **قبل التوزيع العام**: راجع بند (ب.7) بـROADMAP.md — بلا توقيع رقمي، ويندوز يُظهر تحذير
   SmartScreen وماك يرفض التشغيل عبر Gatekeeper حتى يتجاوزه المستخدم يدوياً؛ مقبول مؤقتاً لضيق
   الوقت لكن قرار التوقيع (تكلفة حقيقية) يبقى قرار أنس.
7. **تنويه مهم**: خطوة النشر العام للباك-إند (القسم أعلاه) **يجب أن تتم أولاً** — بناء exe/dmg بدون
   خادم عام يبقى غير مفيد لأي مستخدم خارج شبكة أنس (نفس المشكلة الموضَّحة بالأعلى)، فحدِّث
   `desktop/main.js` (`WEB_URL`/`API_URL`) بالرابط العام النهائي **قبل** الخطوة 1 أعلاه، لا بعدها.
