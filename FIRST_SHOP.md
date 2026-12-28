# LensyPOS · Your first shop | أول محل لك

[English](#english) · [العربية](#arabic) · [Full manual / الدليل الكامل](ONBOARDING.md)

**ST💫R Optics** · [First-day checklist / قائمة أول يوم](PILOT.md)

**The websites are live. The shop has not been activated.** The earliest supervised start is **Monday 4 January 2027 after 02:14 Cairo time** once the rehearsal and equipment checks pass. Use your PC for Platform. Install the real register only on the owner’s shop PC.

**الموقعان شغّالان، لكن المحل لسه ما اتفعّلش.** أقرب موعد للتشغيل تحت إشرافك هو **الاثنين ٤ يناير ٢٠٢٧ بعد الساعة ٢:١٤ صباحًا بتوقيت القاهرة** بشرط نجاح التجربة وفحص الأجهزة. استخدم جهازك أنت لإدارة المنصة. ثبّت الكاشير الحقيقي على كمبيوتر المحل عند المالك فقط.

| Device / الجهاز | Address / الرابط |
|---|---|
| Owner's phone and your Platform login / موبايل المالك وحساب الإدارة عندك | [lensy-web.onrender.com](https://lensy-web.onrender.com/login) |
| Shop PC after approval / كمبيوتر المحل بعد الموافقة | [star-optics.onrender.com](https://star-optics.onrender.com/) |

The [live Platform account](https://lensy-web.onrender.com/platform) already exists. Open a private window and use your production Platform login. If you see the sales screen, you signed in as a shop user. [Find your existing Platform account](ONBOARDING.md#first-platform-login) before continuing. No new Supabase project, Render site or Platform administrator is needed.

حساب [إدارة المنصة الفعلية](https://lensy-web.onrender.com/platform) موجود بالفعل. افتح نافذة خاصة وادخل بحساب إدارة المنصة الفعلية. لو ظهرت شاشة البيع يبقى ده حساب محل. [اعرف مكان حساب المنصة](ONBOARDING.md#first-platform-login) قبل ما تكمّل. مش محتاج تعمل مشروع أو موقع أو حساب إدارة جديد.

Use **ST💫R Optics** in **Store name**. Use a separate login in English letters and digits. A holding page means setup is closed. Never use the TEST password or PIN for the real shop.

اكتب **ST💫R Optics** في خانة **اسم المحل**. اختار اسم مستخدم منفصل بحروف إنجليزية وأرقام. لو ظهرت صفحة «جاري تجهيز برنامج الكاشير» يبقى التفعيل لسه مقفول. ما تستخدمش كلمة سر التجربة أو رقمها السرّي في المحل الحقيقي.

## English

**Practice on TEST with invented information.** Before a real installation, wait for the [release checks](RELEASE_034.md) and pilot approval. A TEST shop stays on TEST.

You create the shop once on **your PC**. The owner checks sales on **their phone**. Everyone sells from **one shop PC**. You don’t need a new website or database for each shop.

| Where you are | Which login to use |
|---|---|
| Your PC, creating the shop | Your private **Platform** account |
| The owner's phone and the first PC activation | The **owner’s username and online password** you choose in step 2 |
| Opening the installed register every day | Select a name and enter that person’s **PIN** |

### 1. Pick the right starting point

- **Just want to see the screens?** On your setup PC press **Windows + E**. Click the address bar, paste `%LOCALAPPDATA%\LensyPOS\Test Register` and press **Enter**. Double-click **4 - Show platform login** for your administrator login. Press **Enter** to close the private window when finished.
- **Want to see your existing sale?** Open **2 - Show test login** instead. Use those two values on [Phone TEST](https://lensy-phone-test.onrender.com/login) and go to **History → All Time**. **1** opens the existing register. **5** belongs to another practice shop. Keep these accounts and files on your PC.
- **Want to see the example from step 6?** Open **7 - Show first shop practice login**. Use a fresh private window for [Phone TEST](https://lensy-phone-test.onrender.com/login). Check the name starts with **Lensy Practice**. Open **History → All Time → 000001**. Expect **100 total, 40 paid, 60 due** and two sample images. This practice shop is back online. Keep it separate from the installed register.
- **Want to practice creating a shop?** Follow steps 2–7 with invented details, [Phone TEST](https://lensy-phone-test.onrender.com/login) and [Register TEST](https://lensy-register-test.onrender.com/). Look for **TEST ONLY**. Use a fresh Chrome profile. Leave your installed test shop alone.
- **Real installation later** — Confirm your [live Platform login](ONBOARDING.md#first-platform-login), the owner's phone link and the permanent register link with the person releasing LensyPOS. Write both links on a private handover sheet. Neither should say TEST. The [existing site](https://lensy-web.onrender.com/) is for online use. **Stop if you’re missing a link or login.** For an existing shop, use [the transfer steps](ONBOARDING.md#prepare-an-existing-shop).

### 2. On your PC, create the shop

1. Ask the owner for the shop and branch name, their contact details, the receipt address and phone, currency, starting stock and who will sell.
2. Open a private Zen window with **Ctrl + Shift + P**. Open the phone website. Enter **your Platform username and password** and click **Sign in**. On TEST use helper **4**. You should see **Platform**. If needed open [Platform TEST](https://lensy-phone-test.onrender.com/platform). Never sign into Platform on the customer's PC.
3. Scroll down and check the list first. If the shop exists, stop and check its details. Otherwise return to **Create store**.

| Box | What you enter |
|---|---|
| Store name | A clear name including the branch. For practice use a made-up name. |
| Owner name, phone, email | The contact details. The email field is for contact only. |
| Plan | **standard** is selected. **standard** and **pro** give 365 days. The 14-day **trial** is too short for live setup, which needs more than 30 days left. |
| Store admin username | Choose a new, unique login for this owner. Use simple lowercase English letters and digits. |
| Store admin password | Set a long unique online password. Save it securely before clicking. Give it privately to this owner only. |
| Make this first admin the shop owner | **Tick this box.** It starts empty. This gives the owner the right to activate the PC. |

4. Click **Create store** once. Wait for **Owner login ready**. Record the **Shop ID** exactly, including all dashes. Find the same ID in the list and check **Owner assigned**, the plan and expiry.
5. If you see only **Admin login ready**, an error or no clear result, **do not submit again**. A shop may already exist. Keep its name, ID and error for [support](ONBOARDING.md#create-a-new-shop). Sign out and close the private window.

### 3. On the owner’s phone, test the new login

1. Open the phone link. Enter the **Store admin username** and **Store admin password** you just created. Tap **Sign in**. Check the shop name above the search box. Always match the full ID in step 4. Swipe along the bottom menu to find **History**. An empty list is normal for a new shop.
2. Save the link as a bookmark. Have the owner keep the password safely for their phone, PC setup and recovery. If login fails, check the site, spelling and capital letters. **A PIN only unlocks the installed register.** The numbered helpers cannot show a new owner’s password.

### 4. At the counter, install and activate once

1. Connect the PC to the internet. Sign in to the Windows account the shop will use every day. Check the clock and connect the printer.
2. In **Chrome** click the profile picture at the top right → **Add Chrome profile**. Name it after the shop and branch. Use a normal window in this new profile. [Chrome profile help](https://support.google.com/chrome/answer/2364824?hl=en)
3. Open the **register link**. Click the install icon near the address, or use **⋮ → Cast, save, and share → Install page as app**. Confirm **Install**. On the shop PC look for **ST💫R Optics Register**. During TEST practice look for **LensyPOS Register TEST**. Open the installed window. Pin its icon to the taskbar. [Chrome installation help](https://support.google.com/chrome/answer/9658361?hl=en)

   On a **new** PC, “Register setup required” and “This profile has no shop data” are expected. If this PC has sold before, stop and check the Chrome profile. Do not start a second setup.

4. Click **Set up or restore → Action → Set up this shop**. The owner enters the same online username and password used on the phone.
5. Confirm all previous checkouts are finished. Explain that sales will now happen on this PC, the phone will show sales read-only and staff will use PINs. Tick that warning and click **Continue**.
6. **Pause here.** Compare the username and full **Shop ID** with step 2. If either differs, click **Cancel**. If both match, click **Continue**. This switches the shop to register mode. Accept the download and stay online.
7. Check the name and invoice count. A brand-new shop should have zero invoices. Let the owner privately enter a new **6–32 digit PIN** twice using digits 0–9. Avoid repeated or consecutive digits. Click **Install shop data**.
8. After reload, choose the owner’s name, enter the PIN and click **Unlock**. Check the shop. If interrupted, reopen the same shortcut online within 24 hours. Use **Finish register setup** if shown. Stop if storage protection fails or the shop is wrong.
9. Refresh the owner’s phone. Check for the read-only banner. The owner can still check synced sales from **History**.

### 5. Make the PC ready to sell

- **Receipts** — Open **Settings**. Fill in **Shop Name**, **Address**, **Phone**, **Currency** and **Country Code**. Check the idle lock time. Click **Save Settings** and wait for **Saved**.
- **Backups** — In File Explorer create a private folder for this shop. In **Settings → Shift backups → Choose backup folder**, select it and allow access. Then open the sync message at the top → **Saved on this PC → Download backup**. Confirm and press **Ctrl + J** to find the new `.json` file. Manual copies normally go to Downloads. Keep a protected second copy off the PC.
- **Stock** — Open **Inventory → Products → + New Product**. Enter the product name, category, sale price, cost and actual starting quantity. Click **Save**. Check the quantity. For TEST only, use one **Frame** named `Demo Blue`, price **100**, stock **5**.

**If there’s a cashier**

1. As owner open **Staff → Access Control → Edit access for → Position → Seller**. A new Seller starts with no permissions.
2. Tick **view** and **create** for **New Sale**. For **Customers**, tick **view** and allow **create** if they add customers. Wait for **Saved**.
3. Open **Staff → Employees → + Add Staff**. Enter a unique username, full name and personal PIN of 4–32 digits. Choose **Seller** and **Save**. Check **Active**.
4. Click **Lock** and let them try their own name and PIN. Have them lock the PC again. The owner can then unlock it to finish setup.

### 6. Practice on TEST before the visit

**Already installed on your PC?** Skip setup. Use shortcut **1**, unlock as owner and use **2** for the phone. Add the step 5 frame only if it is missing. If you already sold one, note the current quantity and expect one less after this sale.

1. Choose **↺ New Sale → Glasses**. Enter an invented name → **Continue with Customer**. In **Frame**, choose `Demo Blue` once with status **New**. Give the two eyes different test values. Set **Total Price** to **100**.
2. Online, click **Phone QR** beside **Rx paper photo**. Scan with the phone camera, open the link, photograph blank paper and tap **Send photo**. Check the preview on the PC and click **Attach**. Use a fresh code for **Frame photo**.
3. Disconnect only the test PC. Choose **Cash**, change the amount to **40**, check **60** remains and click **Finish Checkout** once. Write down the invoice number. **Print** on A4, portrait, 100%. Check the shop and lab copies. RIGHT must match R/OD and LEFT must match L/OS.
4. Close and reopen the app offline. Unlock and find the same invoice in **History**. Expect one sale, one payment and stock **4**. Reconnect, leave it open and wait for **Synced** and zero pending photos. On the phone refresh **History → All Time**, find that number and compare both photos and the amounts. Never repeat checkout to force a sync.
5. Download a backup. Restart Windows when safe. Open the same shortcut, unlock and recheck the sale. Make sure there is no storage warning.
6. At the planned shift close choose **Close the shift**. Check the date, count cash, enter the actual amount and confirm once. Verify a new file in the chosen folder. Check Downloads if missing.
7. With support, install a second empty TEST app in a **separate** Chrome profile. Go offline. Choose **Set up or restore → Restore a backup offline** and select the backup. Set a new PIN and compare the invoice and payment. [Stop at this point](ONBOARDING.md#restore-a-verified-file-to-a-spare-or-replacement-pc). Never reconnect the practice copy.

### 7. Before you leave the real shop

Only after live approval, repeat steps 2–5 with real details. Supervise the first genuine sale and check the receipt, stock, phone and backup together. Keep made-up sales out of real accounts.

- [ ] The owner can open the shortcut, unlock, start a **New Sale** and **Lock** the PC.
- [ ] They can sign in on the phone with the online password and find a receipt.
- [ ] They know where backups go and who checks the file after each shift.
- [ ] They have the phone link, shop ID, renewal date and your support number. Keep passwords and PINs off this sheet.
- [ ] Agree when to check the first shift together and review sync and backups daily for the first two weeks.

**If setup appears again or a sale is missing**, stop. Keep the original Windows account, Chrome profile, shortcut and data. Never clear browser data or choose Replace or Restore as a quick fix. [Problems and recovery](ONBOARDING.md#troubleshooting) · [Corrections and deletion](ONBOARDING.md#corrections-and-deletion)

<a id="arabic" name="arabic"></a>

<div dir="rtl" lang="ar">

## العربية

**اتدرّب على نسخة TEST ببيانات وهمية فقط.** قبل تركيب الكاشير لمحل حقيقي انتظر [اكتمال تجهيز النسخة الفعلية](RELEASE_034.md) والموافقة على أول تشغيل. المحل التجريبي يظل في بيئة التجربة.

أنت تنشئ المحل مرة واحدة من **جهازك**. صاحب المحل يتابع المبيعات من **موبايله**. البيع يتم من **كمبيوتر واحد في المحل**. لا تحتاج لإنشاء موقع أو قاعدة بيانات لكل محل.

| أين أنت الآن؟ | بماذا تدخل؟ |
|---|---|
| على جهازك لإنشاء المحل | حساب **المنصة** الخاص بك وحدك |
| على موبايل المالك وعند تفعيل الكاشير أول مرة | **اسم المستخدم وكلمة مرور الموقع** اللذان تختارهما للمالك في الخطوة ٢ |
| على الكاشير كل يوم بعد التثبيت | يختار كل شخص اسمه ويدخل **رقمه السري PIN** |

### ١. ابدأ من المكان المناسب

- **لو حابب تشوف الشاشات فقط**، افتح جهازك الذي استخدمناه للتجربة. اضغط **Windows + E** لفتح مستكشف الملفات. اضغط على شريط العنوان بالأعلى، والصق `%LOCALAPPDATA%\LensyPOS\Test Register` ثم اضغط **Enter**. افتح الملف **4 - Show platform login** بنقرتين لتعرف بيانات دخولك أنت للمنصة. بعد الانتهاء اضغط **Enter** لإغلاق نافذة البيانات.
- **لو عايز تشوف فاتورتك السابقة**، افتح الملف **2 - Show test login**. استخدم اسم المستخدم وكلمة المرور الظاهرين فيه على [موقع الموبايل التجريبي](https://lensy-phone-test.onrender.com/login). افتح **السجل** واختر **كل الوقت**. الملف رقم **1** يفتح الكاشير الموجود عندك، ورقم **5** يخص محل تدريب آخر. احتفظ بهذه الملفات والحسابات على جهازك.
- **لو عايز تشوف مثال الخطوة ٦ جاهز**، افتح الملف **7 - Show first shop practice login**. افتح [موقع الموبايل التجريبي](https://lensy-phone-test.onrender.com/login) في نافذة خاصة جديدة وسجّل الدخول ببيانات الملف. تأكد أن اسم المحل يبدأ بـ **Lensy Practice**. افتح **السجل** ثم **كل الوقت** ثم الفاتورة **000001**. ستجد **الإجمالي ١٠٠ والمدفوع ٤٠ والباقي ٦٠** وصورتين للتجربة. هذا المحل رجع لوضع الأونلاين. اتركه منفصلًا عن الكاشير المثبّت عندك.
- **لو عايز تتدرّب على محل جديد**، اتبع الخطوات من ٢ إلى ٧ ببيانات وهمية. استخدم [موقع الموبايل التجريبي](https://lensy-phone-test.onrender.com/login) و[رابط الكاشير التجريبي](https://lensy-register-test.onrender.com/). تأكد من ظهور **TEST ONLY**. استخدم ملفًا شخصيًا جديدًا في كروم واترك الكاشير الموجود عندك كما هو.
- **عند التركيب الحقيقي لاحقًا**، راجع مع مسؤول تجهيز النسخة الفعلية [حسابك على المنصة](ONBOARDING.md#first-platform-login) ورابط الموبايل ورابط الكاشير الدائم. اكتب الرابطين في ورقة تسليم خاصة بالمحل. يجب ألا تظهر كلمة TEST. [الموقع الحالي](https://lensy-web.onrender.com/) يعمل أونلاين. **إذا كان ينقصك رابط أو حساب، توقّف هنا.** لو المحل موجود بالفعل، اتبع [خطوات نقل المحل](ONBOARDING.md#prepare-an-existing-shop).

### ٢. على جهازك أنت، أنشئ المحل

1. اسأل صاحب المحل عن اسم المحل والفرع، وبيانات التواصل، والعنوان ورقم الهاتف على الإيصال، والعملة، وكميات البضاعة، ومن سيستخدم الكاشير.
2. افتح نافذة خاصة في متصفح Zen بالضغط على **Ctrl + Shift + P**. افتح موقع الموبايل. اكتب **اسم المستخدم وكلمة المرور الخاصين بك أنت لإدارة المنصة** واضغط **تسجيل الدخول**. في التجربة استخدم الملف رقم **4**. ستظهر صفحة **المنصة**. عند الحاجة افتح [المنصة التجريبية](https://lensy-phone-test.onrender.com/platform) بعد الدخول. احتفظ بحساب المنصة بعيدًا عن جهاز العميل.
3. انزل إلى قائمة المحلات أولًا. لو المحل موجود، توقّف وراجع بياناته. لو المحل جديد، ارجع إلى **إنشاء متجر**.

| الخانة | ماذا تكتب أو تختار؟ |
|---|---|
| اسم المتجر | اسم واضح مع الفرع. استخدم اسمًا وهميًا للتدريب. |
| اسم المالك، هاتف المالك، بريد المالك | بيانات التواصل. البريد هنا للتواصل فقط. |
| الخطة | الاختيار الأول هو **قياسي**. **قياسي** و**احترافي** مدتهما ٣٦٥ يومًا. **تجريبي** مدته ١٤ يومًا فقط. التركيب الفعلي يحتاج إلى أكثر من ٣٠ يومًا متبقية. |
| اسم مستخدم مدير المتجر | اختر اسم دخول جديدًا لهذا المالك وحده، بحروف إنجليزية صغيرة وأرقام. |
| كلمة مرور مدير المتجر | اختر كلمة مرور طويلة ومختلفة. احفظها بأمان قبل الضغط على الزر وسلّمها للمالك وحده بطريقة خاصة. |
| تعيين هذا المدير الأول مالكًا للمتجر | **ضع علامة صح بنفسك.** المربع يكون فارغًا في البداية. هذه الخطوة تتيح للمالك تفعيل الكاشير. |

4. اضغط **إنشاء متجر** مرة واحدة. انتظر رسالة **حساب المالك جاهز**. انسخ **معرّف المتجر** كاملًا بالشرطات. ابحث عن نفس المعرّف في القائمة وتأكد من ظهور **تم تعيين المالك** وراجع الخطة وتاريخ الانتهاء.
5. لو ظهر **حساب المدير جاهز** فقط، أو ظهرت رسالة خطأ، أو لم تعرف النتيجة، **لا تضغط إنشاء مرة ثانية**. قد يكون المحل اتسجّل بالفعل. احتفظ بالاسم والمعرّف ورسالة الخطأ [للمراجعة](ONBOARDING.md#create-a-new-shop). سجّل الخروج وأغلق النافذة الخاصة.

### ٣. على موبايل صاحب المحل، جرّب الحساب الجديد

1. افتح رابط الموبايل. اكتب **اسم مستخدم مدير المتجر** و**كلمة مرور مدير المتجر** اللذين اخترتهما حالًا. اضغط **تسجيل الدخول**. راجع اسم المحل فوق مربع البحث. طابق المعرّف كاملًا في الخطوة ٤ دائمًا. حرّك الشريط أسفل الشاشة يمينًا أو يسارًا حتى تجد **السجل**. طبيعي أن يكون فارغًا في البداية.
2. احفظ الرابط في المفضلة. خلّي المالك يحتفظ بكلمة مرور الموقع للموبايل ولإعداد الكاشير واستعادة البيانات. لو الدخول فشل، راجع الرابط وكتابة الحروف الكبيرة والصغيرة. **الرقم السري PIN يفتح الكاشير المثبّت فقط.** الملفات المرقّمة على جهازك لا تعرض كلمة مرور المالك الجديد.

### ٤. على كمبيوتر المحل، ثبّت الكاشير وفعّله مرة واحدة

1. وصّل الكمبيوتر بالإنترنت. ادخل بحساب ويندوز الذي سيستخدمه المحل كل يوم. تأكد من الوقت والتاريخ ووصّل الطابعة.
2. افتح **Google Chrome**. اضغط على صورة الملف الشخصي بالأعلى ثم **إضافة ملف شخصي في Chrome**. سمّه باسم المحل والفرع. افتح نافذة عادية بهذا الملف. لا تستخدم التصفّح المتخفي. [شرح ملفات كروم](https://support.google.com/chrome/answer/2364824?hl=ar)
3. افتح **رابط الكاشير**. اضغط علامة التثبيت بجوار العنوان. إذا لم تظهر، افتح قائمة **⋮** ثم قسم البث والحفظ والمشاركة، واختر **تثبيت الصفحة كتطبيق**. اضغط **تثبيت**. على جهاز المحل شوف اسم **ST💫R Optics Register**. في التدريب شوف **LensyPOS Register TEST**. افتح التطبيق في نافذته الخاصة وثبّت أيقونته على شريط المهام. [شرح التثبيت في كروم](https://support.google.com/chrome/answer/9658361?hl=ar)

   في أول مرة على **جهاز جديد** طبيعي تشوف «يلزم إعداد جهاز الكاشير» و«لا توجد بيانات للمحل في هذا الملف». لو الجهاز اشتغل قبل كده، توقّف وراجع ملف كروم. ما تفعّلش من جديد.

4. اضغط **الإعداد أو الاستعادة**. من **الإجراء** اختر **إعداد هذا المحل**. خلّي المالك يكتب نفس اسم المستخدم وكلمة مرور الموقع اللذين جرّبهما على الموبايل.
5. تأكد أن جميع عمليات البيع السابقة انتهت. وضّح للمالك أن البيع سيكون على هذا الكمبيوتر، والمبيعات على الموبايل للعرض فقط، وكل موظف سيدخل برقمه السري. ضع علامة صح أمام التنبيه ثم اضغط **متابعة**.
6. **توقّف لحظة.** طابق اسم المستخدم و**معرّف المتجر** كاملًا مع الخطوة ٢. لو فيه اختلاف، اضغط **إلغاء**. لو البيانات صحيحة، اضغط **متابعة**. الآن يتحوّل المحل إلى وضع الكاشير. وافق على تنزيل البيانات واترك الإنترنت متصلًا.
7. راجع اسم المحل وعدد الفواتير. المحل الجديد تمامًا يبدأ بصفر فواتير. خلّي المالك يكتب بعيدًا عن الآخرين **رقمًا سريًا من ٦ إلى ٣٢ رقمًا** مرتين. يستخدم الأرقام الإنجليزية من 0 إلى 9 ويتجنّب الأرقام المكررة أو المتتالية. اضغط **تثبيت بيانات المحل**.
8. بعد إعادة الفتح، اختر اسم المالك، واكتب الرقم السري واضغط **فتح**. راجع اسم المحل. إذا انقطع الإعداد ارجع لنفس الأيقونة مع الإنترنت خلال ٢٤ ساعة. اضغط **إكمال إعداد الكاشير** إذا ظهر. لو فشلت حماية التخزين أو ظهر محل آخر توقّف عن البيع.
9. حدّث صفحة الموبايل عند المالك. تأكد من ظهور شريط يوضّح أن المبيعات للعرض فقط. بعد المزامنة يقدر المالك يراجع المبيعات من **السجل**.

### ٥. جهّز الكاشير للبيع

- **الإيصال** — افتح **الإعدادات**. أدخل **اسم المتجر** و**العنوان** و**الهاتف** و**العملة** و**كود الدولة**. راجع مدة القفل التلقائي. اضغط **حفظ الإعدادات** وانتظر **تم الحفظ**.
- **النسخة الاحتياطية** — أنشئ مجلدًا خاصًا بالمحل في مستكشف الملفات. في **الإعدادات** ابحث عن **النسخ الاحتياطية عند إقفال الوردية**. اضغط **اختر مجلد النسخ الاحتياطي** وحدّد المجلد واسمح بالوصول إليه. اضغط حالة المزامنة أعلى التطبيق ثم من **محفوظ على هذا الجهاز** اختر **تنزيل نسخة احتياطية**. أكّد واضغط **Ctrl + J** للعثور على ملف `.json` الجديد. النسخة اليدوية تذهب عادةً إلى التنزيلات. احتفظ بنسخة ثانية في مكان آمن خارج الجهاز.
- **البضاعة** — افتح **المخزون** ثم **المنتجات** ثم **+ منتج جديد**. اكتب الاسم واختر النوع وأدخل سعر البيع والتكلفة والمخزون الأولي الفعلي. اضغط **حفظ** وراجع الكمية. للتجربة فقط أضف **إطار** اسمه `Demo Blue`، سعره **١٠٠** والكمية **٥**.

**لو فيه موظف هيبيع في المحل**

1. بحساب المالك افتح **الموظفون** ثم **التحكم في الصلاحيات**. عند **تعديل صلاحيات** اختر **المنصب** ثم **Seller**. في البداية هذا المنصب بلا صلاحيات.
2. فعّل **عرض** و**إضافة** في **بيع جديد**. في **العملاء** فعّل **عرض** واسمح له بـ**إضافة** إذا كان سيسجّل عملاء جدد. انتظر **تم الحفظ**.
3. ارجع إلى تبويب **الموظفون** واضغط **+ إضافة موظف**. اكتب اسم مستخدم منفصلًا والاسم الكامل ورقمًا سريًا شخصيًا من ٤ إلى ٣٢ رقمًا. اختر **Seller** ثم **حفظ**. تأكد أنه **نشط**.
4. اضغط **قفل** وخلّيه يجرّب اسمه ورقمه بنفسه. بعدها يقفل الموظف الشاشة ويدخل المالك باسمه ليكمل الإعداد.

### ٦. تدرّب على TEST قبل الزيارة

**الكاشير مثبّت على جهازك بالفعل؟** لا تعيد الإعداد. افتح الاختصار رقم **1** وادخل باسم المالك. استخدم بيانات الملف رقم **2** على الموبايل. أضف إطار الخطوة ٥ إذا لم يكن موجودًا. لو سبق وبعت منه، سجّل الكمية الحالية وتأكد أنها تقل بمقدار واحد بعد البيع.

1. اضغط **بيع جديد** ثم **نظارات طبية**. اكتب اسمًا وهميًا واضغط **استمر مع العميل**. في **إطار** اختر `Demo Blue` مرة واحدة وحالته **جديد**. اكتب قياسات تجريبية مختلفة للعينين. اجعل **السعر الإجمالي ١٠٠**.
2. والإنترنت متصل، اضغط **رمز الهاتف** بجوار **صورة الروشتة**. امسح الكود بكاميرا الموبايل، افتح الرابط، صوّر ورقة بيضاء واضغط **إرسال الصورة**. راجعها على الكمبيوتر واضغط **إرفاق**. استخدم كودًا جديدًا عند **صورة الفريم**.
3. افصل الإنترنت عن كمبيوتر التجربة فقط. اختر **كاش** وغيّر المبلغ إلى **٤٠**. تأكد أن الباقي **٦٠** واضغط **إنهاء الطلب** مرة واحدة. سجّل رقم الفاتورة. اضغط **طباعة** واختر A4 بالطول وحجم ١٠٠٪. في نسختي المحل والمعمل تأكد أن قياسات اليمين R/OD تحت RIGHT واليسار L/OS تحت LEFT.
4. اقفل التطبيق وافتحه والإنترنت مفصول. افتحه بالرقم السري وراجع **السجل**. المفروض تلاقي فاتورة واحدة ودفعة واحدة والكمية المتبقية **٤**. وصّل الإنترنت واترك التطبيق مفتوحًا حتى تظهر **تمت المزامنة** ولا تتبقى صور معلّقة. حدّث صفحة الموبايل وافتح **السجل** ثم **كل الوقت** وابحث برقم الفاتورة. طابق الصورتين والمبالغ. لا تسجّل البيع مرة أخرى لو تأخر ظهوره.
5. نزّل نسخة احتياطية. أعد تشغيل ويندوز في وقت مناسب. افتح نفس الأيقونة وراجع الفاتورة وتأكد من عدم وجود تحذير تخزين.
6. في نهاية الوردية اختر **إقفال الوردية**. راجع التاريخ وعُدّ النقدية واكتب المبلغ الموجود فعليًا وأكّد مرة واحدة. تأكد من وجود ملف جديد في المجلد المختار، وراجع التنزيلات إذا لم تجده.
7. مع الدعم، ثبّت نسخة TEST فارغة في ملف شخصي **منفصل** في كروم. افصل الإنترنت. اختر **الإعداد أو الاستعادة** ثم **استعادة نسخة احتياطية بدون إنترنت** وحدّد ملف النسخة. اختر رقمًا سريًا جديدًا وطابق الفاتورة والدفعة. [توقّف عند هذه الخطوة](ONBOARDING.md#restore-a-verified-file-to-a-spare-or-replacement-pc). لا تربط نسخة التدريب بالمحل مرة أخرى.

### ٧. قبل ما تسيب المحل الحقيقي

بعد الموافقة على تشغيل النسخة الفعلية فقط، كرّر الخطوات من ٢ إلى ٥ بالبيانات الحقيقية. تابع أول بيعة حقيقية مع المالك وراجع الإيصال والمخزون والموبايل والنسخة الاحتياطية. لا تدخل فواتير وهمية في حساب المحل الحقيقي.

- [ ] المالك يعرف يفتح الأيقونة ويدخل برقمه ويبدأ **بيع جديد** ويضغط **قفل**.
- [ ] يقدر يدخل من الموبايل بكلمة مرور الموقع ويلاقي الفاتورة.
- [ ] يعرف مكان النسخ الاحتياطية ومَن سيراجع الملف بعد كل وردية.
- [ ] معاه رابط الموبايل ومعرّف المتجر وموعد التجديد ورقمك للدعم. لا تكتب كلمات المرور أو الأرقام السرية على ورقة التسليم.
- [ ] اتفقتما على مراجعة أول إقفال وردية معًا، ومتابعة المزامنة والنسخ يوميًا أول أسبوعين.

**لو ظهرت شاشة الإعداد من جديد أو اختفت فاتورة، توقّف.** ارجع لنفس حساب ويندوز وملف كروم والأيقونة. لا تمسح بيانات المتصفح ولا تختَر الاستبدال أو الاستعادة لحل سريع. [حل المشاكل](ONBOARDING.md#troubleshooting) · [التصحيح والحذف](ONBOARDING.md#corrections-and-deletion)

</div>
