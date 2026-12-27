# Offline register release and first pilot

**Status on 2026-12-27 — TEST only.** Use this checklist for the release engineer. For the installation visit, use [the English and Arabic walkthrough](FIRST_SHOP.md) and [the full manual](ONBOARDING.md). A working TEST register does not authorize a production release.

| Environment | Current scope |
|---|---|
| [Live website](https://lensy-web.onrender.com/) | Online checkout on schema 033. [PR #9](https://github.com/abdelmoniem-saad/optical-pos/pull/9) corrected both printed eye groups. No live offline register has been approved. |
| [Phone TEST](https://lensy-phone-test.onrender.com/) and [Register TEST](https://lensy-register-test.onrender.com/) | Both served `8eb33c1`, including the UI changes in `89694e5`. Phase 4 schema 034, private prescription storage, public signup disabled. Synthetic data only. |

Verified all 110 precached files against the local builds. A fresh staging shop passed the first-owner workflow, offline checkout, sync, private phone history and restore checks under the final signup and photo settings. See [the rehearsal record](HANDOFF.md#practice-shop-with-private-photos). Physical equipment checks and the rehearsal in the eventual production project are still outstanding.

## 1. Before a production change

- [ ] Complete the [equipment rehearsal](ONBOARDING.md#first-sale-rehearsal) and [Windows restart check](ONBOARDING.md#check-after-a-windows-restart). Confirm the camera, both printed prescription groups, payments, stock and backup destination on the actual hardware. Test an offline restart, a real file restore on a spare profile and reconnection of the original PC. Never connect the spare during a practice restore.
- [ ] Choose a stable register HTTPS origin under the vendor's control. Keep the phone on the existing website. Do not put the register at a path under that site. Record the DNS and hosting owner, recovery contact and the agreed support window.
- [ ] Start from current main. Keep the eye correction and its test when reconciling branches. Review and release the cloud backend changes first. Verify existing checkout recovery, History cashier joins, login routing and signed-in photo viewing. Preserve existing web checkout storage and cache keys.
- [ ] Review the [Phase 4 SQL](web/supabase/034_register_ingest.sql) and [contract](docs/offline-v2/034-contract.md) together. The early draft of 034 lacks the installation claim. Check the next free migration number, its stamp, client minimum versions and tests together. Run the [repository gates](HANDOFF.md#tests-all-must-be-green-before-a-pr) including PostgreSQL 16 CI and the schema fingerprint on the exact release candidate. A green receipt PR only covers schema 033.
- [ ] Agree a release window. Verify the selected Supabase project and both Render services. Back up the database and Storage objects separately and check restore access. Stop if the target, rollback build or recovery contact is uncertain.

## 2. Server and hosting sequence

1. After approval, release the compatible online viewer before changing any existing public photo bucket. Confirm a signed-in shop can open older and new images. Refresh old tabs. In the selected Supabase project, verify public signup is off and make `prescriptions` private. Retest signed-in reads, denial to another shop and denial to a public URL. Review any previously distributed links and cached copies. See [Storage access](https://supabase.com/docs/guides/storage/buckets/fundamentals) and [Auth settings](https://supabase.com/docs/guides/auth/general-configuration).
2. Apply the approved numbered migration once to the verified target. Keep all real shops online initially. Deploy the matching [function configuration](supabase/config.toml) and functions to that same project. Require JWT verification for `create-user` and `create-register`. Only `register-photo-drop` accepts a one-use ticket without a user login. Never use the repository's default project implicitly.
3. Build the web app and register separately. Both use the same project URL, public browser key and login domain. Keep server keys out of the builds. The production builds must have the TEST flag off. Use the existing web service for cloud mode, and a separate static site for register mode. Verify route rewrites, icons, service workers and offline assets for each origin. Retain the prior compatible builds.

| Setting | Web and phone | Register |
|---|---|---|
| `VITE_DATA_MODE` | `cloud` | `register` |
| `VITE_CLOUD_URL` | Not needed | Exact web origin |
| `VITE_REGISTER_ORIGIN` | Leave unset | Exact register origin, no path or trailing slash |
| Build from `web/` | `npm ci && npm run build` | `npm ci && npm run build:register` |
| Publish directory | `dist` | `dist-register` |

## 3. Read-only checks

Run the following in the intended project's **SQL Editor** as its authorized administrator. Both queries are read-only. Neither activates a device. Do not paste credentials into the editor.

### Environment

For Phase 4, expect the agreed schema number and all four checks true. A false or missing result needs investigation before setup. This checks the database, not the deployed function code, signup toggle or browser build.

```sql
with api as (
  select
    to_regprocedure('public._register_claim(uuid,uuid,text,integer,uuid,uuid,boolean,text,bigint,uuid[])') as claim,
    to_regprocedure('public.register_ingest(integer,integer,integer,timestamptz,jsonb)') as ingest
)
select public.schema_version() as schema_version,
       exists (select 1 from public.platform_admins) as vendor_exists,
       exists (select 1 from storage.buckets
               where id = 'prescriptions' and public is false) as photos_private,
       claim is not null
         and has_function_privilege('service_role', claim, 'EXECUTE')
         and not has_function_privilege('authenticated', claim, 'EXECUTE')
         and not has_function_privilege('anon', claim, 'EXECUTE') as claim_service_only,
       ingest is not null
         and has_function_privilege('authenticated', ingest, 'EXECUTE')
         and not has_function_privilege('anon', ingest, 'EXECUTE')
         and to_regprocedure('public.register_export_heads()') is not null
         and to_regprocedure('public.register_snapshot_done()') is not null as sync_api_present
from api;
```

### One shop

Match the **Shop ID** under the shop name on **Platform** with **Table Editor → stores → id** in the intended project. Replace only `null::uuid` with the confirmed store ID in single quotes followed by `::uuid`. With no ID the query deliberately returns zero rows. Use it before and after setup. A missing row or unexpected mode means stop. An old revoked register can remain on an online shop, so review its history before any new claim.

```sql
with target as (select null::uuid as store_id)
select s.register_only,
       exists (select 1 from public.users u
               join auth.users a on a.id = u.id
               where u.id = s.owner_uid and u.store_id = s.id and u.is_active
                 and public._is_store_admin_for(u.id, s.id)
                 and not exists (select 1 from public.platform_admins p
                                 where p.auth_uid = u.id)) as owner_link_ok,
       exists (select 1 from public.store_licenses l
               where l.store_id = s.id and not l.is_revoked and l.starts_at <= now()
                 and (l.expires_at is null or l.expires_at > now() + interval '30 days')) as licence_window_ok,
       r.register_uid is not null and r.revoked_at is null
         and r.quarantined_at is null as active_device,
       r.snapshot_done_at is not null as snapshot_finished,
       r.last_contact_at, r.last_seq, r.pending_reported, r.held_seq, r.alert,
       (select count(*) from public.sales where store_id = s.id) as sales_count,
       (select count(*) from public.customers where store_id = s.id) as customer_count,
       (select count(*) from public.inventory where store_id = s.id) as product_count
from target t join public.stores s on s.id = t.store_id
left join public.store_registers r on r.store_id = s.id;
```

Verify the owner can actually sign in. A 14-day trial fails the real cutover licence window by design. After setup expect register mode, an active device and a finished snapshot. Compare the counts to the PC. Confirm a recent contact, zero reported pending changes and no hold or alert. Check the PC itself for newer unsent changes, photo queues and review flags.

## 4. First customer

- [ ] Let 034 run for at least one week before the first real cutover. During that window repeat the complete workflow using a synthetic shop in the target project on a separate machine or profile. Create the first owner through Platform with public signup off. Verify duplicate checkout protection, balances, stock, a one-use QR upload, both images, private phone History and the spare-profile restore. Check the old web session cannot write while the test shop is in register mode.
- [ ] Arrange a supervised cutover. Bring all previous trading devices online, reconcile their checkout journals, sign them out and close the final online shift. Confirm the chosen owner and employee list before switching shop mode. Staff cloud access changes during setup.
- [ ] Install on one dedicated PC. Compare source totals, counts, open balances and next invoice. Make one supervised low-value sale, compare the phone copy and printout, then verify the first backup. The owner retains the online account. Each employee gets a separate register PIN.
- [ ] Monitor for two weeks. Check holds and flags daily, reconcile shift totals, measure data use and photo sizes, verify backups and log any exceptions privately. Use the [pilot exit criteria](docs/offline-v2/design.md) before widening deployment.

## If a check fails

Before activation, keep trading on the known working web build. After activation, stop trading on the affected device, preserve the original profile and export a backup and unsent changes. Resolve pending work and compare the phone copy before a supported return to online trading. Revocation alone does not restore web checkout. Do not force a takeover, clear browser data, replay sales or reverse the migration. Follow [recovery and moves](ONBOARDING.md#recovery-and-moves).
