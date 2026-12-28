-- Run once after supabase_schema.sql. Safe to re-run.
begin;
do $guard$
begin
 if exists(select 1 from storage.buckets where (id='essay-media' and not public) or (id='debt-inbox' and public))
 then raise exception 'Existing bucket privacy mismatch. Check bucket contents before proceeding.'; end if;
end $guard$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('debt-inbox','debt-inbox',false,12582912,array['application/pdf']),
 ('essay-media','essay-media',true,8388608,array['image/jpeg','image/png','image/webp','image/gif'])
on conflict(id) do update set public=excluded.public,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
-- Other, permissive storage rules in a shared project must not open the inbox.
drop policy if exists studio_guard on storage.objects;
create policy studio_guard on storage.objects as restrictive for all to anon,authenticated
 using (bucket_id<>'debt-inbox' or public.is_site_admin())
 with check (bucket_id not in ('debt-inbox','essay-media') or public.is_site_admin());
drop policy if exists studio_immutable on storage.objects;
create policy studio_immutable on storage.objects as restrictive for update to anon,authenticated
 using (bucket_id not in ('debt-inbox','essay-media'));
drop policy if exists studio_keep on storage.objects;
create policy studio_keep on storage.objects as restrictive for delete to anon,authenticated
 using (bucket_id not in ('debt-inbox','essay-media'));
drop policy if exists studio_upload on storage.objects;
create policy studio_upload on storage.objects for insert to authenticated
 with check (bucket_id in ('debt-inbox','essay-media') and public.is_site_admin());
drop policy if exists studio_private_read on storage.objects;
create policy studio_private_read on storage.objects for select to authenticated
 using (bucket_id='debt-inbox' and public.is_site_admin());

create table if not exists public.debt_inbox(
 id uuid primary key, created_at timestamptz default now() not null,
 digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 publisher text not null check(publisher in ('DMO','CBN','NBS','World Bank','Budget Office')),
 citation text not null check(length(citation) between 10 and 500),
 feed text not null check(feed in ('stock','domestic','external')),
 period date not null, starts date not null check(starts<=period),
 coverage text not null check(coverage in ('Federal','States','Federal and states')),
 unit text not null check(unit in ('NGN million','NGN billion','NGN trillion','USD million','USD billion')),
 amount numeric not null check(amount>0 and amount<1e16 and scale(amount)<=10),
 page int not null check(page between 1 and 10000),
 status text not null default 'queued' check(status in ('queued','blocked','retry','inspect','ready','accepted','published','rejected')),
 evidence text, updated_at timestamptz default now(),
 unique(digest,citation,feed,period,starts,coverage,unit,page,amount)
);
alter table public.debt_inbox enable row level security;
revoke all on public.debt_inbox from public,anon,authenticated;
grant select,insert(id,digest,publisher,citation,feed,period,starts,coverage,unit,amount,page) on public.debt_inbox to authenticated;
grant select,insert,update on public.debt_inbox to service_role;
drop policy if exists studio_inbox on public.debt_inbox;
create policy studio_inbox on public.debt_inbox to authenticated using(public.is_site_admin()) with check(public.is_site_admin());

create or replace function public.review_document(doc uuid, decision text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_site_admin() then raise exception 'Admin only'; end if;
 update public.debt_inbox set status=decision, updated_at=now()
 where id=doc and ((status='ready' and decision='accepted')
 or (status='accepted' and decision in ('published','rejected'))
 or (status='published' and decision='accepted')
 or (status in ('ready','inspect','blocked','retry') and decision='rejected')
 or (status in ('blocked','retry') and decision='queued'));
 if not found then raise exception 'Refresh and check document status'; end if;
end $$;
revoke all on function public.review_document(uuid,text) from public,anon;
grant execute on function public.review_document(uuid,text) to authenticated;

-- Only explicitly released facts. No storage paths, IDs, hashes or private text.
create or replace function public.published_debt()
returns table(publisher text, citation text, feed text, starts date, period date, coverage text, unit text, amount numeric, page integer)
language sql stable security definer set search_path='' as $facts$
 select d.publisher,d.citation,d.feed,d.starts,d.period,d.coverage,d.unit,d.amount,d.page
 from public.debt_inbox d where d.status='published' order by d.period desc,d.updated_at desc
$facts$;
revoke all on function public.published_debt() from public;
grant execute on function public.published_debt() to anon,authenticated;

-- Only counters persist. No client timestamps, identifiers, query strings or raw events.
create table if not exists public.reader_totals(
 day date not null, page text not null, metric text not null, target text not null,
 hits bigint not null default 1, primary key(day,page,metric,target)
);
alter table public.reader_totals enable row level security;
revoke all on public.reader_totals from public,anon,authenticated;
grant select on public.reader_totals to authenticated;
drop policy if exists studio_analytics on public.reader_totals;
create policy studio_analytics on public.reader_totals for select to authenticated using(public.is_site_admin());
create or replace function public.count_reader(p text,m text,t text default '') returns void
language plpgsql security definer set search_path='' as $$
begin
 if p !~ '^/[a-zA-Z0-9_./-]{0,179}$' or p ~* '^/(admin|ola|desk|drafts)' or
 m not in ('view','read','half','finish','click','outbound','seconds15','referral','download','mobile','desktop')
 or t !~ '^[a-zA-Z0-9_./#-]{0,179}$' or (m not in ('click','outbound','referral','download') and t<>'')
 then return; end if;
 insert into public.reader_totals as r(day,page,metric,target) values((now() at time zone 'Africa/Lagos')::date,p,m,t)
 on conflict(day,page,metric,target) do update set hits=r.hits+1;
end $$;
revoke all on function public.count_reader(text,text,text) from public;
grant execute on function public.count_reader(text,text,text) to anon,authenticated;
commit;
