# LensyPOS · Start here / ابدأ هنا

**Do not activate ST💫R Optics yet.** The original Star register still talks to the regular shops’ database. A new name on a page does not prove the data is isolated. Use the release checks below before creating the real shop.

**ما تفعّلش ستار دلوقتي.** موقع الكاشير القديم لسه متصل بقاعدة المحلات التانية. ظهور اسم ستار على الشاشة مش كفاية. لازم نتأكد من الفصل الأول.

| Who / لمين | Today / الوضع الحالي | After the split / بعد الفصل |
|---|---|---|
| ST💫R Optics | Separate deployment pending / التجهيز لسه ما خلصش | One private project with its own phone, register and Platform. Pro with no expiry / سيرفر وحسابات خاصة وترخيص دائم |
| Regular shops / المحلات المشتركة | [Login](https://lensy-web.onrender.com/login) · [Platform](https://lensy-web.onrender.com/platform) | Same portal for all paying shops, one ID and expiry per shop / نفس المنصة لكل المحلات، وكل محل ليه رقم ومدة اشتراك |
| TEST / تدريب | Backup verified. Only use while the TEST project is active / النسخة الاحتياطية اتراجعت. استخدمه بس لو السيرفر شغال | Practice data only / بيانات وهمية فقط |

## Show the owner on your PC / جرّب مع المالك على جهازك

1. After the Star release is verified, use **Star Platform** on your own PC to create **Star Practice** with a different owner login and fake details. Use a fresh Chrome profile. Keep the real shop empty until the visit.
2. Follow [the short guide](FIRST_SHOP.md#english) with that practice shop. Make a fake sale offline, close and reopen the app, then reconnect. Check the queue, invoice, payments and photos on the owner's phone. Test backup and restore. Never rename a practice shop into a real one.
3. On the owner's PC, use the **real shop’s** login at the approved Star register address. Only one PC trades for that shop. Set private PINs and choose a backup folder. Use the [first-day checklist](PILOT.md).
4. Already started the real shop here? Stop selling, finish sync, check the phone, save a full archive and verify it. Retire the old PC from trading. [Restore and reconnect on the replacement](ONBOARDING.md#restore-a-verified-file-to-a-spare-or-replacement-pc). Keep the original data intact until the owner confirms the totals.

١. بعد التأكد من فصل ستار، ادخل على **منصة ستار** من جهازك واعمل محل اسمه **Star Practice** بحساب مالك مختلف وبيانات وهمية. افتح ملف شخصي جديد في كروم. سيب المحل الحقيقي ليوم التركيب.

٢. اتبع [الشرح خطوة بخطوة](FIRST_SHOP.md#arabic) للمحل الوهمي. افصل النت وسجل بيعة واقفل وافتح الكاشير. رجّع النت وراجع المزامنة والفاتورة والمدفوعات والصور على موبايل المالك. جرّب النسخة الاحتياطية والاسترجاع. ما تغيّرش اسم محل التجربة عشان تستخدمه للبيع الفعلي.

٣. على كمبيوتر المالك افتح رابط كاشير ستار المعتمد وفعّل **المحل الحقيقي** بحساب المالك الحقيقي. البيع على جهاز واحد. اختاروا أرقام سرية ومجلد للنسخ الاحتياطية. راجع [قائمة أول يوم](PILOT.md).

٤. لو فعّلت المحل الحقيقي عندك بالفعل، وقّف البيع وخلّص المزامنة وراجع الموبايل واحفظ أرشيف كامل واتأكد إنه سليم. وقّف البيع على الجهاز القديم. على الجهاز الجديد اختار **استعادة نسخة احتياطية بدون إنترنت** وراجع الفواتير والمخزون. بعد كده ادخل بحساب المالك من **استعادة البيانات للمالك ← ربط البيانات المستعادة بالإنترنت**. احتفظ بالجهاز القديم وبياناته لحد ما تتأكدوا من الأرقام.

## Licence and backup / الترخيص والنسخ الاحتياطي

- **Star** gets Pro with no expiry on the dedicated deployment. Once activated, the register can sell offline. The phone sees the latest successful sync. Activation, online recovery and phone photo uploads require internet. A [free project can pause](https://supabase.com/kb/faqs/platform/free-project-pausing). Check the sync queue and photos daily, keep a separate protected backup and test recovery.
- **Regular shops** use the shared Platform. Trial starts at 14 days, Standard and Pro at 365. Allow more than 30 days remaining for real activation. Collect payment separately. After the new release, find the exact shop ID, choose **Change expiry → Last trading day → Save** and sync that PC. The selected day counts in the shop time zone. The saved expiry stops new sales even offline. The 30-day grace period is read-only. Changes made remotely reach the register at sync. [Full manual and safe closing steps](ONBOARDING.md#subscriptions-and-closing-a-shop).

**ستار** ترخيصه دائم. بعد التفعيل البيع شغّال من غير نت. الموبايل بيعرض آخر حاجة اتزامنت. التفعيل واسترجاع الاتصال ورفع صور الموبايل محتاجين نت. السيرفر المجاني ممكن يتوقف لو الاستخدام قليل. راجع المزامنة والصور كل يوم واحفظ نسخة احتياطية على وحدة تخزين تانية وجرب استرجاعها.

**المحلات اللي بتدفع** ليها منصة واحدة. التجريبي ١٤ يوم والقياسي والاحترافي ٣٦٥ يوم. لازم يكون فاضل أكتر من ٣٠ يوم للتركيب الفعلي. التحصيل عندك يدوي. بعد التحديث افتح المحل برقمه على المنصة، اختار آخر يوم للبيع واحفظ، وبعدها اعمل مزامنة من الكاشير. البيع بيقف بعد آخر يوم محفوظ حتى لو الجهاز مفصول عن النت. مهلة الـ٣٠ يوم للقراءة فقط. أي تجديد لازم يوصل للجهاز بالمزامنة.

## Release checklist for the maintainer

One source tree, separate releases. The new names below are planned until Render confirms the exact addresses. Use a clean build environment per target. Never reuse the shared project's logins, storage, database, secrets or service settings for Star.

| POS_DEPLOYMENT | Git branch and Blueprint | Supabase | Phone → register on Render |
|---|---|---|---|
| `shared` | `main` · [render.yaml](render.yaml) | `optical-pos` | `lensy-web` → `lensy-register` |
| `star` | `release/star-optics` · [render-register.yaml](render-register.yaml) | New dedicated `star-optics` | `star-optics-phone` → `star-optics` |

1. Check the project name, ref and backups. On an **empty** Star project disable public signup, provision a private `prescriptions` bucket and apply the reviewed numbered SQL files in [web/supabase](web/supabase) once in order through 034. Never run the test shim or copy a live database. The seed store is separate from the real owner. Deploy the three functions with the JWT settings in [config.toml](supabase/config.toml) to the explicit project ref. Verify [the readiness query](web/scripts/production-readiness.sql) on that project. Follow the [one-time administrator steps](ONBOARDING.md#first-platform-login) for Star only.
2. Review [release settings](web/scripts/release-settings.mjs). Use only the project's **public browser key** for `VITE_SUPABASE_ANON_KEY`. Shared also takes the pinned `VITE_SUPABASE_URL`. Star uses `STAR_PROJECT_REF` and `STAR_PUBLIC_KEY_SHA256` (lowercase SHA-256 of the exact publishable key). The Star URL is derived automatically. Check the ref and key against the dashboard independently. Never put privileged keys into Render.
3. Inspect existing Render settings before merging. Disable automatic Blueprint sync and confirm the watched branch and both services match the table. Keep the existing Star hostname. Confirm zero real activations before changing its database. Use `REGISTER_RELEASE=hold` only before activation during setup. Switch to `live` for the reviewed release. Publish the phone and PC from one commit. Never deploy a normal shop release to Star.
4. In `web`, run `npm ci`, `npm test` and `npm run test:release`. Set `POS_DEPLOYMENT` and the inputs above. Set `RENDER_EXTERNAL_URL` to the exact phone HTTPS origin without a trailing slash for `npm run build:phone:production`, then the register origin for `npm run build:register:production`. Run `npm run verify:release -- released` against that pair before building the next pair. Check signup, private photos, QR destination, owner access, and that credentials from the other project fail.
5. Confirm [pilot gates](PILOT.md), including seven days after 034 on Star. Record project ref, approved commit, verification date and backup location privately. If a release fails, keep sales on the existing installed version, preserve unsent work and revert only that pair to its last compatible commit on the **same** project. Never point a register to another database as a fallback.
