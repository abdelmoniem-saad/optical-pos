-- Disposable database only. Exercise the service-only setup RPC before an
-- owner or an Edge Function is allowed to convert a store.
begin;
create extension if not exists pgtap;
select plan(13);
create function ident(n int) returns uuid language sql immutable as $$
  select ('34800000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid $$;
insert into public.stores(id,name,time_zone) values(ident(1),'Setup test','Africa/Cairo');
insert into public.store_licenses(store_id,license_key,plan,starts_at) values(ident(1),'CLAIM34','pro','2000-01-01');
insert into auth.users(id,email) select ident(n),'claim'||n||'@setup.test' from generate_series(2,7) n;
insert into public.roles(id,name,store_id) values(ident(10),'Admin',ident(1));
insert into public.users(id,username,password_hash,role_id,store_id,is_active)
 values(ident(2),'owner_claim','supabase-auth',ident(10),ident(1),true);
insert into public.platform_admins(auth_uid) values(ident(3));
select set_config('request.jwt.claim.sub', ident(3)::text,true);
select set_config('request.jwt.claims',json_build_object('sub',ident(3))::text,true);
set role authenticated;
select public.set_store_owner(ident(1),ident(2));
reset role;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{}',true);
select ok(not has_function_privilege('authenticated',
 'public._register_claim(uuid,uuid,text,integer,uuid,uuid,boolean,text,bigint,uuid[])','execute'),
 'no register or staff session may install directly');
set role service_role;
select throws_ok($$select public._register_claim(ident(1),ident(3),'setup',0,ident(11),ident(4),false,null,null,null)$$,
 '42501',null,'platform admin cannot claim');
select is(public._register_claim(ident(1),ident(2),'setup',0,ident(11),null,false,null,null,null)->>'ready','true','preflight');
select is(public._register_claim(ident(1),ident(2),'setup',0,ident(11),ident(4),false,null,null,null)->>'epoch','1','first install');
select is(public._register_claim(ident(1),ident(2),'setup',0,ident(11),null,false,null,null,null)->>'resume_uid',
 ident(4)::text,'same attempt resumes with its login');
select throws_ok($$select public._register_claim(ident(1),ident(2),'setup',0,ident(12),ident(5),false,null,null,null)$$,
 '55000',null,'concurrent setup cannot replace the register');
select throws_ok($$select public._register_claim(ident(1),ident(2),'takeover',1,ident(12),ident(5),true,'short',null,null)$$,
 '55000',null,'missing contact and short reason');
select is(public._register_claim(ident(1),ident(2),'takeover',1,ident(12),ident(5),true,'damaged computer',null,null)->>'previous_uid',
 ident(4)::text,'confirmed takeover reports the login to ban');
select throws_ok($$select public._register_claim(ident(1),ident(2),'reclaim',2,ident(13),ident(6),false,null,0,'{}')$$,
 '55000',null,'healthy register refuses reclaim');
reset role;
update public.store_registers set revoked_at=now(),last_seq=1 where store_id=ident(1);
insert into public.register_ops(store_id,seq,op_id,kind,status) values(ident(1),1,ident(25),'session.start','ok');
set role service_role;
select is(public._register_claim(ident(1),ident(2),'reclaim',2,ident(13),ident(6),false,null,0,'{}')->>'from_seq',
 '1','foreign operation prevents replacement');
select is(public._register_claim(ident(1),ident(2),'reclaim',2,ident(13),ident(6),false,null,0,array[ident(25)])->>'epoch',
 '3','complete attestation permits recovery, keeping the previous head');
select throws_ok($$select public._register_claim(ident(1),ident(2),'restore',3,ident(14),ident(7),false,null,2,null)$$,
 '55000',null,'backup ahead of server rejected');
select is(public._register_claim(ident(1),ident(2),'restore',3,ident(14),ident(7),false,null,1,null)->>'last_seq',
 '1','retained backup can recover');
reset role;
select * from finish();
rollback;
