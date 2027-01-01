-- migrations/000_schema.sql — גיוס: הסכימה החיה

-- ── משותף לפרויקט ──

-- פונקציה חדשה נולדת סגורה — Postgres פותח אותה ל-public, ו-Supabase ל-anon ול-authenticated; ההרשאה — ב-grant שלה, רק למי שקורא לה.
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.sh_auth_log (
  id bigint generated always as identity,
  created_at timestamp with time zone not null default now(),
  app text not null,
  login text not null,
  reason text not null,
  constraint sh_auth_log_pkey PRIMARY KEY (id)
);

create table if not exists public.sh_backup (
  id bigint generated always as identity,
  created_at timestamp with time zone default now(),
  key text,
  value text,
  constraint sh_backup_pkey PRIMARY KEY (id)
);

create table if not exists public.sh_history (
  id bigint generated always as identity,
  changed_at timestamp with time zone not null default now(),
  table_name text not null,
  row_key text,
  op text not null,
  actor text,
  old_row jsonb,
  new_row jsonb,
  devkind text,
  via text,
  constraint sh_history_pkey PRIMARY KEY (id),
  constraint sh_history_op_check CHECK ((op = ANY (ARRAY['INSERT'::text, 'UPDATE'::text, 'DELETE'::text])))
);

create table if not exists public.sh_keys (
  key text not null,
  value jsonb not null,
  created_at timestamp with time zone not null default now(),
  constraint sh_keys_pkey PRIMARY KEY (key)
);

create table if not exists public.sh_logins (
  app text not null,
  user_key text not null,
  device text not null,
  devname text,
  login text,
  first_at timestamp with time zone not null default now(),
  last_at timestamp with time zone,
  constraint sh_logins_pkey PRIMARY KEY (app, user_key, device)
);

-- מדידת השימוש — כניסות וזמן פעיל, לכל משתמש, מכשיר ושעה; נכתבת רק מהשער (sh-gate, sh_usage_add); hw — המכשיר עצמו, אחד לכל האפליקציות
create table if not exists public.sh_usage (
  app text not null,
  user_key text not null,
  device text not null,
  devkind text,
  hour timestamp with time zone not null,
  opens integer not null default 0,
  active_seconds integer not null default 0,
  last_seen timestamp with time zone,
  hw text,
  constraint sh_usage_pkey PRIMARY KEY (app, user_key, device, hour)
);

create table if not exists public.sh_push (
  id bigint generated always as identity,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  app text not null,
  device text not null,
  user_key text not null,
  kind text not null,
  token text not null,
  constraint sh_push_pkey PRIMARY KEY (id),
  constraint sh_push_app_device_key UNIQUE (app, device),
  constraint sh_push_kind_check CHECK ((kind = ANY (ARRAY['fcm'::text, 'web'::text])))
);

create table if not exists public.sh_sync_log (
  id bigint generated always as identity,
  created_at timestamp with time zone default now(),
  device_id text,
  user_name text,
  action text,
  key text,
  record_count integer,
  details jsonb,
  client_at timestamp with time zone,
  constraint sh_sync_log_pkey PRIMARY KEY (id)
);

create index if not exists sh_backup_key_created_idx ON public.sh_backup USING btree (key, created_at DESC);
create index if not exists sh_history_table_at_idx ON public.sh_history USING btree (table_name, changed_at);
create index if not exists sh_history_changed_at_idx ON public.sh_history USING btree (changed_at);

CREATE OR REPLACE FUNCTION public.bk_fn_def(p_name text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select pg_get_functiondef(p.oid)
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = p_name
     and p_name in ('bk_retention_keys', 'bk_retention_sweep')
   limit 1;
$function$;
revoke all on function public.bk_fn_def(p_name text) from public, anon, authenticated, service_role;
grant execute on function public.bk_fn_def(p_name text) to anon, authenticated, service_role;

-- מפתח שאינו ברשימה אינו מתפנה לעולם · והרשימה אחת לשני הפרויקטים — הבלוק זהה בית-לבית, ומפתח של הפרויקט השני אינו קיים כאן
-- כל מקור נכתב בשכבה — ANCHOR: או DIFF: לפני המפתח
CREATE OR REPLACE FUNCTION public.bk_retention_keys()
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(array_agg(distinct b.key), '{}'::text[])
    from (select distinct key from public.sh_backup) b
   where b.key like 'ANCHOR:%' or b.key like 'DIFF:%'
$function$;
revoke all on function public.bk_retention_keys() from public, anon, authenticated, service_role;
grant execute on function public.bk_retention_keys() to service_role;

CREATE OR REPLACE FUNCTION public.bk_retention_sweep(p_days integer DEFAULT 30)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_keys text[] := public.bk_retention_keys(); v_age integer := 0; v_cap integer := 0;
begin
  if p_days is null or p_days < 7 then raise exception 'bk_retention_sweep: חלון קצר מ-7 ימים — מסרב לרוץ'; end if;
  if v_keys is null or cardinality(v_keys) = 0 then return 0; end if;
  delete from public.sh_backup where key = any (v_keys) and created_at < now() - make_interval(days => p_days);
  get diagnostics v_age = row_count;
  with ranked as (select id, key, row_number() over (partition by key order by created_at desc, id desc) as rn from public.sh_backup where key = any (v_keys))
  delete from public.sh_backup b using ranked r where b.id = r.id
     and r.rn > case when r.key like 'ANCHOR:%' then 4 when r.key like 'DIFF:%' then 30 end;
  get diagnostics v_cap = row_count;
  if (v_age + v_cap) > 0 then
    insert into public.sh_sync_log (device_id, user_name, action, key, record_count, details)
    values ('pg_cron', null, 'retention', null, v_age + v_cap, jsonb_build_object('days', p_days, 'keys', cardinality(v_keys), 'aged', v_age, 'capped', v_cap));
  end if;
  return v_age + v_cap;
end $function$;
revoke all on function public.bk_retention_sweep(p_days integer) from public, anon, authenticated, service_role;
grant execute on function public.bk_retention_sweep(p_days integer) to service_role;

-- הגיבוי הלילי — בשרת, ולא במכשירים: עותק שאינו תלוי ברשת, בכניסה או במכשיר (`bk_nightly`, לפני הפינוי).
-- הטבלאות — כל טבלה ב-public שיש לה updated_at ואינה sh_, כמו יומן השינויים — טבלה חדשה מגובה מעצמה — חוץ מפרטי כניסה וגישה
-- ומטיוטות: _users · _links · _locks · _drafts. עוגן מלא כשאין לטבלה עוגן מהשבוע האחרון (או p_anchor), ובשאר הלילות —
-- דיפרנציאלי: אילו שורות השתנו — מיומן השינויים, לפי זמן השרת, כך ששורה שנכתבה באיחור ממכשיר בלי רשת אינה נשמטת; והשורה עצמה — מהטבלה, ושורה שנמחקה — old_row ו-"_deleted".
CREATE OR REPLACE FUNCTION public.bk_nightly(p_anchor boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t record; v_now timestamptz := now(); v_since timestamptz; v_val text; v_a int := 0; v_d int := 0;
begin
  for t in
    select c.relname, (select split_part(encode(g.tgargs, 'escape'), '\000', 1) from pg_trigger g
                        where g.tgrelid = c.oid and g.tgname = c.relname || '_history') as key_col from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not like 'sh\_%'
       and c.relname !~ '_(users|links|locks|drafts)$'
       and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'updated_at' and not a.attisdropped)
     order by c.relname
  loop
    if p_anchor or not exists (select 1 from public.sh_backup
                                where key = 'ANCHOR:' || t.relname and created_at > v_now - interval '7 days') then
      execute format('select coalesce(json_agg(x)::text, ''[]'') from public.%I x', t.relname) into v_val;
      insert into public.sh_backup (key, value) values ('ANCHOR:' || t.relname, v_val);
      v_a := v_a + 1;
    else
      select max(created_at) into v_since from public.sh_backup
       where key in ('ANCHOR:' || t.relname, 'DIFF:' || t.relname);
      execute format('select json_agg(case when x.%2$I is null then h.old_row || ''{"_deleted": true}''::jsonb else to_jsonb(x) end)::text
        from (select distinct on (row_key) row_key, old_row from public.sh_history
               where table_name = %1$L and changed_at > $1 and changed_at <= $2 order by row_key, changed_at desc, id desc) h
        left join public.%1$I x on x.%2$I::text = h.row_key', t.relname, coalesce(t.key_col, 'client_id')) into v_val using v_since, v_now;
      if v_val is not null then
        insert into public.sh_backup (key, value) values ('DIFF:' || t.relname, v_val);
        v_d := v_d + 1;
      end if;
    end if;
  end loop;
  insert into public.sh_sync_log (device_id, user_name, action, key, record_count, details)
  values ('pg_cron', null, 'backup', null, v_a + v_d, jsonb_build_object('anchors', v_a, 'diffs', v_d));
  return v_a + v_d;
end $function$;
revoke all on function public.bk_nightly(boolean) from public, anon, authenticated, service_role;
grant execute on function public.bk_nightly(boolean) to service_role;

CREATE OR REPLACE FUNCTION public.sh_history_attach()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; k text; v integer := 0;
begin
  for r in
    select c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'updated_at' and not a.attisdropped)
       and c.relname not like 'sh\_%' and c.relname !~ '_locks$'
  loop
    k := case when exists (select 1 from pg_attribute a where a.attrelid = (quote_ident(r.relname))::regclass and a.attname = 'client_id' and not a.attisdropped)
              and not exists (select 1 from pg_constraint p where p.conrelid = (quote_ident(r.relname))::regclass and p.contype = 'p'
                              and pg_get_constraintdef(p.oid) not like '%client_id%')
              then 'client_id' else 'key' end;
    execute format('drop trigger if exists %I on public.%I', r.relname || '_history', r.relname);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.sh_history_log(%L)', r.relname || '_history', r.relname, k);
    v := v + 1;
  end loop;
  return v;
end $function$;
revoke all on function public.sh_history_attach() from public, anon, authenticated, service_role;
grant execute on function public.sh_history_attach() to service_role;

CREATE OR REPLACE FUNCTION public.sh_history_attach_missing()
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when exists (
    select 1 from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not like 'sh\_%' and c.relname !~ '_locks$'
       and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'updated_at' and not a.attisdropped)
       and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = c.relname || '_history'))
  then public.sh_history_attach() else 0 end
