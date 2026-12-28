# LensyPOS shop owner's guide

**Installing your first shop?** Follow the shorter [English walkthrough](FIRST_SHOP.md#english) or [دليل أول محل بالعربي](FIRST_SHOP.md#arabic). Keep this manual for transfers, staff changes, corrections, backups and closing a shop.

Use this guide to set up a shop, train the cashier, manage access and close a shop safely. The English button names match the app. Arabic names appear alongside the main controls. On a phone, swipe sideways along the bottom menu to see more tabs.

> **Release 034 is live. No real register was activated.** The [phone website](https://lensy-web.onrender.com/) loads sales history with signed-in photo access. Public signup is off. [ST💫R Optics Register](https://star-optics.onrender.com/) has a separate permanent address. Follow the [pilot checklist](PILOT.md) before using it in a shop. Keep practice data separate from the owner's real shop.

**Already have the test register installed?** Start with [Check the current shop](#check-the-current-shop). If you see the shop name and a list of people, setup has already happened. Keep that profile.

**First shop in five steps**

1. You create the shop, licence and first owner on **Platform**.
2. The owner tests the online login on the phone.
3. The owner installs and activates the register on one Windows PC, then creates a PIN.
4. Together you set up backups, receipt details, products and employee permissions.
5. Rehearse a sale with the internet disconnected. Confirm the printed receipt, the phone copy after reconnection and a recoverable backup before handover.

**What has been checked on TEST** — The installed register reopened in the right shop after an update. A fresh rehearsal with public signup off and private photos covered shop creation, first owner, cashier, two one-use uploads, offline checkout, shift close and sync. Restores matched before and after sync. The signed-in phone view showed the correct totals and two photos in Arabic and English. You can view that example using helper 7 below. It used simulated camera input.

**Still needed before handover** — On the actual equipment, check the phone camera, receipt printer, offline sale and restart, then check storage protection, backup folder access after restarting Windows and recovery from a real backup file. See the [handover checklist](#handover-checklist). Support can use the [release checklist](RELEASE_034.md) to prepare the live services. Keep real customer data off TEST.

| I want to… | Go to |
|---|---|
| Find the right website or password | [Addresses and logins](#addresses-and-logins) |
| Try the administrator and owner views on this PC | [Try the rehearsal shop](#try-the-rehearsal-shop) |
| Check a sale on my phone | [Check the current shop](#check-the-current-shop) |
| Create a shop and its first user | [Create a new shop](#create-a-new-shop) |
| Find the platform administrator account | [First platform login](#first-platform-login) |
| Move an existing web shop | [Prepare an existing shop](#prepare-an-existing-shop) |
| Set up the shop PC | [Install and activate](#install-and-activate) |
| Give an employee access | [Staff and PINs](#staff-and-pins) |
| Test an order, camera, printer or internet outage | [First sale rehearsal](#first-sale-rehearsal) |
| Test the printer and check eye values | [Check a printed prescription](#check-a-printed-prescription) |
| Finish the equipment checks | [Check after a Windows restart](#check-after-a-windows-restart) |
| Finish the day or find the backup | [Shifts and backups](#shifts-and-backups) |
| Fix a mistake or remove something | [Corrections and deletion](#corrections-and-deletion) |
| Change PC, change address or recover data | [Recovery and moves](#recovery-and-moves) |
| Renew, suspend or close a shop | [Subscriptions and closing a shop](#subscriptions-and-closing-a-shop) |
| Solve a problem | [Troubleshooting](#troubleshooting) |

## Addresses and logins

| Where | Who uses it | What to enter |
|---|---|---|
| [Phone TEST](https://lensy-phone-test.onrender.com/login) in a browser on a phone or PC | Owner checking the installed test register | The **online username and password** from **2 - Show test login**. |
| [Register TEST](https://lensy-register-test.onrender.com/) in a dedicated Windows Chrome profile | Shop owner during first installation | The **same online username and password**. Once installed, open **LensyPOS Register TEST** from its shortcut. |
| Installed register after setup | Owner or employee selling at the counter | Select your name and enter **your personal PIN**. This works offline. |
| A code beside a frame or prescription photo | Anyone holding that one-use code | Scan it with the phone camera. Sending one photo needs no account. |
| [Platform on TEST](https://lensy-phone-test.onrender.com/platform) | You as the software provider | **4 - Show platform login**. This account manages every test shop. Keep it private. |
| [History on TEST](https://lensy-phone-test.onrender.com/history) for the separate rehearsal shop | You practicing as the second owner | **5 - Show rehearsal owner login**. This shop has returned to online mode. |
| [Phone TEST](https://lensy-phone-test.onrender.com/login) for the worked example in [FIRST_SHOP.md](FIRST_SHOP.md) | You checking the partially paid sale | **7 - Show first shop practice login**. This shop has returned to online mode. |
| [Current live website](https://lensy-web.onrender.com/) | Existing online shops | Their normal live credentials. Keep test credentials and experiments on TEST. |
| [Live Platform](https://lensy-web.onrender.com/platform) | You on your own PC, in a private window | Existing production Platform login. The TEST helper does not work here. |
| [Owner phone](https://lensy-web.onrender.com/login) | Owner | The live shop username and online password. |
| [ST💫R Optics Register](https://star-optics.onrender.com/) | The owner's actual shop PC after approval | Install in a dedicated Chrome profile. Use the owner’s online login for setup and a personal PIN for daily access. |

**Find the private test password on this PC**

1. Open **File Explorer**, click the address bar, paste `%LOCALAPPDATA%\LensyPOS\Test Register` and press **Enter**. Use the Windows account used for installation.
2. Double-click **2 - Show test login**. On Phone TEST enter the two values labelled **Username** and **Password** exactly, including capital letters. The name on the PIN screen may be a display name.
3. Press **Enter** to close the private window. **3 - Scan to open Phone TEST.png** opens the website only. The QR generated inside an order sends a photo.
4. Keep the online password available for the owner's phone, setup and recovery. Picking or changing a PIN leaves that password unchanged. Never send either secret in a screenshot, message or support ticket.

## Try the rehearsal shop

**You can look around without creating anything.** The logins below are for TEST. Their private windows work under the Windows account used for setup. Close them with **Enter**. Anyone using that Windows account can open them, so keep this PC locked when unattended.

1. In **File Explorer**, paste `%LOCALAPPDATA%\LensyPOS\Test Register` into the address bar. Keep the installed register in its own Chrome profile.
2. **To see what you manage**, open **4 - Show platform login**. In Zen open a private window with **Ctrl+Shift+P** and go to [Phone TEST](https://lensy-phone-test.onrender.com/login). Type the username and online password shown. You should see **Platform / المنصة** and **Create store**. If needed, open [Platform](https://lensy-phone-test.onrender.com/platform) after signing in. Scroll to the store list. Find the name starting with **Lensy Rehearsal** and check **Owner assigned**. Leave its settings alone. Sign out and close the private window.
3. **To see what that owner sees**, open **5 - Show rehearsal owner login**. Use a fresh private window to sign in at the same website. Open **History → All Time**, find `000001` and open it. The test sale totals 100, with 60 cash and 40 card. The owner can trade online again, so there is no read-only banner. Sign out when done.
4. **To check your installed PC's order**, use **2 - Show test login** and follow [Check the current shop](#check-the-current-shop). This shop still uses its register and shows a read-only phone. Different shops can both have invoice `000001`. Check the shop name first.
5. **To see the worked example**, open **7 - Show first shop practice login**. In a new private window sign in to Phone TEST. Check the shop name above search starts with **Lensy Practice**. In **History → All Time** open `000001`. Expect a total of 100, a cash payment of 40, a balance of 60, **Demo Seller** and two plain test images. This shop returned to online mode after the drill.

For a fresh practice run, follow [Create a new shop](#create-a-new-shop) with fictional details and a unique username. A new owner's login is the one **you choose in the form**. Helpers 2, 4, 5 and 7 stay with their existing accounts. Use a new, separate Chrome profile for any new register. Never run **Replace**, **Take over** or **Restore** in the profile holding your existing test sale as part of practice.

## Check the current shop

1. Open [Sales History on Phone TEST](https://lensy-phone-test.onrender.com/history). If asked to sign in, use the online login above, then choose **History / السجل**. On the shop PC you can also open this site in Zen.
2. Check for **TEST ONLY** and the read-only banner. Choose **All Time**, clear the search, then type the invoice number with its leading zeros. The first rehearsal invoice was `000001`.
3. Tap the row to view payments, remaining balance, exams and photos. Compare with the installed register under **History**. One invoice should appear once.
4. Tap **Sync details and flags** at the top for the last server report. A disconnected PC may have newer sales. Check the PC itself before declaring a sale lost.
5. For another sale go to the installed app and choose **↺ New Sale / بيع جديد**. The last invoice can remain open for editing even after a restart. Pressing **Finish Checkout** on that screen updates it.

## Create a new shop

**You do this once as the platform administrator.** The person buying the software is the shop owner. Their cashier is a third role. A shop normally needs one shop record, one owner and one trading PC. Add employees inside that shop. The sites and database are shared across shops in the same environment.

1. First check the store list. If this business is already there, go to [Prepare an existing shop](#prepare-an-existing-shop). The current rehearsal shop already exists.
2. Sign in to the web portal with the separate platform account, then choose **Platform / المنصة**. On TEST the direct route is [Platform](https://lensy-phone-test.onrender.com/platform). **Platform access only** means the current account cannot do this. Sign out and use an authorized platform login. If you have never set one up, see [First platform login](#first-platform-login). A shop Admin role does not grant platform access.
3. In **Create store / إنشاء متجر**, complete the fields below.

| Field | What to put there |
|---|---|
| Store name | The shop's recognizable name, including the branch if needed. |
| Owner name, phone, email | Contact details. The email field alone does not create a sign-in. Use fictional contacts on TEST. |
| Plan | **trial** starts with 14 days. **standard** and **pro** start with 365 days. This form creates a licence. Billing is separate. |
| Store admin username | A unique online login for the owner, for example `sampleoptics_owner`. Avoid generic names already used by another shop. |
| Store admin password | A unique online password of at least six characters. Use a long password and give it to the owner privately. |
| Make this first admin the shop owner | **Check this for a new register shop.** It starts unchecked. Select it only if this login belongs to the person who should control setup and recovery. |

4. Press **Create store** once. Wait for **Owner login ready**. Record **Shop ID / معرّف المتجر**, including all dashes. The ID is also under the name in the shop list on Platform. Match the ID even if two branches have the same name. Check **Owner assigned**, plan and expiry. The shop still operates online until the owner activates the register.
5. If you see **Admin login ready** alone, **Owner required for register setup**, or a partial failure, stop. Record the shop name, ID if shown and the exact error. Have support check the existing shop, licence, roles, login and owner link. Repeating **Create store** can produce a second shop. A username collision can happen after the shop was saved.
6. In a different browser or profile, ask the owner to sign in themselves. Verify the correct shop and licence, then set up the PC. Never give them the platform login. No routine shop setup requires a new Render service, database project or SQL command.

## Prepare an existing shop

1. Keep the current store and its transaction history. Have the platform administrator verify which active online admin is the designated owner, especially if two admins exist. An owner contact name, position called Admin and designated owner are different things.
2. If no owner is assigned, the new-shop checkbox cannot fix an old shop. Have authorized support verify the store ID and user ID before using the existing vendor owner-assignment function. Changing the owner on an active register can revoke that register. Do not experiment on a live shop.
3. For a live transfer wait for a released register address, compatible server and approved cutover. Arrange an after-hours window. Finish sales, reconnect all old web sessions, resolve queued checkouts and have support verify a current backup of the online shop and photos.
4. Write down the last invoice, open balances, stock samples, pending lab jobs and active staff. Check each employee has a valid position. Resolve duplicate or unlinked accounts first.
5. Confirm the owner can sign in online. Explain that the phone will be read-only for sales and ordinary staff will use local PINs after activation. Agree who will hold the recovery password and backup copies.

## Install and activate

**For a new PC only.** If this PC used to show the shop and now asks for setup, first check the Windows account, Chrome profile, address and shortcut. Do not reinstall or clear anything. See [Recovery and moves](#recovery-and-moves).

1. **Owner and installer, online.** On the Windows shop PC open Chrome. Use the profile icon at the top right to add a dedicated shop profile. Give it a distinctive name, such as “Branch A Register TEST”. Keep it separate from everyday browsing and other shops. Never use a private window.
2. Open [Register TEST](https://lensy-register-test.onrender.com/) for training and check the yellow TEST banner. On the owner's PC after pilot approval use [ST💫R Optics Register](https://star-optics.onrender.com/). Stop if the live app says TEST.
3. Use the install icon in Chrome's address bar, or open Chrome's menu and look for **Install** or **Install page as app**. Open the installed shortcut in its own window. If the app says **Install and open this app in Chrome**, check the profile and shortcut.
4. Click **Set up or restore / الإعداد أو الاستعادة**. Under **Action**, select **Set up this shop / إعداد هذا المحل**. Use this only for the first register. A replacement or restore follows a different path.
5. Enter the owner's online username and password. Read the switch-to-register warning, then tick it only when every old checkout is finished and the backup is verified. Click **Continue**. If storage cannot be protected, stop and fix the issue before trading.
6. **Check the account and shop ID before agreeing.** Compare the entire ID with the one under the shop name on Platform. If either is wrong, cancel here. Confirming can change the shop to register mode and switch staff to local access. The download size prompt comes after the claim. Keep the same profile online until the download and installation finish.
7. Review the shop and invoice total. Choose and confirm a new personal owner PIN. Admins use 6–32 digits. Other staff use 4–32 digits. Avoid repeated or consecutive digits. You can set employee PINs later. Choose **Install shop data**.
8. After reload, select your name and enter the PIN. Look for the correct shop and check History, stock and open balances against your list. If interrupted, return to the same app and resume setup within 24 hours. If **Finish register setup** appears, connect and choose it. Ask support if the deadline has passed.
9. In **Settings / الإعدادات** enter the receipt name, phone, address, currency and country code. Review the idle lock time. Save the changes. Under **Shift backups** choose **Choose backup folder / اختر مجلد النسخ الاحتياطي**. Pick a private folder for this shop and grant access yourself.
10. Open **Saved on this PC / محفوظ على هذا الجهاز** at the top. Click **Download backup / تنزيل نسخة احتياطية** and check Downloads. If Chrome warns about storage, choose **Protect storage / حماية التخزين**. Close and reopen the app, unlock it and confirm the warning stays gone. Repeat after a Windows restart.

**Ready for training** means the owner can unlock the same shop again, view the expected stock and history, locate a new backup and sign in on the phone. Keep the permanent register shortcut clearly labelled. A licence or account error is never a reason to delete a Chrome profile.

## Staff and PINs

After activation, manage staff in the **installed register**. Ordinary employees use individual PINs on that PC. The owner keeps the online account.

### Add the first cashier

1. Sign in as owner. Open **Staff / الموظفون → Access Control / التحكم في الصلاحيات**. Under **Edit access for** choose **Position**. Select **Seller**, or enter a position name in **+ Add Position** and click **Add**.
2. A new **Seller** starts with no permissions. In the **New Sale** row, enable **View** and **Create**. View alone lets someone open the screen but cannot finish a sale. In **Customers**, grant **View** for lookup and **Create** if the cashier adds new customers. Grant **Edit** only where needed. Leave staff administration, refunds, voids and deletion off unless part of that person's job. Wait for **Saved**.
3. In **Staff → Employees**, click **+ Add Staff / + إضافة موظف**. Enter a distinct username, full name and PIN. Select the position and press **Save**. A person with no position cannot use the shop.
4. Check **Active** and the selected position. Use **Lock** on the top bar, choose the employee and let them enter their PIN privately. Check both what they can do and what should be hidden. Lock again and return to your own name.
5. To change one employee only, go to **Staff → Access Control → Edit access for → Employee**. Pick that person and review the exceptions. Position changes affect everyone assigned to it. Admin and Owner positions have full access.

### Change, reset or disable access

| Need | Exact action |
|---|---|
| Change your own PIN | Top bar → **Change PIN / تغيير الرقم السري**. The owner verifies their online password while connected. A regular employee enters the current PIN. Enter the new PIN twice and save. |
| Forgotten employee PIN | Authorized manager → **Staff → Employees** → find the username → **Reset PIN / إعادة تعيين الرقم السري**. The owner must handle administrator resets. |
| Owner locked out | Stop guessing. Wait out any lock timer. If you still have an authorized owner session, use **Change PIN** there. Otherwise contact support with the shop ID and last backup time. Keep the register profile intact. |
| Employee leaves | From another authorized account go to **Staff → Employees**, clear **Active** on the correct row and confirm. Verify **Inactive** and that the employee can no longer unlock. Past invoices retain the cashier's identity. |
| Only the owner's phone is available | **Phone → Staff → Employees → Switch off / إيقاف** → confirm. The request takes effect when the register next connects. Verify the inactive status on the PC before relying on it. |
| Employee returns | On the PC check the position and rights, select **Active**, confirm and reset the PIN privately. Use the original employee record. |
| Change the business owner | Arrange a planned transfer with the platform administrator. Back up and sync first. Changing a designated owner can disconnect the register. Changing a contact name alone leaves ownership unchanged. |

## Check a printed prescription

1. Before using a newly updated site, finish any open order and check that changes have synced. Close the old browser tabs or register windows, then reopen while online. Refresh again if an old version is still showing. Keep site data intact.
2. Test with **fictional data**. Enter different values for right and left. On the setup PC a ready-made layout sample is in **Test Register → 6 - A4 printer test.pdf**. Print the sample first, then print a new test order from the app to check the actual installed version.
3. Choose **A4**, **Portrait**, **100%** or **Actual size**. Turn off browser headers and footers. One order occupies the top half. Two batched orders share the sheet. The customer gets the top-right copy with the amounts, the shop keeps the top-left copy with the prescription, and the lab gets the strip underneath.
4. On both the shop and lab copies, compare each value under its heading against the original input. Check the signs as well as the digits. On the sample, **TEST-001** should read as follows.

| Input | Heading on both copies | SPH | CYL | AXIS |
|---|---|---:|---:|---:|
| R (OD) | RIGHT | -1.25 | -0.50 | 170 |
| L (OS) | LEFT | +0.75 | -0.25 | 85 |

5. Check both edges, the cut line, the invoice number and the final lab row. The first customer copy shows 100 due, 40 paid and 60 left. If anything is missing or reversed, stop using that printout. Check the original prescription, the version and the printer setup. **Never swap the saved measurements to compensate for a print problem.**

Earlier shop and lab printouts could show the two eyes under opposite headings. Review any existing slips against the original before use. A software update cannot change a paper slip or PDF already issued.

## First sale rehearsal

Do this on TEST before a real rollout. Have the PC, a phone, a blank sheet of paper and the intended printer available.

1. On the PC open **Inventory → Products → + New Product**. Create one fictional product with a known price and stock of 5. Save. Record the starting quantity.
2. Choose **New Sale / بيع جديد**. Use an invented customer, add one unit of the test product, and fill the required order fields. Write down the invoice number.
3. While both devices are online, select **Phone QR / رمز الهاتف** beside **Prescription** or **Frame photo**. Open the phone camera, scan the code, open the page, take or choose a harmless image and press **Send photo**. No login is needed for this one-use page. The code is valid for one photo for 15 minutes. Keep it private.
4. On the PC check the preview and choose **Attach**. Use **Discard and retake** if incorrect. Use a fresh code for the other slot. A preview alone is not a saved order. If offline, attach a file on the PC instead.
5. Disconnect **only the test PC** from the internet. Enter a partial test payment, check the balance, then press **Finish Checkout / إنهاء الطلب** once. For a total of 100 and a payment of 40 the balance should be 60. Record the receipt number.
6. Press **Print** and [check both eye headings](#check-a-printed-prescription), the shop details, totals, customer copy and lab information. Check the preview before printing. Close and reopen the register while offline, unlock with the PIN and find the invoice under **History**. Confirm a single invoice, a single payment, the correct balance and stock of 4. Download a backup while still offline.
7. Reconnect the PC. Keep the app open. A small queue normally starts syncing within 90 seconds. Reopening, signing in or reconnecting can send sooner. For an immediate attempt use **Saved on this PC → Sync now / مزامنة الآن**. Retry delays may apply.
8. Wait for **✓ Synced / تمت المزامنة**. A count of two can mean a product change and one sale. Photos have their own counter. Resolve any held, refused, skipped or set-aside entries. **Last sync** records confirmed changes. **Last contact** can be a check-in with no sale.
9. On the phone open **History**, refresh and search the invoice. Check the same amount, payment, balance and photos. A second copy or missing amount means stop and investigate. Never ring up the sale again to force it to appear.

## Check after a Windows restart

Plan this when nobody is selling and it is safe to restart the PC. Do it on the intended equipment before handing over a register.

1. Finish the [first sale rehearsal](#first-sale-rehearsal). Keep the invoice number. Check **✓ Synced**, the photo counter and the owner's phone. Finish or cancel any open drafts. Make a manual backup and check **Downloads**. The manual download goes there even when the app has a folder for automatic shift backups.
2. Check **Settings → Shift backups** for the chosen folder. Record the last file's date and time. Save your other work, close the app and restart Windows.
3. Use the same Windows account and the installed shortcut. Verify the shop name, PIN unlock, storage protection and last invoice. If you see setup, stop. If Chrome warns about storage, keep the backup and use **Protect storage** while online.
4. At the next planned test shift close, check the actual destination and timestamp of the **new** automatic backup in File Explorer. Check **Downloads** too. If Chrome lost folder access, reselect the folder under **Shift backups** and allow access. Keep the downloaded file. Never close the same shift twice to retry a backup.
5. Copy the newest file to separate protected storage. Rehearse [offline restore in a spare profile](#recovery-and-moves). Compare the last receipt and its payments. Expect thumbnails for synced photos and check the originals on the signed-in phone. Stop before reconnecting the spare.

## Shifts and backups

**At opening** launch the same installed app and unlock with your own PIN. Check the store name, date, time, licence, storage warning, last backup and sync queue. If the app unexpectedly asks to set up a shop, stop. Use **Lock** whenever the cashier changes.

**Before updating** finish the current transaction, download a backup and check pending changes. When online, use **Update available. Apply now / يتوفر تحديث. اضغط للتحديث الآن** in the app, then unlock and check the last invoice. If a phone shows an older version, refresh online, wait a few seconds and refresh again. Leave register site data alone.

### Close a shift

1. On the PC open **Close the shift / إقفال الوردية**. Select the correct business date. Compare receipts and refunds by payment method.
2. Count physical cash. Enter the amount actually counted, review the difference from expected cash and add a note for a discrepancy. Keep card and wallet payments separate.
3. Click **Close the shift**, allow the selected backup folder if prompted, review the confirmation and confirm once. A closed entry cannot be edited later.
4. Verify **Closed**, the saved variance and a new backup file with a current timestamp. If the backup failed, download a manual copy. Do not close the shift a second time to get the backup.
5. Reconnect when possible. Check **✓ Synced**, confirm the latest sale on the phone and keep a separate backup copy somewhere private away from the PC.

### Which file do I use?

Find manual exports in the top bar under **Saved on this PC** while signed in as an authorized admin. Confirm the privacy prompt. Open **File Explorer → Downloads** or the browser's downloads list to locate the file.

| Control | Output and purpose |
|---|---|
| **Download backup / تنزيل نسخة احتياطية** | A restorable `lensy-…json` file with records, pending changes, pending photos and recent uploaded thumbnails. |
| **Full archive / أرشيف كامل** | A restorable `lensy-archive-…json` file including older thumbnails still available. Already uploaded photos are stored as thumbnails in both types of backup. Arrange a separate export of the full-size photos if required. |
| **Export unsynced changes** | A `lensy-ops-…json` support file. It lacks the complete shop tables. A restore needs a backup or full archive. |
| **Settings → Shift backups → Choose backup folder** | Automatic shift files go here when Chrome has permission. The folder keeps the newest 30 matching daily files for that shop. If access lapses, check Downloads. Manage downloaded files separately. |

**These files contain readable private records.** Store them on protected storage. Keep an independent copy away from this computer. Two folders on the same PC cannot protect against losing that PC. Backups exclude online passwords, register credentials, PINs and unfinished drafts. Finish needed orders before copying.

**Check a backup** by verifying the file exists, the date makes sense, the size is nonzero and the copy can be read from the second location. Schedule a supervised restore in an empty spare profile without reconnecting it. Compare the last receipt, balances and stock before retiring older copies. Keep the last known-good copy until a newer one passes. Never commit a backup to GitHub.

## Corrections and deletion

**First identify what should change.** Check the shop, invoice or username. Make a backup before a major correction. Use the installed PC for changes to a register shop. If a button is missing, check the account, permissions and whether you are on the read-only phone.

| Situation | Where to go and what to do | What remains |
|---|---|---|
| Start a separate order | Finish or intentionally abandon the current draft. Choose **↺ New Sale** and check the fresh screen. | Previously saved invoices remain. Unsaved work can be lost. |
| Correct an invoice | **History → invoice → Edit**. Review the changes, save once and reopen the same invoice. For a payment reduction, record the required refund first. | Same invoice number. Check stock and payments. |
| Collect an outstanding amount | **History → invoice → + Add Payment**. Enter the amount and method, confirm once and check the new balance. | A new payment entry. |
| Return money but keep the sale open | **History → invoice → Refund / استرداد**. Choose the actual payment method and amount within the displayed limit. Confirm and check the ledger. | A refund entry. The remaining balance increases. |
| Cancel a completed sale | **History → invoice → Void / إلغاء**. Enter the reason. Check **Put the items back into stock** only for goods actually returned to sellable stock. Confirm **Void invoice / إلغاء الفاتورة** once. | The invoice stays marked **Voided** with its history. Check the recorded refunds, physical cash or payment provider and stock. Avoid refunding twice. |
| Remove an employee | **Staff → Employees → Active**. Follow [Staff and PINs](#staff-and-pins). | Access is disabled. The employee's past transactions remain attributable. |
| Remove a duplicate customer | **Customers** → find by phone and name → **Delete** on the correct row → confirm. A linked sale or prescription blocks deletion. | For a linked record correct the details or ask support. Preserve related invoices. |
| Remove a note | **Notes → correct note → Delete** if permitted. Check that the note is no longer needed first. | The note is removed. Mark it seen if you only need to acknowledge it. |
| Correct a product | **Inventory → Products** → find the item, edit it or adjust its quantity after a physical check. | Product history stays. There is no general hard-delete button for products here. |
| Remove a supplier | Verify there are no purchases or payments. **Suppliers → correct supplier → Delete**. Read the confirmation before agreeing. | Register mode rejects a supplier with purchases. The web warning can refer to removing shipments too. Stop if linked history is involved. |
| Wrong photo | Before saving, discard and retake. For a saved sale, have an authorized admin open the correct **History** photo slot and replace it. Verify the replacement after upload. | Replacement alone cannot guarantee erasure of earlier files or backup copies. |
| Remove a whole business | Follow [Subscriptions and closing a shop](#subscriptions-and-closing-a-shop). | No shop-wide delete button is available. |

**Never delete a Supabase Auth user, store row, storage folder or Chrome profile to fix a sale.** This may break access, records or recovery. **Platform → Orphaned images → Scan storage** is a maintenance tool for eligible online stores. It excludes register-mode stores. Its Delete button removes the listed files. Review a verified backup and the exact candidates before any cleanup.

## Recovery and moves

**Use one trading PC at a time.** Take the old PC out of service before reconnecting a replacement. A successful replacement can disable the original. Keep the original PC and backup files intact until the owner signs off.

| What happened | Choose this route |
|---|---|
| Normal restart or app update | Original shortcut → name → PIN. No setup. |
| Unexpected blank setup page | Stop. Check the Windows user, Chrome profile, installed address and original shortcut. An empty profile can be a different database. |
| Original PC works and you plan to move | Finish orders, sync, resolve exceptions, verify sales and photos online, then download a fresh backup and full archive. Use the steps below on the new PC. |
| Lost or stolen PC | Owner's phone → **Revoke register / إلغاء تفويض الجهاز** → confirm only for the lost PC. This blocks its server access. It cannot wipe a missing device. Contact support and arrange a replacement. |
| Genuine PC needs permission to reconnect | On the original PC, owner → **Saved on this PC → Owner recovery / استعادة البيانات للمالك → Reclaim this register** if offered. Confirm the device and shop with support first. Stop on unknown operations. |
| No usable backup | Ask support to verify the last server records before **Replace the old register / استبدال جهاز الكاشير القديم** on a new PC. Missing unsynced sales may be unrecoverable. Do not force a takeover to bypass a warning. |

### Restore a verified file to a spare or replacement PC

1. Use a fresh dedicated Chrome profile. Install the correct app at the approved address while online. Confirm the environment. Keep the original backup unchanged.
2. On the empty setup screen choose **Set up or restore → Restore a backup offline / استعادة نسخة احتياطية بدون إنترنت**. Select the trusted backup or full archive. Check the shop name, invoice count and date. A file named `lensy-ops-…` cannot restore the shop.
3. Review and confirm, set new PINs, finish installation and unlock. Compare the last invoice, payments, remaining balances, stock and pending photos. The copy has no online register credential. **For a practice restore stop here. Never reconnect this spare to the active shop.**
4. For a real replacement only, after retiring the previous till and checking unsent work, connect to the internet. Owner → **Saved on this PC → Owner recovery → Reconnect restored data / ربط البيانات المستعادة بالإنترنت**. Use the online owner account. Review any invoice renumbering against physical receipts. Keep a record of changes.
5. After sync, check the phone, test the printer, choose a backup folder again and save a fresh backup. Do not return the old till to use. If asked to type `DISCARD`, stop until support has checked the local work and your exports. That confirmation can replace records and clear drafts.

**Changing the register address** also requires planning. Keeping the same HTTPS address while changing hosting preserves the site's identity. A different hostname or Chrome profile opens separate local storage. Treat a new address as a move. Never use the live phone address as a shortcut for the register.

## Subscriptions and closing a shop

### Renew a licence

1. Use the correct **web portal → Platform** as the platform administrator. Scroll past the revenue report to the store list. Confirm the exact shop and plan.
2. Find the expiry date field beside that shop. Selecting a date sends the change immediately. Pick the last intended trading date, then refresh and verify it saved. Avoid experimenting on a live shop.
3. A revoked licence stays revoked when its expiry changes. An absent licence, wrong plan or revocation needs an authorized administrator to review. Do not create a second shop to fix it.
4. Connect the shop PC, run **Sync now** and confirm the licence warning or read-only state clears. A date change on the website cannot instantly reach an offline PC.

### Stop service without losing records

1. Agree the final business date and confirm who is authorized to request closure. Identify the exact shop and environment. For one departing employee, use **Staff → Employees → Active** instead.
2. Finish pending orders and refunds, close the last shift, resolve all held operations and photos, and compare the phone to the PC. Download a final backup and full archive. Save required reports, receipts and full-size photos separately. Verify an independent copy before proceeding.
3. Disable departing staff, lock the PC and sign out on shared phones. Have the platform administrator handle licence expiry or authorized suspension. Expiry controls access. It does not erase records. A disconnected PC may still have a valid local licence.
4. If the shop is returning to web-only operation, have support confirm zero unsent changes and photos on the PC, compare the last receipt and end register mode without forcing it. **Revoke register** alone will not convert the shop back to web sales. Keep the old register out of service. Sign in again online as the owner. Check the last invoice, cashier, payments and next invoice number before resuming sales. Register-only employees are switched off and their usernames gain a suffix. Their past invoices keep the employee link. Arrange new online logins and check permissions for returning staff. Their old PC PINs cannot sign them in online.
5. Keep records and backups private according to the agreed retention policy. Record who holds the archive and verify the owner can recover it. Remove an old device from service only after confirming the replacement or closure.

### When permanent deletion really is intended

There is **no supported Delete store or Reset shop button** in this build. For rehearsal, prefer a fresh synthetic test shop when you need a clean starting point. Do not clear browser data to reset the business.

- Confirm the request in writing with the authorized owner. Specify the store ID, environment, exact records, backups, photos and devices in scope. Resolve any required retention or export first.
- Ask authorized support for a shop-specific deletion plan and a dry run with counts. Include staff logins, links to inventory, orders, payments, files, device copies and backup retention. Check that shared users and other shops are excluded.
- Review the scope, recovery deadline and final approval separately. After execution, verify affected access and records, document any retained copies and check that unrelated shops still work.
- Deleting a Render site takes down the app for everyone using that site. Deleting a Supabase project affects every shop in that project. Neither is a single-shop deletion procedure.

## Troubleshooting

| Symptom | First safe action |
|---|---|
| Invalid login credentials on the website | Check the domain and **TEST ONLY** label. Use the online owner password, including letter case. Use **Show password** privately. A PC PIN works only on the register. |
| History shows an old error or `[object Object]` | Reload Phone TEST online, wait a few seconds and reload again. Open [History](https://lensy-phone-test.onrender.com/history), choose **All Time** and clear the search. On the new version use **Retry** and record the displayed code if it persists. |
| Missing invoice on phone | Find the invoice on the PC first. Check pending changes and photos, run **Sync now**, then refresh the phone. Check the correct shop, date range and search. Never create a duplicate to test sync. |
| PC shows a storage warning | Download a backup, use **Protect storage**, then reopen the same shortcut. If the warning persists, keep the profile and contact support before live use. |
| Photo never arrives | Check both connections. Return to the same order and slot as the same cashier. Look for a waiting preview before requesting another code. Attach from the PC if necessary. |
| Sync blocked, another register took over, or unknown operations | Stop making changes on the affected PC. Keep it intact. Save the backup and **Export unsynced changes**. Record the operation number. Do not skip, reclaim or force a takeover without review. |
| Missing tab or disabled button | Confirm the device and account. Swipe the phone's bottom bar. The phone is read-only for trading. On the register check position, View permission, Active status and licence. |
| A first shop was partly created | Record the displayed store ID and error. Check the existing record on **Platform**. Ask support to complete that shop. Do not resubmit the whole form. |
| Backup folder is empty | Check **Downloads**, then **Settings → Shift backups**. Choose the folder again if permission expired. Make a fresh manual backup. |
| Photos are blank or show **Photo unavailable / الصورة غير متاحة** | Confirm the register has finished photo uploads. On Phone TEST sign in as the owner of that shop, open **History** online and press **Retry**. Close and reopen the phone site. In Zen on Windows press **Ctrl+Shift+R** if the old site persists. Never clear register storage. A restored register can lack an older thumbnail. Check its full image on the owner's phone. |

**When asking for help** include TEST or live, the affected screen, approximate time, invoice number if needed, last successful sync and the displayed error code. Keep PINs, passwords, full backups, QR tickets, customer details and prescriptions out of messages.

## Handover checklist

- [ ] The owner can find both addresses and explain which password or PIN to use.
- [ ] One installed register opens from its own shortcut after restart, with storage protection active.
- [ ] The owner can add, limit and deactivate a cashier. Each employee uses an individual PIN.
- [ ] Stock, balances and the last invoice agree. The test receipt prints correctly.
- [ ] A real phone can send a harmless QR photo. One offline sale appears exactly once after reconnecting.
- [ ] The owner can locate the newest backup and the independent copy. A spare-profile restore has been rehearsed safely.
- [ ] Licence expiry, recovery contact and who may authorize shop closure are recorded privately.
- [ ] Before live use, support has approved the permanent address, private photo access, signup controls, server release, migration and rollback plan.

## First platform login

**Production already has a Platform administrator.** Open **optical-pos** in the Supabase dashboard. Go to **Table Editor → platform_admins** and match the authorized account's **auth_uid** with **Authentication → Users → ID**. The login page accepts the full login email. If it ends in `@lensypos.local`, the part before the @ also works as the username. Use the existing online password. Supabase does not show the password. If lost, arrange account recovery with the project administrator. Never create another administrator to work around a missing password.

**On this test PC, the platform account already exists.** Use [Try the rehearsal shop](#try-the-rehearsal-shop). Skip the database steps below. No customer needs the administrator login or access to Supabase or Render.

**Only for the person administering the LensyPOS installation.** Skip this section if your account already opens Platform. This is a one-time task per environment. Never make a customer, cashier, shop owner or register device a platform administrator.

1. Open the [Supabase dashboard](https://supabase.com/dashboard). For rehearsal, open **lensy-staging**. Check the project name before every action. TEST and live have separate accounts.
2. In that project, an authorized project administrator can open **SQL Editor → New query** and run this read-only check. It returns the number of platform administrators, without showing their details.

   ```sql
   select count(*) as platform_admin_count from public.platform_admins;
   ```

3. **If the number is greater than zero**, stop here. Use your existing private platform login. The project administrator can match the authorized account's `auth_uid` in **Table Editor → platform_admins** to its ID in **Authentication → Users**. Recover that login through the authorized account administrator if necessary. Do not delete or recreate it.
4. **Only for an environment with zero platform administrators**, the project administrator first provisions a dedicated vendor login in **Authentication → Users**. Verify the exact email and who controls it. The owner of this login will be able to administer all shops in that environment. Never use a shop's regular test login.
5. With explicit approval for that account, follow [the project's one-time platform setup](web/supabase/021_bootstrap_platform_admin.sql). The project must already have migration 021. In **SQL Editor** the authorized database administrator uses the `postgres` role to call `public.bootstrap_platform_admin` once with that verified login email. This step grants platform access. It refuses to run if a platform admin already exists. Never paste a password or key into the SQL editor.
6. Sign out of any shop session, sign in with that dedicated online login at the matching website, and open **Platform**. Confirm you can see **Create store**. Return to [Create a new shop](#create-a-new-shop).

For the shorter staff reference and Arabic reminders see [the register guide](web/OFFLINE.md). For technical deployment state see [HANDOFF.md](HANDOFF.md).
