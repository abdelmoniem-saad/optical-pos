# LensyPOS register guide

**Test build.** Continue using the existing shop system until the owner and
support have rehearsed setup and recovery on a separate test shop.

## The shop PC

Use the installed Chrome app from the same Windows account and Chrome profile
every time. The permanent address is the web address used to install it.
Chrome keeps a different local database for each address and profile. If an
existing shop suddenly shows **Register setup required**, check the address
and profile first. Stop and contact support before setting it up again.
Never clear site data or uninstall the app to solve a problem.

## Addresses and moving the register

Keep [the existing website](https://lensy-web.onrender.com/) for the owner
and phone photos. The shop PC needs its own stable HTTPS address. Choose it
before first installation. Moving the hosting while keeping the same address
is simpler. A new hostname gives Chrome a separate local database.

For a change after trading starts, finish orders and close the shift on the
old PC. Resolve holds and check that waiting sales, pending photos and photos
set aside are all clear. Verify a fresh backup and keep the old profile.
With support, install the new address, restore and reconnect, then compare
the last invoice, payments, balances, stock and photos. Use only one register
for sales. Keep the original copy until verification is complete.

## First installation

1. Back up the existing online shop, finish all checkouts, and make sure the
   old web app has sent every waiting sale. Choose a time after closing.
2. Install the approved register address in a dedicated Chrome profile and
   open it from the installed shortcut. Choose **Set up or restore** and
   **Set up this shop**. The owner signs in with the website account.
3. Check the account and shop id carefully. Confirming changes the shop to
   register mode. The phone becomes read-only for trading and staff use PC
   PINs. Complete the download within 24 hours. If interrupted, reopen the
   same profile and retry the same action. If the app says **Finish register
   setup**, connect to the internet and choose that button.
4. Set a new owner PIN with at least six digits. Set the other PINs now or
   later in Staff. Admins need at least six digits, other staff at least four.
   Keep the cloud password separate from the PIN.
5. Sign in, check stock, the next invoice number and outstanding balances,
   and download the first backup. Check that the owner phone receives a
   test sale before opening for trade.

## Every shift

- Open **Saved on this PC** for the queue, last contact and backup controls.
  Sales stay on the PC until the server confirms them. A long queue or a
  blocked item needs attention. Check the connection and choose **Sync now**.
  If a hold remains, ask support before skipping anything.
- Closing a shift creates a backup. Check that the file actually arrived.
  The default is Downloads. In Settings an admin can choose a private folder.
  Chrome may ask for permission again. The selected folder keeps the newest
  30 daily files per shop. Downloads must be managed manually.
- If the shift closed but the backup failed, use **Download backup** in the
  queue panel. Do not close the same shift again.
- Copy the latest backup to a secure second location. **These JSON files
  contain readable customer records and photos.** Keep them private. Protect
  them like the PC itself. They contain neither PINs nor sign-in credentials.
  Daily backups keep unsent photos and recent uploaded thumbnails. The full
  archive includes older available thumbnails. Store original photos separately
  if you need them.

## Phone checks and photos

On the website, **Sync details and flags** shows the owner when the shop PC
last checked in, the queue it reported then and recent exceptions. The count
can change while the PC is offline. If a conflict or hold appears, check the
PC and contact support. Reserve **Revoke register** for loss or theft.

1. For an online PC, select **Phone QR** for the prescription or frame in
   the exam or order history. Scan the code on the phone. Each code allows
   one photo for 15 minutes. Anyone with the code can send it, so keep it
   private. The phone needs no shop login.
2. Take or choose a photo and check the preview. Select **Send photo**, then
   check the image at the PC and choose **Attach** or **Discard and retake**.
   Save the order as usual. For a second photo, use its own code.
3. Reopen the same slot as the same cashier to check for an interrupted
   delivery. If needed, request a new code. Without internet use the normal
   attachment button on the PC. A photo waiting for confirmation is a draft
   and does not appear in a backup.

## Recovery

- A backup can restore the PC while disconnected. Open the installed app,
  choose **Restore a backup offline**, select the latest trusted backup file
  and choose fresh PINs. A replacement PC needs the app installed first.
  The new records stay local until the owner reconnects. Work made after the
  last backup that never reached the server might be lost.
- When online, the owner opens **Saved on this PC → Owner recovery →
  Reconnect restored data**. Review any changed invoice numbers and match
  them to the receipts already given to customers.
- After a revocation or conflict on the genuine PC, choose **Reclaim this
  register**. If unknown operations are reported, stop and contact support
  with the sequence number. Keep the PC data intact.
- Replacing a lost PC disables the old register. **Replace the old register**
  can leave sales behind. Confirm only after checking for pending work on the
  old PC. If it is still available use **Export unsynced changes** first.
  That export is for manual review. Use a backup file to restore data.
  Verify any export before typing `DISCARD`. Replacement also clears drafts.

## تذكير لموظفي المحل

- افتح التطبيق المثبت من نفس حساب ويندوز ونفس ملف كروم كل مرة. إذا ظهرت
  شاشة الإعداد فجأة، تحقق من العنوان والملف واتصل بالدعم. لا تمسح بيانات الموقع.
- افتح **محفوظ على هذا الجهاز** لمتابعة المبيعات التي تنتظر المزامنة.
  لا تتخطَّ أي عملية متوقفة قبل مراجعة الدعم.
- اختر **رمز الهاتف** للصورة المطلوبة وامسحه بكاميرا الهاتف. الرمز خاص
  بصورة واحدة لمدة ١٥ دقيقة. راجع الصورة على الجهاز ثم أرفقها واحفظ الطلب.
  إذا انقطع الإنترنت أرفق الصورة من جهاز المحل مباشرة.
- قبل تغيير عنوان الجهاز أتم المزامنة وتأكد من النسخة الاحتياطية. احتفظ
  بملف كروم القديم حتى يراجع الدعم الفواتير والأرصدة والمخزون والصور.
- بعد إقفال الوردية تأكد من وجود ملف النسخة الاحتياطية في التنزيلات أو
  المجلد المحدد. إذا فشل الحفظ نزّل نسخة يدويًا. لا تقفل الوردية مرة ثانية.
- النسخة تحتوي على بيانات العملاء وصورهم ويمكن قراءة محتواها. احفظها في
  مكان آمن وخذ نسخة ثانية خارج الجهاز.
- عند استعادة نسخة بدون إنترنت يختار المالك رقمًا سريًا جديدًا ثم يعيد
  ربط الجهاز عند عودة الإنترنت. راجع أرقام الفواتير التي تغيرت قبل المتابعة.