$function$;
revoke all on function public.sh_history_attach_missing() from public, anon, authenticated, service_role;
grant execute on function public.sh_history_attach_missing() to service_role;

CREATE OR REPLACE FUNCTION public.sh_history_log()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- via — מאיפה באה הכתיבה: automation — משימה מתוזמנת (pg_cron) · model — אסימון של לקוח OAuth (המחבר של קלוד) ·
-- gate — שער בשרת או דף ציבורי (service_role · anon) · app — משתמש מחובר באפליקציה · db — חיבור ישיר בלי אסימון.
-- devkind — באפליקציה: הכותרת x-device-kind (pc · app · mobile), ובלעדיה לפי user-agent; ובשאר — כמו via.
declare
  o jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  n jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  j jsonb := auth.jwt();
  h jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  v text;
  k text;
  r text;
begin
  -- מה שאין בו מה לשחזר אינו נרשם: עדכון שרק חותמת הזמן השתנתה בו, ומפתחות last_ — חותמת השינוי ומקום הקריאה האחרון; ומנעולים — בלי טריגר (sh_history_attach)
  if tg_op = 'UPDATE' and o - 'updated_at' = n - 'updated_at' then return null; end if;
  if tg_argv[0] = 'key' and coalesce(n, o) ->> 'key' like 'last\_%' then return null; end if;
  r := coalesce(n, o) ->> coalesce(tg_argv[0], 'client_id');
  -- בעדכון — רק השדות שהשתנו, לפני ואחרי; והשדות שהטריגר מוסר אחרי המפתח נשמרים תמיד: כשהמפתח לבדו אינו מזהה שורה
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(e.key, o -> e.key), jsonb_object_agg(e.key, e.value) into o, n
      from jsonb_each(n) e where e.value is distinct from o -> e.key or e.key = any(tg_argv[1:]);
  end if;
  v := case when current_setting('application_name', true) = 'pg_cron' then 'automation'
            when j ->> 'client_id' is not null then 'model'
            when j ->> 'role' in ('service_role', 'anon') then 'gate'
            when j ->> 'role' = 'authenticated' then 'app'
            else 'db' end;
  k := case when v <> 'app' then v
            when h ->> 'x-device-kind' in ('pc', 'app', 'mobile') then h ->> 'x-device-kind'
            when h ->> 'user-agent' ~* 'android|iphone|ipad|mobi' then 'mobile'
            when h ->> 'user-agent' is not null then 'pc' end;
  insert into public.sh_history (table_name, row_key, op, actor, old_row, new_row, devkind, via)
  values (tg_table_name, r, tg_op,
          coalesce(nullif(j ->> 'email', ''), current_user), o, n, k, v);
  return null;
end $function$;
revoke all on function public.sh_history_log() from public, anon, authenticated, service_role;
grant execute on function public.sh_history_log() to service_role;

-- עדכון שחותמתו מוקדמת מזו שבמסד מדולג — כלל המיזוג, גם במסד; הטריגר בכל טבלה מסונכרנת, ושמו פותח ב-a כדי שירוץ ראשון.
CREATE OR REPLACE FUNCTION public.sh_lww_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.updated_at is not null and old.updated_at is not null and new.updated_at < old.updated_at then
    return null;
  end if;
  return new;
end $function$;
revoke all on function public.sh_lww_guard() from public, anon, authenticated, service_role;
grant execute on function public.sh_lww_guard() to service_role;

CREATE OR REPLACE FUNCTION public.sh_is_user()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare f record; ok boolean;
begin
  for f in select p.proname from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.pronargs = 0
             and p.proname like '%\_is\_user' and p.proname <> 'sh_is_user'
           order by p.proname loop
    execute format('select public.%I()', f.proname) into ok;
    if ok then return true; end if;
  end loop;
  return false;
end $function$;
revoke all on function public.sh_is_user() from public, anon, authenticated, service_role;
grant execute on function public.sh_is_user() to authenticated, service_role;

