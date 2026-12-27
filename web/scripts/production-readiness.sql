-- Read-only on the selected Supabase project. No names, IDs, paths or keys.
-- Before 034 expect schema=33 and both register RPCs absent. Immediately
-- after 034 the week-long observation period starts. This never claims a PC.
with versions as (
  select count(*) filter (where version between 30 and 33) = 4
    and max(applied_at) filter (where version between 30 and 33) <= now() - interval '14 days' as prior_window_ok,
    max(applied_at) filter (where version = 34) + interval '7 days' as earliest_pilot_at
  from public.lensy_schema_versions
)
select public.schema_version() as schema_version,
       prior_window_ok, earliest_pilot_at,
       coalesce(earliest_pilot_at <= now(), false) as observation_complete,
       exists (select 1 from public.platform_admins p
               join auth.users a on a.id = p.auth_uid) as platform_login_exists,
       exists (select 1 from storage.buckets where id = 'prescriptions') as photos_bucket_exists,
       exists (select 1 from storage.buckets where id = 'prescriptions' and public is false) as photos_private,
       (select count(*) from storage.buckets) as storage_buckets,
       (select count(*) from storage.objects) as storage_objects,
       (select count(*) from public.stores where register_only) as register_shops,
       (select count(*) from public.store_registers where register_uid is not null and revoked_at is null) as active_devices,
       (select count(*) from public.store_registers where held_seq is not null or alert is not null) as alerts_or_holds,
       to_regprocedure('public._register_claim(uuid,uuid,text,integer,uuid,uuid,boolean,text,bigint,uuid[])') is not null as claim_present,
       to_regprocedure('public.register_ingest(integer,integer,integer,timestamptz,jsonb)') is not null as ingest_present
from versions;