-- גריעת המצבות — הגריעה היחידה במסד, בסף של TOMB_TTL_MS; רשימת הטבלאות נקראת מהמסד בכל ריצה ואינה מוקלדת
CREATE OR REPLACE FUNCTION public.tomb_retention_sweep(p_days integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tbl text;
  v_ref text;
  v_n   integer;
  v_all integer := 0;
  v_per jsonb := '{}'::jsonb;
begin
  if p_days is null or p_days < 90 then
    raise exception 'tomb_retention_sweep: סף קצר מ-90 ימים — מסרב לרוץ';
  end if;
  -- הסדר מהמפתחות הזרים: הילד לפני האב (התשלומים לפני התלמיד), והאב נשאר כל עוד שורה כלשהי מצביעה אליו
  for v_tbl, v_ref in
    with recursive fk as (
      select con.conrelid as c, con.confrelid as p,
             format(' and not exists (select 1 from %s x where %s)', con.conrelid::regclass,
               (select string_agg(format('x.%I = t.%I', ca.attname, pa.attname), ' and ')
                  from unnest(con.conkey, con.confkey) as k(ck, pk)
                  join pg_attribute ca on ca.attrelid = con.conrelid and ca.attnum = k.ck
                  join pg_attribute pa on pa.attrelid = con.confrelid and pa.attnum = k.pk)) as cond
        from pg_constraint con
       where con.contype = 'f' and con.connamespace = 'public'::regnamespace
    ),
    lv(t, n) as (
      select r.oid, 0
        from pg_class r
       where r.relnamespace = 'public'::regnamespace and r.relkind = 'r'
         and (select count(*) from pg_attribute a where a.attrelid = r.oid and a.attname in ('deleted', 'deleted_at') and not a.attisdropped) = 2
      union
      select fk.p, lv.n + 1 from lv join fk on fk.c = lv.t and fk.p <> fk.c where lv.n < 20
    )
    select r.relname, coalesce((select string_agg(fk.cond, '') from fk where fk.p = r.oid), '')
      from pg_class r join lv on lv.t = r.oid
     where exists (select 1 from lv z where z.t = r.oid and z.n = 0)
     group by r.oid, r.relname
     order by max(lv.n), r.relname
  loop
    execute format('delete from public.%I t where t.deleted and t.deleted_at < now() - make_interval(days => $1)%s', v_tbl, v_ref)
      using p_days;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_per := v_per || jsonb_build_object(v_tbl, v_n); end if;
    v_all := v_all + v_n;
  end loop;

  if v_all > 0 then
    insert into public.sh_sync_log (device_id, user_name, action, key, record_count, details)
    values ('pg_cron', null, 'tomb_retention', null, v_all, jsonb_build_object('days', p_days, 'tables', v_per));
  end if;

  return v_all;
end;
$function$;
revoke all on function public.tomb_retention_sweep(p_days integer) from public, anon, authenticated, service_role;
grant execute on function public.tomb_retention_sweep(p_days integer) to service_role;

-- revoke לפני grant — GRANT מוסיף ואינו מחליף, וטבלה חדשה ב-Supabase נולדת עם DELETE ו-TRUNCATE ל-anon.
revoke all on table public.sh_auth_log from anon, authenticated;
grant all on table public.sh_auth_log to service_role;
revoke all on sequence public.sh_auth_log_id_seq from anon, authenticated;
grant usage, select, update on sequence public.sh_auth_log_id_seq to authenticated, service_role;
-- הוספה לשורת השעה — מהשער בלבד: מה שנצבר היום — בשעה שבה הגיע, ומה שנצבר ביום קודם (בלי רשת) — בשעה האחרונה שלו;
-- הערכים חסומים: כניסות עד 50 וזמן עד יממה, בקריאה ובשורה
CREATE OR REPLACE FUNCTION public.sh_usage_add(p_app text, p_user text, p_device text, p_kind text, p_day date, p_opens integer, p_seconds integer, p_hw text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  insert into public.sh_usage as u (app, user_key, device, devkind, hour, opens, active_seconds, last_seen, hw)
  values (p_app, p_user, p_device, p_kind,
          case when p_day = (now() at time zone 'Asia/Jerusalem')::date then date_trunc('hour', now())
               else (p_day + time '23:00') at time zone 'Asia/Jerusalem' end,
          greatest(0, least(coalesce(p_opens, 0), 50)), greatest(0, least(coalesce(p_seconds, 0), 86400)), now(), p_hw)
  on conflict (app, user_key, device, hour) do update
    set devkind = excluded.devkind, opens = u.opens + excluded.opens,
        active_seconds = least(86400, u.active_seconds + excluded.active_seconds), last_seen = now(), hw = coalesce(excluded.hw, u.hw)
$function$;
revoke all on function public.sh_usage_add(text, text, text, text, date, integer, integer, text) from public, anon, authenticated, service_role;
grant execute on function public.sh_usage_add(text, text, text, text, date, integer, integer, text) to service_role;
-- דוח השימוש — הפעולות (sh_history), הזמן והכניסות (sh_usage) והמכשירים (sh_logins), לכל אדם, אפליקציה ושעה; נקרא רק מהפונקציה sh-usage.
-- שורה: a פעולות [אפליקציה, אדם, שעה, סוג, מספר] · u זמן [אפליקציה, אדם, שעה, סוג, שניות, כניסות, מכשיר] · l כניסה אחרונה [אפליקציה, אדם, שעה, סוג, מכשיר]; שעה — מספר השעות מ-1970. · s נראה לאחרונה, ב-4 השעות האחרונות [אפליקציה, אדם, רגע, מכשיר]
-- אדם — בלי כתובת מייל: גיבוב, והשם בנפרד (names). החתמת שעון — של מי שהוחתם.
CREATE OR REPLACE FUNCTION public.sh_usage_report(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with apps(prefix, app) as (values ('g\_','gius'),('k\_','ha-kupa'),('s\_','shiurim')),
  nm as materialized (
    select 'gius' as app, client_id::text as ukey, lower(login) as login, full_name, md5(lower(login)) as hid from public.g_users
    union all select 'ha-kupa', client_id::text, lower(login), full_name, md5(lower(login)) from public.k_users
    union all select 'shiurim', client_id::text, lower(login), full_name, md5(lower(login)) from public.s_users
  ),
  h as (
    select a.app, h.changed_at, h.actor, h.devkind,
      case when h.via = 'gate' and h.table_name = 'hr_clock' then (select coalesce(i.new_row->>'user_key', i.new_row->>'by_key') from public.sh_history i where i.table_name = 'hr_clock' and i.op = 'INSERT' and i.row_key = h.row_key limit 1) end as clock_key,
      case when h.via = 'gate' then 'gate'
           when h.via in ('model', 'db', 'automation') or (h.via is null and h.actor in ('postgres', 'service_role', 'supabase_admin')) then 'model'
           else 'app' end as src
    from public.sh_history h join apps a on h.table_name like a.prefix || '%'
    where h.changed_at >= p_from and h.changed_at < p_to
      and coalesce(h.row_key, '') <> 'last_changed'
      and not (h.table_name like '%\_settings%' and h.row_key like '%@%')
      and h.table_name not like '%\_locks'
      and h.table_name <> 'hr_devices'
      and not (h.op = 'UPDATE' and (h.old_row - 'updated_at') = (h.new_row - 'updated_at'))
  ),
  hg as (
    select app, extract(epoch from date_trunc('hour', changed_at))::bigint / 3600 as hr, src, clock_key,
      case when src = 'app' then lower(actor) end as actor,
      case when clock_key is not null then 'app' when src = 'app' then coalesce(devkind, 'pc') else src end as kind, count(*) as n
    from h group by 1, 2, 3, 4, 5, 6
  ),
  a as (
    select g.app, g.hr, g.kind, g.n,
      case when g.clock_key is not null then coalesce((select n.hid from nm n where n.app = g.app and n.ukey = g.clock_key), md5(g.clock_key))
           when g.src <> 'app' then g.src
           else coalesce((select n.hid from nm n where n.app = g.app and n.login = g.actor limit 1), md5(coalesce(g.actor, '?'))) end as who
    from hg g
  ),
  u as (
    select s.app, extract(epoch from s.hour)::bigint / 3600 as hr, s.devkind as kind, s.active_seconds as sec, s.opens, left(md5(s.device), 10) as dev,
      coalesce((select n.hid from nm n where n.app = s.app and n.ukey = s.user_key), md5(s.user_key)) as who
    from public.sh_usage s where s.hour >= p_from and s.hour < p_to and s.app in (select app from apps)
  ),
  l as (
    select l.app, extract(epoch from date_trunc('hour', l.last_at))::bigint / 3600 as hr, left(md5(l.device), 10) as dev,
      case when l.devname like 'האפליקציה המותקנת%' then 'app' when l.devname ~ '(Windows|Mac|Linux)' then 'pc' else 'mobile' end as kind,
      coalesce((select n.hid from nm n where n.app = l.app and (n.ukey = l.user_key or n.login = lower(l.login)) limit 1), md5(l.user_key)) as who
    from public.sh_logins l where l.last_at >= p_from and l.last_at < p_to and l.app in (select app from apps)
  )
  select json_build_object(
    'a', coalesce((select json_agg(json_build_array(app, who, hr, kind, n)) from a), '[]'::json),
    'u', coalesce((select json_agg(json_build_array(app, who, hr, kind, sec, opens, dev)) from u), '[]'::json),
    'l', coalesce((select json_agg(json_build_array(app, who, hr, kind, dev)) from l), '[]'::json),
    's', coalesce((select json_agg(json_build_array(app, who, seen, dev)) from (
      select s.app, coalesce((select n.hid from nm n where n.app = s.app and n.ukey = s.user_key), md5(s.user_key)) as who, floor(extract(epoch from max(s.last_seen)) * 1000)::bigint as seen, left(md5(s.device), 10) as dev
      from public.sh_usage s where s.last_seen >= now() - interval '4 hours' and s.app in (select app from apps) group by 1, 2, 4) z), '[]'::json),
    'names', (select coalesce(json_object_agg(hid, full_name), '{}'::json) from (select distinct on (hid) hid, full_name from nm order by hid, length(full_name) desc) x),
    'hw', (select coalesce(json_object_agg(left(md5(device), 10), hw), '{}'::json) from (select distinct on (device) device, hw from public.sh_usage where hw is not null order by device, hour desc) y)
  )
$function$;
revoke all on function public.sh_usage_report(timestamp with time zone, timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.sh_usage_report(timestamp with time zone, timestamp with time zone) to service_role;

revoke all on table public.sh_backup from anon, authenticated;
grant all on table public.sh_backup to service_role;
revoke all on sequence public.sh_backup_id_seq from anon, authenticated;
grant usage, select, update on sequence public.sh_backup_id_seq to service_role;
revoke all on table public.sh_history from anon, authenticated;
grant all on table public.sh_history to service_role;
revoke all on sequence public.sh_history_id_seq from anon, authenticated;
grant usage, select, update on sequence public.sh_history_id_seq to authenticated, service_role;
revoke all on table public.sh_keys from anon, authenticated;
grant all on table public.sh_keys to service_role;
revoke all on table public.sh_logins from anon, authenticated;
grant select, insert, update on table public.sh_logins to authenticated;
grant all on table public.sh_logins to service_role;
revoke all on table public.sh_usage from anon, authenticated;
grant all on table public.sh_usage to service_role;
revoke all on table public.sh_push from anon, authenticated;
grant all on table public.sh_push to service_role;
revoke all on sequence public.sh_push_id_seq from anon, authenticated;
grant usage, select, update on sequence public.sh_push_id_seq to authenticated, service_role;
revoke all on table public.sh_sync_log from anon, authenticated;
grant insert on table public.sh_sync_log to authenticated;
grant all on table public.sh_sync_log to service_role;
revoke all on sequence public.sh_sync_log_id_seq from anon, authenticated;
grant usage, select, update on sequence public.sh_sync_log_id_seq to authenticated, service_role;

alter table public.sh_auth_log enable row level security;
alter table public.sh_backup enable row level security;
drop policy if exists sh_backup_insert on public.sh_backup;
-- המכשירים אינם כותבים לגיבוי — הכתיבה רק מהמשימה הלילית (bk_nightly), ולכן אין מדיניות כתיבה.
alter table public.sh_history enable row level security;
alter table public.sh_keys enable row level security;
alter table public.sh_logins enable row level security;
alter table public.sh_push enable row level security;
alter table public.sh_usage enable row level security;
alter table public.sh_sync_log enable row level security;
drop policy if exists sh_sync_log_insert on public.sh_sync_log;
create policy sh_sync_log_insert on public.sh_sync_log as permissive for insert to authenticated with check (( SELECT sh_is_user() AS sh_is_user));

-- הרשמה עצמית — חסומה: נכנס רק חשבון Google, ומשתמש פנימי של כניסה בסיסמה — כשפונקציית הכניסה אישרה את הכתובת שלו
-- ב-sh_signup_allow (טבלה שרק מפתח השירות כותב בה, לשתי דקות): GoTrue כותב את app_metadata רק אחרי ההוספה, ולכן הוא אינו ראיה;
-- כל השאר נדחה (42501). המתג «Allow new users to sign up» נשאר דלוק — כבוי, משתמש חדש אינו נכנס בפעם הראשונה.
-- הבלוק זהה בשלושת הפרויקטים.
create table if not exists public.sh_signup_allow (email text primary key, until timestamptz not null);
revoke all on table public.sh_signup_allow from anon, authenticated;
grant all on table public.sh_signup_allow to service_role;
alter table public.sh_signup_allow enable row level security;
create or replace function public.sh_auth_signup_guard() returns trigger
language plpgsql security definer set search_path = public, auth as $$
declare p text := coalesce(new.raw_app_meta_data->>'provider', '');
begin
  if p = 'google' then return new; end if;
  if p = 'email' and exists (select 1 from public.sh_signup_allow a where a.email = lower(new.email) and a.until > now()) then return new; end if;
  raise exception 'signup disabled' using errcode = '42501';
end $$;
revoke all on function public.sh_auth_signup_guard() from public, anon, authenticated;
create or replace trigger sh_auth_signup_guard before insert on auth.users for each row execute function public.sh_auth_signup_guard();

-- cron.schedule בשם קיים מעדכן את המשימה ואינו מוסיף שנייה
-- השעות ב-GMT, שעה עגולה לכל שלב: חיבור טבלאות חדשות ⟵ גיבוי ⟵ פינוי הגיבויים והיומנים ⟵ פינוי המצבות ⟵ פינוי יומן השינויים; בישראל — 02:00 עד 06:00 בחורף, ושעה מאוחר יותר בקיץ
select cron.schedule('sh_history_attach', '0 0 * * *', 'select public.sh_history_attach_missing();');
select cron.schedule('bk_nightly', '0 1 * * *', 'select public.bk_nightly();');
select cron.schedule('bk_retention_daily', '0 2 * * *', 'select public.bk_retention_sweep(30);');
select cron.schedule('sh_sync_log_retention', '0 2 * * *', 'delete from public.sh_sync_log where created_at < now() - interval ''30 days'';');
-- יומן השאילתות של המסד (pg_stat_statements) מתאפס עם פינוי היומנים — כל קריאה שלו כותבת לדיסק לפי גודלו
select cron.schedule('pg_stat_statements_reset', '0 2 * * *', 'select extensions.pg_stat_statements_reset();');
select cron.schedule('cron_run_log_retention', '0 2 * * *', 'delete from cron.job_run_details where start_time < now() - interval ''30 days'' or jobid not in (select jobid from cron.job);');
select cron.schedule('tomb_retention_daily', '0 3 * * *', 'select public.tomb_retention_sweep(90);');
select cron.schedule('sh_history_retention', '0 4 * * *', 'delete from public.sh_history where changed_at < now() - interval ''7 years'';');

-- ── גיוס ──

-- אירוע — כרטיס בתקציב האירועים; ההוצאות שלו ב-g_budget_items.
create table if not exists public.g_events (
  client_id text not null,
  name text not null,
  event_date date,
  note text,
  sort integer not null default 0,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  constraint g_events_pkey PRIMARY KEY (client_id),
  constraint g_events_name_req CHECK ((deleted OR (name <> ''::text)))
);

create table if not exists public.g_budget_items (
  client_id text not null,
  item text not null,
  category text,
  cost numeric(14,2),
  note text,
  sort integer not null default 0,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  event_client_id text not null,
  constraint g_budget_items_pkey PRIMARY KEY (client_id),
  constraint g_budget_items_event_fk FOREIGN KEY (event_client_id) REFERENCES g_events(client_id) ON DELETE RESTRICT,
  constraint g_budget_items_item_req CHECK ((deleted OR (item <> ''::text)))
);

create table if not exists public.g_donors (
  client_id text not null,
  name text not null,
  phone text,
  notes text,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  role text,
  birth_date date,
  affiliations text[] not null default '{}'::text[],
  ambassador text,
  starred boolean not null default false,
  is_general boolean not null default false,
  constraint g_donors_pkey PRIMARY KEY (client_id),
  constraint g_donors_name_req CHECK ((deleted OR (name <> ''::text)))
);

create table if not exists public.g_loans (
  client_id text not null,
  lender text not null,
  amount numeric(14,2),
  taken_date date,
  last_check_date date,
  status text,
  note text,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  taken_month text,
  last_check_month text,
  kind text,
  check_count integer,
  check_amount numeric,
  first_check_month text,
  check_amounts jsonb,
  repay_total numeric,
  donor_client_id text,
  settle_amount numeric(12,2),
  settle_count integer,
  repay_via text,
  pay_plan jsonb,
  settle_pct numeric,
  settle_every text,
  settle_month integer,
  settle_steps jsonb,
  broker_client_id text,
  broker_pct numeric,
  broker_via jsonb,
  fee_base jsonb,
  fee_at bigint,
  constraint g_loans_pkey PRIMARY KEY (client_id),
  constraint g_loans_check_count_check CHECK (((check_count IS NULL) OR (check_count > 0))),
  constraint g_loans_first_check_month_check CHECK (((first_check_month IS NULL) OR (first_check_month ~ '^\d{4}-\d{2}$'::text))),
  constraint g_loans_kind_check CHECK ((kind = ANY (ARRAY['checks'::text, 'long'::text]))),
  constraint g_loans_last_check_month_check CHECK (((last_check_month IS NULL) OR (last_check_month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text))),
  constraint g_loans_last_check_one_check CHECK (((last_check_date IS NULL) OR (last_check_month IS NULL))),
  constraint g_loans_repay_via_check CHECK (((repay_via IS NULL) OR (repay_via = ANY (ARRAY['cash'::text, 'bank'::text, 'date'::text, 'nodate'::text])))),
  constraint g_loans_pay_plan_check CHECK (((pay_plan IS NULL) OR (jsonb_typeof(pay_plan) = 'array'::text))),
  constraint g_loans_repay_total_check CHECK (((repay_total IS NULL) OR (repay_total > (0)::numeric))),
  constraint g_loans_settle_count_check CHECK (((settle_count IS NULL) OR (settle_count > 0))),
  constraint g_loans_settle_pct_check CHECK (((settle_pct IS NULL) OR (settle_pct > (0)::numeric))),
  constraint g_loans_broker_pct_check CHECK (((broker_pct IS NULL) OR (broker_pct > (0)::numeric))),
  constraint g_loans_broker_via_check CHECK (((broker_via IS NULL) OR (jsonb_typeof(broker_via) = 'object'::text))),
  constraint g_loans_fee_base_check CHECK (((fee_base IS NULL) OR (jsonb_typeof(fee_base) = 'array'::text))),
  constraint g_loans_settle_every_check CHECK (((settle_every IS NULL) OR (settle_every = ANY (ARRAY['month'::text, 'year'::text])))),
  constraint g_loans_settle_month_check CHECK (((settle_month IS NULL) OR ((settle_month >= 1) AND (settle_month <= 12)))),
  constraint g_loans_settle_steps_check CHECK (((settle_steps IS NULL) OR (jsonb_typeof(settle_steps) = 'array'::text))),
  constraint g_loans_status_check CHECK (((status IS NULL) OR (status = ANY (ARRAY['נמסר'::text, 'לטיפול'::text, 'להגשה'::text, 'בהתראה'::text])))),
  constraint g_loans_taken_month_check CHECK (((taken_month IS NULL) OR (taken_month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text))),
  constraint g_loans_taken_one_check CHECK (((taken_date IS NULL) OR (taken_month IS NULL))),
  constraint g_loans_kind_req CHECK ((deleted OR (kind IS NOT NULL))),
  constraint g_loans_via_req CHECK ((deleted OR (kind <> 'long'::text) OR (repay_via IS NOT NULL))),
  constraint g_loans_checks_req CHECK ((deleted OR (kind <> 'checks'::text) OR ((check_count IS NOT NULL) AND ((check_amount IS NOT NULL) OR (check_amounts IS NOT NULL))))),
  constraint g_loans_settle_req CHECK ((deleted OR (settle_pct IS NULL) OR ((settle_every IS NOT NULL) AND (repay_total IS NULL) AND (settle_amount IS NULL)))),
  constraint g_loans_broker_req CHECK ((deleted OR (broker_pct IS NULL) OR (broker_client_id IS NOT NULL))),
  constraint g_loans_lender_req CHECK ((deleted OR (lender <> ''::text)))
);

-- תנועה בהלוואה — סכום, אמצעי והערה; היתרה = סכום ההלוואה − Σ התנועות, ואינה נשמרת.
create table if not exists public.g_loan_moves (
  client_id text not null,
  loan_client_id text not null,
  amount numeric(14,2) not null,
  note text,
  sort integer not null default 0,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  move_date date,
  fee_now boolean,
  fee_at bigint,
  method text,
  constraint g_loan_moves_pkey PRIMARY KEY (client_id),
  constraint g_loan_moves_loan_fk FOREIGN KEY (loan_client_id) REFERENCES g_loans(client_id) ON DELETE RESTRICT,
  constraint g_loan_moves_amount_check CHECK ((amount > (0)::numeric))
);

create table if not exists public.g_lookups (
  client_id text not null,
  kind text not null,
  label text not null,
  sort integer default 0,
  created_at timestamp with time zone default now(),
  updated_at bigint not null,
  deleted boolean default false,
  deleted_at timestamp with time zone,
  deleted_by text,
  fee jsonb,
  constraint g_lookups_pkey PRIMARY KEY (client_id),
  constraint g_lookups_label_req CHECK ((COALESCE(deleted, false) OR (label <> ''::text)))
);

alter table public.g_loans add constraint g_loans_broker_fk FOREIGN KEY (broker_client_id) REFERENCES g_lookups(client_id) ON DELETE RESTRICT;
create index if not exists g_loans_broker_idx on public.g_loans using btree (broker_client_id);

create table if not exists public.g_notes (
  client_id text not null,
  title text not null default ''::text,
  color text,
  body text not null default ''::text,
  sort integer not null default 0,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  constraint g_notes_pkey PRIMARY KEY (client_id)
);

create table if not exists public.g_plan_items (
  client_id text not null,
  donor_client_id text not null,
  plan_month text not null,
  kind text not null default 'גבייה'::text,
  expected numeric(14,2),
  ambassador text,
  care_date date,
  note text,
  irrelevant boolean not null default false,
  sort integer not null default 0,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  constraint g_plan_items_pkey PRIMARY KEY (client_id),
  constraint g_plan_items_donor_client_id_fkey FOREIGN KEY (donor_client_id) REFERENCES g_donors(client_id) ON DELETE RESTRICT,
  constraint g_plan_items_kind_check CHECK ((kind = ANY (ARRAY['גבייה'::text, 'התרמה'::text]))),
  constraint g_plan_items_plan_month_check CHECK ((plan_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text))
);

create table if not exists public.g_pledges (
  client_id text not null,
  donor_client_id text not null,
  amount numeric(14,2) not null default 0,
  note text,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  section text,
  pledge_type text,
  detail text,
  ambassador text,
  constraint g_pledges_pkey PRIMARY KEY (client_id),
  constraint g_pledges_donor_client_id_fkey FOREIGN KEY (donor_client_id) REFERENCES g_donors(client_id) ON DELETE RESTRICT,
  constraint g_pledges_amb_req CHECK ((deleted OR ((ambassador IS NOT NULL) AND (ambassador <> ''::text)))),
  constraint g_pledges_amount_check CHECK (((amount IS NULL) OR (amount >= (0)::numeric))),
  constraint g_pledges_section_req CHECK ((deleted OR ((section IS NOT NULL) AND (section <> ''::text)))),
  constraint g_pledges_type_req CHECK ((deleted OR ((pledge_type IS NOT NULL) AND (pledge_type <> ''::text))))
);

create table if not exists public.g_settings (
  key text not null,
  value text,
  updated_at bigint not null,
  client_id text,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  deleted_by text,
  constraint g_settings_pkey PRIMARY KEY (key),
  constraint g_settings_value_json CHECK (((value IS NULL) OR ((value)::jsonb IS NOT NULL)))
);

-- שטרות — מועמדים להתרמה בטלפון. איש השטרות: טלפון ושם, או כרטיס בגיוס שהשם נשאב ממנו; מצבו ומספר הניסיונות נגזרים מהשיחות ואינם נשמרים.
create table if not exists public.g_shtar_people (
  client_id text not null,
  donor_client_id text,
  name text,
  phone text not null,
  db_name text,
  wa_groups text,
  sources text,
  tried text,
  past text,
  note text,
  -- השגריר של האיש — ריק: השגריר שבכרטיס המקושר; נערך בנפרד ואינו נוגע בכרטיס
  ambassador text,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  constraint g_shtar_people_pkey PRIMARY KEY (client_id),
  constraint g_shtar_people_donor_fk FOREIGN KEY (donor_client_id) REFERENCES g_donors(client_id) ON DELETE RESTRICT,
  constraint g_shtar_people_phone_req CHECK ((deleted OR (phone <> ''::text)))
);

-- שיחה — שורה לכל שיחה; התוצאה, השגריר המטלפן, סכום ואופן כשתרם, ומועד כשצריך לחזור.
create table if not exists public.g_shtar_calls (
  client_id text not null,
  person_client_id text not null,
  call_at timestamp with time zone not null,
  ambassador text not null,
  status text not null,
  amount numeric(14,2),
  method text,
  callback_at timestamp with time zone,
  note text,
  handled boolean not null default false,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  constraint g_shtar_calls_pkey PRIMARY KEY (client_id),
  constraint g_shtar_calls_person_fk FOREIGN KEY (person_client_id) REFERENCES g_shtar_people(client_id) ON DELETE RESTRICT,
  constraint g_shtar_calls_status_check CHECK ((status = ANY (ARRAY['na'::text, 'wrong'::text, 'yes'::text, 'pl'::text, 'int'::text, 'cb'::text, 'no'::text, 'rmv'::text])))
);

-- קישור אישי לשגריר — הקוד שבקישור של דף השגרירים; השער בודק אותו.
create table if not exists public.g_shtar_links (
  client_id text not null,
  ambassador_client_id text not null,
  code text not null,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  constraint g_shtar_links_pkey PRIMARY KEY (client_id),
  constraint g_shtar_links_ambassador_key UNIQUE (ambassador_client_id),
  constraint g_shtar_links_code_key UNIQUE (code),
  constraint g_shtar_links_ambassador_fk FOREIGN KEY (ambassador_client_id) REFERENCES g_lookups(client_id) ON DELETE RESTRICT
);

-- נעילה — איש שפתוח במכשיר; updated_at הוא סימן החיים האחרון, ו-device ריק הוא נעילה ששוחררה. אינה במראה.
create table if not exists public.g_shtar_locks (
  client_id text not null,
  person_client_id text not null,
  device text,
  ambassador text,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  constraint g_shtar_locks_pkey PRIMARY KEY (client_id),
  constraint g_shtar_locks_person_key UNIQUE (person_client_id),
  constraint g_shtar_locks_person_fk FOREIGN KEY (person_client_id) REFERENCES g_shtar_people(client_id) ON DELETE RESTRICT
);

create table if not exists public.g_targets (
  client_id text not null,
  target_month text not null,
  amount numeric(14,2) not null default 0,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  deleted_by text,
  constraint g_targets_pkey PRIMARY KEY (client_id),
  constraint g_targets_target_month_key UNIQUE (target_month),
  constraint g_targets_target_month_check CHECK ((target_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text))
);

create table if not exists public.g_tasks (
  client_id text not null,
  title text not null,
  stage text not null default 'בעבודה'::text,
  assignee text,
  domain text,
  due_date date,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  note text,
  sort integer not null default 0,
  starred boolean not null default false,
  subtasks jsonb not null default '[]'::jsonb,
  constraint g_tasks_pkey PRIMARY KEY (client_id),
  constraint g_tasks_stage_check CHECK ((stage = ANY (ARRAY['בעבודה'::text, 'הושלם'::text, 'לא רלוונטי'::text]))),
  constraint g_tasks_title_req CHECK ((deleted OR (title <> ''::text)))
);

create table if not exists public.g_txns (
  client_id text not null,
  donor_client_id text not null,
  pledge_client_id text not null,
  amount numeric(14,2) not null default 0,
  txn_date date,
  note text,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  deleted_by text,
  method text,
  txn_month text,
  installments integer,
  not_initiated boolean not null default false,
  parts jsonb,
  constraint g_txns_pkey PRIMARY KEY (client_id),
  constraint g_txns_donor_client_id_fkey FOREIGN KEY (donor_client_id) REFERENCES g_donors(client_id) ON DELETE RESTRICT,
  constraint g_txns_pledge_client_id_fkey FOREIGN KEY (pledge_client_id) REFERENCES g_pledges(client_id) ON DELETE RESTRICT,
  constraint g_txns_amount_check CHECK ((amount > (0)::numeric)),
  constraint g_txns_parts_check CHECK (((parts IS NULL) OR ((jsonb_typeof(parts) = 'array'::text) AND (jsonb_array_length(parts) = installments)))),
  constraint g_txns_installments_check CHECK (((installments IS NULL) OR (installments >= 2))),
  constraint g_txns_txn_month_check CHECK (((txn_month IS NULL) OR (txn_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text))),
  constraint g_txns_txn_date_check CHECK ((deleted OR (txn_month IS NULL) OR (txn_date IS NOT NULL)))
);

create table if not exists public.g_users (
  client_id text not null,
  login text not null,
  full_name text not null,
  role text not null,
  active boolean not null default true,
  notify boolean not null default true,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  constraint g_users_pkey PRIMARY KEY (client_id),
  constraint g_users_login_key UNIQUE (login)
);

create index if not exists g_budget_items_event_idx ON public.g_budget_items USING btree (event_client_id);
create index if not exists g_donors_live_idx ON public.g_donors USING btree (deleted, name);
create index if not exists g_loan_moves_loan_idx ON public.g_loan_moves USING btree (loan_client_id);
create index if not exists g_lookups_kind_idx ON public.g_lookups USING btree (kind, sort);
create index if not exists g_plan_items_donor_full_idx ON public.g_plan_items USING btree (donor_client_id);
create index if not exists g_plan_items_month_idx ON public.g_plan_items USING btree (deleted, plan_month);
create index if not exists g_pledges_donor_full_idx ON public.g_pledges USING btree (donor_client_id);
create index if not exists g_pledges_live_idx ON public.g_pledges USING btree (deleted, donor_client_id);
create index if not exists g_shtar_people_phone_idx ON public.g_shtar_people USING btree (phone);
create index if not exists g_shtar_calls_person_idx ON public.g_shtar_calls USING btree (person_client_id);
create index if not exists g_tasks_stage_idx ON public.g_tasks USING btree (deleted, stage);
create index if not exists g_txns_donor_full_idx ON public.g_txns USING btree (donor_client_id);
create index if not exists g_txns_month_idx ON public.g_txns USING btree (deleted, txn_month);
create index if not exists g_txns_pledge_full_idx ON public.g_txns USING btree (pledge_client_id);

CREATE OR REPLACE FUNCTION public.g_is_user()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select exists (select 1 from public.g_users u where u.login = lower(auth.jwt() ->> 'email') and u.active) $function$;
revoke all on function public.g_is_user() from public, anon, authenticated, service_role;
grant execute on function public.g_is_user() to public, anon, authenticated, service_role;

-- הגדרות, רשימות ויעדים — כתיבה למורשי ההגדרות בלבד (מנהל, או שגריר מנהל בשטרות), כמו מסך ההגדרות; חותמת השינוי והעידן — לכל משתמש
CREATE OR REPLACE FUNCTION public.g_can_settings()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.g_users u
    where u.login = lower(auth.jwt() ->> 'email') and u.active
      and (u.role = 'admin' or exists (
        select 1
        from public.g_settings l, jsonb_each_text(case when jsonb_typeof(l.value::jsonb) = 'object' then l.value::jsonb else '{}'::jsonb end) a,
             public.g_settings m
        where l.key = 'ambassador_logins' and not l.deleted and lower(a.value) = u.login
          and m.key = 'sht_managers' and not m.deleted
          and jsonb_typeof(m.value::jsonb) = 'array' and m.value::jsonb ? a.key))
  ) $function$;
revoke all on function public.g_can_settings() from public, anon, authenticated, service_role;
grant execute on function public.g_can_settings() to public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.g_txns_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
begin
  if coalesce(new.deleted, false) = false then
    perform net.http_post(
      url := 'https://zrftjkghhjhqzopvdzou.supabase.co/functions/v1/sh-gate',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object('action', 'hook', 'app', 'gius', 'kind', 'txn',
        'hook', (select value #>> '{}' from public.sh_keys where key = 'hook'),
        'title', 'תשלום נרשם',
        -- הכרטיס, הסכום (₪ אחרי הסכום) והסעיף
        'body', concat_ws(' · ', nullif((select d.name from public.g_donors d join public.g_pledges p on p.donor_client_id = d.client_id where p.client_id = new.pledge_client_id), ''),
          to_char(coalesce(new.amount, 0), 'FM999,999,990') || ' ₪',
          nullif((select p.section from public.g_pledges p where p.client_id = new.pledge_client_id), '')),
        -- לחיצה — הכרטיס פתוח
        'url', '?go=card:' || (select p.donor_client_id from public.g_pledges p where p.client_id = new.pledge_client_id)),
      timeout_milliseconds := 20000);
  end if;
  return new;
end $function$;
revoke all on function public.g_txns_notify() from public, anon, authenticated, service_role;
grant execute on function public.g_txns_notify() to public, anon, authenticated, service_role;

-- revoke לפני grant — GRANT מוסיף ואינו מחליף, וטבלה חדשה ב-Supabase נולדת עם DELETE ו-TRUNCATE ל-anon.
revoke all on table public.g_events from anon, authenticated;
grant select, insert, update on table public.g_events to authenticated;
grant all on table public.g_events to service_role;
revoke all on table public.g_budget_items from anon, authenticated;
grant select, insert, update on table public.g_budget_items to authenticated;
grant all on table public.g_budget_items to service_role;
revoke all on table public.g_donors from anon, authenticated;
grant select, insert, update on table public.g_donors to authenticated;
grant all on table public.g_donors to service_role;
revoke all on table public.g_loans from anon, authenticated;
grant select, insert, update on table public.g_loans to authenticated;
grant all on table public.g_loans to service_role;
revoke all on table public.g_loan_moves from anon, authenticated;
grant select, insert, update on table public.g_loan_moves to authenticated;
grant all on table public.g_loan_moves to service_role;
revoke all on table public.g_lookups from anon, authenticated;
grant select, insert, update on table public.g_lookups to authenticated;
grant all on table public.g_lookups to service_role;
revoke all on table public.g_notes from anon, authenticated;
grant select, insert, update on table public.g_notes to authenticated;
grant all on table public.g_notes to service_role;
revoke all on table public.g_plan_items from anon, authenticated;
grant select, insert, update on table public.g_plan_items to authenticated;
grant all on table public.g_plan_items to service_role;
revoke all on table public.g_pledges from anon, authenticated;
grant select, insert, update on table public.g_pledges to authenticated;
grant all on table public.g_pledges to service_role;
revoke all on table public.g_settings from anon, authenticated;
grant select, insert, update on table public.g_settings to authenticated;
grant all on table public.g_settings to service_role;
revoke all on table public.g_shtar_people from anon, authenticated;
grant select, insert, update on table public.g_shtar_people to authenticated;
grant all on table public.g_shtar_people to service_role;
revoke all on table public.g_shtar_calls from anon, authenticated;
grant select, insert, update on table public.g_shtar_calls to authenticated;
grant all on table public.g_shtar_calls to service_role;
revoke all on table public.g_shtar_links from anon, authenticated;
grant select, insert, update on table public.g_shtar_links to authenticated;
grant all on table public.g_shtar_links to service_role;
revoke all on table public.g_shtar_locks from anon, authenticated;
grant select, insert, update on table public.g_shtar_locks to authenticated;
grant all on table public.g_shtar_locks to service_role;
revoke all on table public.g_targets from anon, authenticated;
grant select, insert, update on table public.g_targets to authenticated;
grant all on table public.g_targets to service_role;
revoke all on table public.g_tasks from anon, authenticated;
grant select, insert, update on table public.g_tasks to authenticated;
grant all on table public.g_tasks to service_role;
revoke all on table public.g_txns from anon, authenticated;
grant select, insert, update on table public.g_txns to authenticated;
grant all on table public.g_txns to service_role;
revoke all on table public.g_users from anon, authenticated;
grant select on table public.g_users to authenticated;
grant all on table public.g_users to service_role;

alter table public.g_events enable row level security;
drop policy if exists g_events_users on public.g_events;
create policy g_events_users on public.g_events as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_budget_items enable row level security;
drop policy if exists g_budget_items_users on public.g_budget_items;
create policy g_budget_items_users on public.g_budget_items as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_donors enable row level security;
drop policy if exists g_donors_users on public.g_donors;
create policy g_donors_users on public.g_donors as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_loans enable row level security;
drop policy if exists g_loans_users on public.g_loans;
create policy g_loans_users on public.g_loans as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_loan_moves enable row level security;
drop policy if exists g_loan_moves_users on public.g_loan_moves;
create policy g_loan_moves_users on public.g_loan_moves as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_lookups enable row level security;
drop policy if exists g_lookups_users on public.g_lookups;
drop policy if exists g_lookups_read on public.g_lookups;
drop policy if exists g_lookups_ins on public.g_lookups;
drop policy if exists g_lookups_upd on public.g_lookups;
create policy g_lookups_read on public.g_lookups as permissive for select to authenticated using ((select g_is_user()));
create policy g_lookups_ins on public.g_lookups as permissive for insert to authenticated with check ((select g_can_settings()));
create policy g_lookups_upd on public.g_lookups as permissive for update to authenticated using ((select g_is_user())) with check ((select g_can_settings()));
alter table public.g_notes enable row level security;
drop policy if exists g_notes_users on public.g_notes;
create policy g_notes_users on public.g_notes as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_plan_items enable row level security;
drop policy if exists g_plan_items_users on public.g_plan_items;
create policy g_plan_items_users on public.g_plan_items as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_pledges enable row level security;
drop policy if exists g_pledges_users on public.g_pledges;
create policy g_pledges_users on public.g_pledges as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_settings enable row level security;
drop policy if exists g_settings_users on public.g_settings;
drop policy if exists g_settings_read on public.g_settings;
drop policy if exists g_settings_ins on public.g_settings;
drop policy if exists g_settings_upd on public.g_settings;
create policy g_settings_read on public.g_settings as permissive for select to authenticated using ((select g_is_user()));
create policy g_settings_ins on public.g_settings as permissive for insert to authenticated with check ((select g_is_user()) and (key in ('last_changed', 'data_era') or (select g_can_settings())));
create policy g_settings_upd on public.g_settings as permissive for update to authenticated using ((select g_is_user())) with check ((select g_is_user()) and (key in ('last_changed', 'data_era') or (select g_can_settings())));
alter table public.g_shtar_people enable row level security;
drop policy if exists g_shtar_people_users on public.g_shtar_people;
create policy g_shtar_people_users on public.g_shtar_people as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_shtar_calls enable row level security;
drop policy if exists g_shtar_calls_users on public.g_shtar_calls;
create policy g_shtar_calls_users on public.g_shtar_calls as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_shtar_links enable row level security;
drop policy if exists g_shtar_links_users on public.g_shtar_links;
create policy g_shtar_links_users on public.g_shtar_links as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_shtar_locks enable row level security;
drop policy if exists g_shtar_locks_users on public.g_shtar_locks;
create policy g_shtar_locks_users on public.g_shtar_locks as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_targets enable row level security;
drop policy if exists g_targets_users on public.g_targets;
drop policy if exists g_targets_read on public.g_targets;
drop policy if exists g_targets_ins on public.g_targets;
drop policy if exists g_targets_upd on public.g_targets;
create policy g_targets_read on public.g_targets as permissive for select to authenticated using ((select g_is_user()));
create policy g_targets_ins on public.g_targets as permissive for insert to authenticated with check ((select g_can_settings()));
create policy g_targets_upd on public.g_targets as permissive for update to authenticated using ((select g_is_user())) with check ((select g_can_settings()));
alter table public.g_tasks enable row level security;
drop policy if exists g_tasks_users on public.g_tasks;
create policy g_tasks_users on public.g_tasks as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_txns enable row level security;
drop policy if exists g_txns_users on public.g_txns;
create policy g_txns_users on public.g_txns as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
alter table public.g_users enable row level security;
drop policy if exists g_users_select on public.g_users;
create policy g_users_select on public.g_users as permissive for select to authenticated using ((select g_is_user()) and login = lower((select auth.jwt()) ->> 'email'));

drop trigger if exists g_events_history on public.g_events;
create trigger g_events_history AFTER INSERT OR DELETE OR UPDATE ON public.g_events FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_events;
create trigger a_lww_guard BEFORE UPDATE ON public.g_events FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_budget_items_history on public.g_budget_items;
create trigger g_budget_items_history AFTER INSERT OR DELETE OR UPDATE ON public.g_budget_items FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_budget_items;
create trigger a_lww_guard BEFORE UPDATE ON public.g_budget_items FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_donors_history on public.g_donors;
create trigger g_donors_history AFTER INSERT OR DELETE OR UPDATE ON public.g_donors FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_donors;
create trigger a_lww_guard BEFORE UPDATE ON public.g_donors FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_loans_history on public.g_loans;
create trigger g_loans_history AFTER INSERT OR DELETE OR UPDATE ON public.g_loans FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_loans;
create trigger a_lww_guard BEFORE UPDATE ON public.g_loans FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_loan_moves_history on public.g_loan_moves;
create trigger g_loan_moves_history AFTER INSERT OR DELETE OR UPDATE ON public.g_loan_moves FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_loan_moves;
create trigger a_lww_guard BEFORE UPDATE ON public.g_loan_moves FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_lookups_history on public.g_lookups;
create trigger g_lookups_history AFTER INSERT OR DELETE OR UPDATE ON public.g_lookups FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_lookups;
create trigger a_lww_guard BEFORE UPDATE ON public.g_lookups FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_notes_history on public.g_notes;
create trigger g_notes_history AFTER INSERT OR DELETE OR UPDATE ON public.g_notes FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_notes;
create trigger a_lww_guard BEFORE UPDATE ON public.g_notes FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_plan_items_history on public.g_plan_items;
create trigger g_plan_items_history AFTER INSERT OR DELETE OR UPDATE ON public.g_plan_items FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_plan_items;
create trigger a_lww_guard BEFORE UPDATE ON public.g_plan_items FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_pledges_history on public.g_pledges;
create trigger g_pledges_history AFTER INSERT OR DELETE OR UPDATE ON public.g_pledges FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_pledges;
create trigger a_lww_guard BEFORE UPDATE ON public.g_pledges FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_settings_history on public.g_settings;
create trigger g_settings_history AFTER INSERT OR DELETE OR UPDATE ON public.g_settings FOR EACH ROW EXECUTE FUNCTION sh_history_log('key');
drop trigger if exists a_lww_guard on public.g_settings;
create trigger a_lww_guard BEFORE UPDATE ON public.g_settings FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_shtar_people_history on public.g_shtar_people;
create trigger g_shtar_people_history AFTER INSERT OR DELETE OR UPDATE ON public.g_shtar_people FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_shtar_people;
create trigger a_lww_guard BEFORE UPDATE ON public.g_shtar_people FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_shtar_calls_history on public.g_shtar_calls;
create trigger g_shtar_calls_history AFTER INSERT OR DELETE OR UPDATE ON public.g_shtar_calls FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_shtar_calls;
create trigger a_lww_guard BEFORE UPDATE ON public.g_shtar_calls FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_shtar_links_history on public.g_shtar_links;
create trigger g_shtar_links_history AFTER INSERT OR DELETE OR UPDATE ON public.g_shtar_links FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_shtar_links;
create trigger a_lww_guard BEFORE UPDATE ON public.g_shtar_links FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_targets_history on public.g_targets;
create trigger g_targets_history AFTER INSERT OR DELETE OR UPDATE ON public.g_targets FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_targets;
create trigger a_lww_guard BEFORE UPDATE ON public.g_targets FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_tasks_history on public.g_tasks;
create trigger g_tasks_history AFTER INSERT OR DELETE OR UPDATE ON public.g_tasks FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_tasks;
create trigger a_lww_guard BEFORE UPDATE ON public.g_tasks FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_txns_history on public.g_txns;
create trigger g_txns_history AFTER INSERT OR DELETE OR UPDATE ON public.g_txns FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_txns;
create trigger a_lww_guard BEFORE UPDATE ON public.g_txns FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
drop trigger if exists g_txns_notify on public.g_txns;
create trigger g_txns_notify AFTER INSERT ON public.g_txns FOR EACH ROW EXECUTE FUNCTION g_txns_notify();
drop trigger if exists g_users_history on public.g_users;
create trigger g_users_history AFTER INSERT OR DELETE OR UPDATE ON public.g_users FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_users;
create trigger a_lww_guard BEFORE UPDATE ON public.g_users FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();

-- cron.schedule בשם קיים מעדכן את המשימה ואינו מוסיף שנייה
select cron.schedule('g-dates', '0,30 * * * *', 'select net.http_post(url:=''https://zrftjkghhjhqzopvdzou.supabase.co/functions/v1/sh-gate'', headers:=''{"Content-Type":"application/json"}''::jsonb, body:=jsonb_build_object(''action'',''hook'',''app'',''gius'',''kind'',''dates'',''hook'',(select value #>> ''{}'' from public.sh_keys where key=''hook'')), timeout_milliseconds:=20000)');

-- התראה כשהלוואה הוחזרה במלואה — «נותר להחזיר» ירד לאפס (כמו loanLeft שבאפליקציה, בחודש של היום).
-- g_loan_done — רישום של השרת בלבד (אינו במראה): הלוואה שכבר התריעו עליה; חזרה לחוב (תנועה נמחקה, סכום שונה) — יוצאת ממנו.
create table if not exists public.g_loan_done (
  loan_client_id text primary key references public.g_loans(client_id) on delete cascade,
  done_at timestamptz not null default now()
);
alter table public.g_loan_done enable row level security;
revoke all on public.g_loan_done from anon, authenticated;

create or replace function public.g_loan_left(l public.g_loans, cur text)
returns numeric language sql stable set search_path to 'public' as $$
  with mv as (
    select coalesce(sum(amount) filter (where move_date is null or to_char(move_date, 'YYYY-MM') <= cur), 0) paid
    from g_loan_moves where loan_client_id = l.client_id and not coalesce(deleted, false)
  ), ck as (
    select i, case when jsonb_typeof(l.check_amounts) = 'array' and jsonb_array_length(l.check_amounts) = l.check_count
                   then coalesce((l.check_amounts ->> (i - 1))::numeric, 0) else coalesce(l.check_amount, 0) end a,
           case when l.first_check_month is null then null
                else to_char((l.first_check_month || '-01')::date + make_interval(months => i - 1), 'YYYY-MM') end m
    from generate_series(1, case when l.kind = 'checks' then coalesce(l.check_count, 0) else 0 end) i
  ), pl as (
    select coalesce(sum(coalesce((p ->> 'a')::numeric, 0)), 0) tot, count(*) n
    from jsonb_array_elements(case when l.kind <> 'checks' and jsonb_typeof(l.pay_plan) = 'array'
      and coalesce(l.repay_via, case when coalesce(l.last_check_date::text, l.last_check_month) is not null then 'date' else 'nodate' end) <> 'nodate'
      then l.pay_plan else '[]'::jsonb end) p
  )
  select greatest(0,
    greatest(coalesce(l.amount, 0),
      case when l.kind = 'checks' then (select coalesce(sum(a), 0) from ck)
           when (select n from pl) > 0 then (select tot from pl)
           else coalesce(l.repay_total, 0) end)
    - case when l.kind = 'checks' then greatest((select paid from mv), (select coalesce(sum(a), 0) from ck where m is not null and m <= cur))
           else (select paid from mv) end)
$$;

create or replace function public.g_loans_done_check()
returns void language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare r record; cur text := to_char(now() at time zone 'Asia/Jerusalem', 'YYYY-MM');
begin
  delete from g_loan_done d using g_loans l
   where l.client_id = d.loan_client_id and (coalesce(l.deleted, false) or g_loan_left(l, cur) > 0);
  for r in select l.* from g_loans l
            where not coalesce(l.deleted, false) and coalesce(l.amount, 0) > 0
              and not exists (select 1 from g_loan_done d where d.loan_client_id = l.client_id)
              and g_loan_left(l, cur) <= 0 loop
    insert into g_loan_done (loan_client_id) values (r.client_id) on conflict do nothing;
    perform net.http_post(
      url := 'https://zrftjkghhjhqzopvdzou.supabase.co/functions/v1/sh-gate',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object('action', 'hook', 'app', 'gius', 'kind', 'txn',
        'hook', (select value #>> '{}' from sh_keys where key = 'hook'),
        'title', 'הלוואה הוחזרה במלואה',
        'body', coalesce(nullif(r.lender, ''), 'הלוואה') || ' · ' || to_char(r.amount, 'FM999,999,990') || ' ₪',
        -- לחיצה — ההלוואה פתוחה
        'url', '?go=loan:' || r.client_id),
      timeout_milliseconds := 20000);
  end loop;
end $$;
revoke all on function public.g_loans_done_check() from public, anon, authenticated;


-- שדות החובה של טופס ההלוואה וטופס התנועה («כלל חובה — גם במסד» בטבלת התשתית) — מה ש-check אינו יכול לנסח:
-- שדה שבשורות ישנות הוא ריק — חובה בשורה חדשה, וערך שיש אינו נמחק; ושינוי בקרן של הלוואה שיש לה דמי התפשרות — רק עם התשובה ממתי הוא משפיע:
-- `fee_now` בתנועה, `fee_base` בהלוואה, ובכל תשובה `fee_at` חדש. ההודעות — אלה שבטופס, והשאלה ממתי — זו שבחלון (`feeAsk`), מילה במילה; מה לרשום — ב-hint. upsert על שורה קיימת מפעיל קודם את ההוספה — ולכן שורה קיימת נבדקת רק בעדכון.
-- סכום בהודעה — כמו ils שב-app/domain.js
create or replace function public.g_ils(n numeric) returns text language sql immutable set search_path = '' as $$
  select E'\u200f' || to_char(round(coalesce(n, 0)), 'FM999,999,999,990') || E'\u00a0\u200f₪' $$;
revoke all on function public.g_ils(numeric) from public, anon;
grant execute on function public.g_ils(numeric) to authenticated, service_role;
create or replace function public.g_loans_req_trg() returns trigger language plpgsql set search_path = '' as $$
declare ins boolean := tg_op = 'INSERT';
begin
  if ins and exists (select 1 from public.g_loans x where x.client_id = new.client_id) then return new; end if;
  if new.deleted then return new; end if;
  if coalesce(new.amount, 0) <= 0 and (ins or old.amount > 0) then
    raise exception 'נא להזין סכום גדול מאפס' using errcode = '23514'; end if;
  if new.taken_date is null and new.taken_month is null and (ins or old.taken_date is not null or old.taken_month is not null) then
    raise exception 'נא לבחור תאריך לקיחה — תאריך מלא או חודש' using errcode = '23514'; end if;
  if new.status is null and (ins or old.status is not null) then
    raise exception 'נא לבחור סטטוס' using errcode = '23514'; end if;
  if new.kind = 'checks' and new.first_check_month is null and (ins or old.kind <> 'checks' or old.first_check_month is not null) then
    raise exception 'נא לבחור את חודש התשלום הראשון' using errcode = '23514'; end if;
  if not ins and not old.deleted and new.amount is distinct from old.amount and new.fee_at is not distinct from old.fee_at
     and ((old.kind = 'long' and old.settle_pct > 0) or (old.broker_client_id is not null and old.broker_pct > 0))
     and ((new.kind = 'long' and new.settle_pct > 0) or (new.broker_client_id is not null and new.broker_pct > 0)) then
    raise exception 'הקרן % מ־% ל־%. ממתי לחשב את דמי ההתפשרות לפי הקרן החדשה? כבר מהחודש · רק מהחודש הבא',
      case when new.amount > coalesce(old.amount, 0) then 'גדלה' else 'קטנה' end, public.g_ils(old.amount), public.g_ils(new.amount)
      using errcode = '23514', hint = 'השאלה למשתמש, כמו בחלון; והתשובה — ב-fee_base (כמו saveLoan ב-app/screens/loans.js) וב-fee_at'; end if;
  return new;
end $$;
create or replace function public.g_loan_moves_req_trg() returns trigger language plpgsql set search_path = '' as $$
declare ins boolean := tg_op = 'INSERT'; l public.g_loans;
begin
  if ins and exists (select 1 from public.g_loan_moves x where x.client_id = new.client_id) then return new; end if;
  if ins and new.deleted then return new; end if;
  if not new.deleted and new.move_date is null and (ins or old.move_date is not null) then
    raise exception 'השדה תאריך אינו תקין. אנא נסה שנית' using errcode = '23514'; end if;
  if not ins and new.deleted = old.deleted and new.amount = old.amount and new.move_date is not distinct from old.move_date then return new; end if;
  select * into l from public.g_loans x where x.client_id = new.loan_client_id;
  if not found or l.deleted or l.kind = 'checks' or not coalesce(l.settle_pct > 0 or (l.broker_client_id is not null and l.broker_pct > 0), false) then return new; end if;
  if new.fee_at is null or (not ins and new.fee_at is not distinct from old.fee_at) then
    raise exception '% ממתי לחשב את דמי ההתפשרות לפי הקרן החדשה? כבר מהחודש · רק מהחודש הבא',
      case when new.deleted then 'מחיקת ההחזר של ' || public.g_ils(new.amount) || ' מגדילה את הקרן.'
           when ins or old.deleted then 'תשלום של ' || public.g_ils(new.amount) || ' מקטין את הקרן.'
           when new.amount is distinct from old.amount then 'סכום התשלום משתנה מ־' || public.g_ils(old.amount) || ' ל־' || public.g_ils(new.amount) || '.'
           else 'תאריך התשלום משתנה.' end
      using errcode = '23514', hint = 'השאלה למשתמש, כמו בחלון; והתשובה — ב-fee_now (ובמחיקה — ב-fee_base של ההלוואה, כמו delLoanMove ב-app/screens/loans.js) וב-fee_at'; end if;
  return new;
end $$;
revoke all on function public.g_loans_req_trg() from public, anon, authenticated;
revoke all on function public.g_loan_moves_req_trg() from public, anon, authenticated;
drop trigger if exists b_req on public.g_loans;
create trigger b_req before insert or update on public.g_loans for each row execute function public.g_loans_req_trg();
drop trigger if exists b_req on public.g_loan_moves;
create trigger b_req before insert or update on public.g_loan_moves for each row execute function public.g_loan_moves_req_trg();

create or replace function public.g_loans_done_trg()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin perform g_loans_done_check(); return null; end $$;

drop trigger if exists g_loan_moves_done on public.g_loan_moves;
create trigger g_loan_moves_done after insert or update or delete on public.g_loan_moves
  for each statement execute function public.g_loans_done_trg();
drop trigger if exists g_loans_done on public.g_loans;
create trigger g_loans_done after insert or update on public.g_loans
  for each statement execute function public.g_loans_done_trg();

-- צ׳ק שחודשו הגיע — ההלוואה נסגרת בלי תנועה; בדיקה יומית ב-11:00 בשעון ישראל (בחורף 09:00 UTC ובקיץ 08:00 — רצה בשתיהן, ופועלת רק ב-11)
select cron.schedule('g-loans-done', '0 8,9 * * *', $$select public.g_loans_done_check() where extract(hour from now() at time zone 'Asia/Jerusalem') = 11$$);

-- תאריכים נוספים של הכרטיסים — ימי הולדת במשפחה, יארצייטים, ימי נישואין ותאריכים אחרים. תאריך של כמה כרטיסים (זוג, אחים) — שורה אחת, ובה המזהים של כולם.
create table if not exists public.g_dates (
  client_id text not null,
  kind text not null,
  label text,
  ddate date not null,
  donor_ids text[] not null,
  deleted boolean not null default false,
  deleted_at timestamp with time zone,
  deleted_by text,
  created_at timestamp with time zone not null default now(),
  updated_at bigint not null,
  constraint g_dates_pkey PRIMARY KEY (client_id),
  constraint g_dates_kind CHECK (kind in ('family','yahrzeit','wed','other')),
  constraint g_dates_donors CHECK (cardinality(donor_ids) > 0)
);
revoke all on table public.g_dates from anon, authenticated;
grant select, insert, update on table public.g_dates to authenticated;
grant all on table public.g_dates to service_role;
alter table public.g_dates enable row level security;
drop policy if exists g_dates_users on public.g_dates;
create policy g_dates_users on public.g_dates as permissive for all to authenticated using ((select g_is_user())) with check ((select g_is_user()));
drop trigger if exists g_dates_history on public.g_dates;
create trigger g_dates_history AFTER INSERT OR DELETE OR UPDATE ON public.g_dates FOR EACH ROW EXECUTE FUNCTION sh_history_log('client_id');
drop trigger if exists a_lww_guard on public.g_dates;
create trigger a_lww_guard BEFORE UPDATE ON public.g_dates FOR EACH ROW EXECUTE FUNCTION sh_lww_guard();
