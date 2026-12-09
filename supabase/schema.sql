-- =====================================================================
-- Talon hesabatı — Supabase sxemi (v1)
-- Bir dəfə SQL Editor-da işə salın. Təkrar işə salmaq təhlükəsizdir
-- (hər şey "if not exists" / "or replace" ilə yazılıb).
--
-- !!! İşə salmazdan əvvəl ən aşağıda MUSTERI_EMAIL yerinə müştərinin
--     sayta giriş email-ini yazın.
-- =====================================================================

-- ---------- Ayarlar (tək sətir) ----------
create table if not exists public.settings (
  id            smallint primary key default 1 check (id = 1),
  owner_email   text,                                   -- sayta yalnız bu email girə bilər
  report_times  time[] not null default array['20:00'::time],
  timezone      text not null default 'Asia/Baku',
  wa_instance   text,                                   -- WAMedia instance adı
  owner_jid     text,                                   -- müştərinin öz nömrəsi (99450...@s.whatsapp.net)
  site_url      text,                                   -- hesabat mesajındakı link üçün
  updated_at    timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;
alter table public.settings add column if not exists wa_state text;              -- open | close | connecting
alter table public.settings add column if not exists wa_checked_at timestamptz;

-- ---------- Kontaktlar və qruplar ----------
create table if not exists public.contacts (
  jid              text primary key,                    -- 99450...@s.whatsapp.net | ...@g.us | ...@lid
  name             text,
  is_group         boolean not null default false,
  selected         boolean not null default true,       -- true = gələn talonlar analiz olunur (yeni kontakt avtomatik yanılı)
  last_message_at  timestamptz,
  created_at       timestamptz not null default now()
);

-- ---------- Talonlar ----------
create sequence if not exists public.talon_seq;

create table if not exists public.talons (
  id            bigint generated always as identity primary key,
  seq           integer unique,                         -- ümumi sıra nömrəsi (ilk dəfə GƏLƏNDƏ verilir)
  talon_no      text unique,                            -- MF18745802
  plate         text,                                   -- 44CJ193
  brand_model   text,
  first_in_at   timestamptz,
  needs_review  boolean not null default false,         -- AI əmin deyil / əl ilə yoxlanmalı
  note          text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------- Hadisələr: gəldi (in) / atıldı (out) ----------
create table if not exists public.talon_events (
  id             bigint generated always as identity primary key,
  talon_id       bigint not null references public.talons(id) on delete cascade,
  direction      text not null check (direction in ('in','out')),
  chat_jid       text,
  chat_name      text,
  wa_message_id  text unique,
  file_sha256    text,
  happened_at    timestamptz not null default now(),
  day            date not null,                         -- Bakı vaxtı ilə gün (trigger doldurur)
  is_manual      boolean not null default false,
  created_at     timestamptz not null default now()
);
create index if not exists talon_events_day_idx    on public.talon_events(day);
create index if not exists talon_events_sha_idx    on public.talon_events(file_sha256);
create index if not exists talon_events_talon_idx  on public.talon_events(talon_id);

-- ---------- Gün qeydləri ----------
create table if not exists public.daily_notes (
  day         date primary key,
  body        text not null default '',
  updated_at  timestamptz not null default now()
);

-- ---------- Göndərilən hesabatlar ----------
create table if not exists public.daily_reports (
  id         bigint generated always as identity primary key,
  day        date not null,
  slot       time not null,
  status     text not null default 'pending' check (status in ('pending','sent','failed')),
  in_count   integer,
  out_count  integer,
  left_count integer,
  message    text,
  error      text,
  sent_at    timestamptz,
  created_at timestamptz not null default now(),
  unique (day, slot)
);

-- ---------- Qəbul jurnalı (təkrar webhook-ların qarşısını alır) ----------
create table if not exists public.ingest_log (
  wa_message_id  text primary key,
  status         text not null,          -- matched | created | skipped | pending_ocr
  reason         text,
  created_at     timestamptz not null default now()
);

-- =====================================================================
-- Köməkçi funksiyalar və triggerlər
-- =====================================================================
create or replace function public.local_tz() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select timezone from settings where id = 1), 'Asia/Baku')
$$;

create or replace function public.norm_code(t text) returns text
language sql immutable as $$
  select nullif(upper(regexp_replace(coalesce(t,''), '[^A-Za-z0-9]', '', 'g')), '')
$$;

create or replace function public.tg_event_day() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.day := (new.happened_at at time zone local_tz())::date;
  if new.direction = 'in' then
    update talons
       set seq = coalesce(seq, nextval('talon_seq')),
           first_in_at = least(coalesce(first_in_at, new.happened_at), new.happened_at),
           updated_at = now()
     where id = new.talon_id;
  end if;
  return new;
end $$;
drop trigger if exists talon_events_day on public.talon_events;
create trigger talon_events_day before insert or update of happened_at on public.talon_events
  for each row execute function public.tg_event_day();

create or replace function public.tg_talon_norm() returns trigger
language plpgsql as $$
begin
  new.talon_no := norm_code(new.talon_no);
  new.plate := norm_code(new.plate);
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists talons_norm on public.talons;
create trigger talons_norm before insert or update on public.talons
  for each row execute function public.tg_talon_norm();

-- =====================================================================
-- Sayt üçün view-lar
-- =====================================================================
create or replace view public.v_events with (security_invoker = true) as
select e.id, e.day, e.direction, e.happened_at, e.is_manual, e.wa_message_id,
       e.chat_jid, coalesce(c.name, e.chat_name, e.chat_jid) as chat_name,
       t.id as talon_id, t.seq, t.talon_no, t.plate, t.brand_model, t.needs_review,
       exists (select 1 from talon_events o where o.talon_id = t.id and o.direction = 'out') as is_sent
  from talon_events e
  join talons t on t.id = e.talon_id
  left join contacts c on c.jid = e.chat_jid;

create or replace view public.v_talons with (security_invoker = true) as
select t.*,
       fi.chat_name   as from_name,
       fi.day         as in_day,
       fi.happened_at as in_at,
       coalesce(o.cnt, 0)   as out_count,
       o.last_out_at,
       o.first_out_day,
       (coalesce(o.cnt, 0) = 0 and t.seq is not null) as is_left
  from talons t
  left join lateral (
    select coalesce(c.name, e.chat_name, e.chat_jid) as chat_name, e.day, e.happened_at
      from talon_events e left join contacts c on c.jid = e.chat_jid
     where e.talon_id = t.id and e.direction = 'in'
     order by e.happened_at limit 1) fi on true
  left join lateral (
    select count(*) as cnt, max(happened_at) as last_out_at, min(day) as first_out_day
      from talon_events e where e.talon_id = t.id and e.direction = 'out') o on true;

create or replace view public.v_day_totals with (security_invoker = true) as
select day,
       count(distinct talon_id) filter (where direction = 'in')  as in_count,
       count(distinct talon_id) filter (where direction = 'out') as out_count,
       count(*)                 filter (where direction = 'out') as out_times
  from talon_events
 group by day;

-- Bir günün tam hesabatı (həm sayt, həm WhatsApp mesajı üçün)
create or replace function public.day_report(d date) returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'day', d,
    'in_count',  (select count(distinct talon_id) from talon_events where day = d and direction = 'in'),
    'out_count', (select count(distinct talon_id) from talon_events where day = d and direction = 'out'),
    'out_times', (select count(*) from talon_events where day = d and direction = 'out'),
    'left_today', (select count(distinct e.talon_id) from talon_events e
                    where e.day = d and e.direction = 'in'
                      and not exists (select 1 from talon_events o
                                       where o.talon_id = e.talon_id and o.direction = 'out')),
    'left_total', (select count(*) from talons t
                    where t.seq is not null
                      and not exists (select 1 from talon_events o
                                       where o.talon_id = t.id and o.direction = 'out')),
    'incoming', coalesce((select jsonb_agg(jsonb_build_object(
                    'seq', v.seq, 'name', v.chat_name, 'plate', v.plate, 'talon_no', v.talon_no,
                    'at', v.happened_at, 'is_sent', v.is_sent) order by v.happened_at)
                  from v_events v where v.day = d and v.direction = 'in'), '[]'::jsonb),
    'outgoing', coalesce((select jsonb_agg(jsonb_build_object(
                    'name', v.chat_name, 'plate', v.plate, 'talon_no', v.talon_no,
                    'at', v.happened_at) order by v.happened_at)
                  from v_events v where v.day = d and v.direction = 'out'), '[]'::jsonb),
    'note', (select body from daily_notes where day = d)
  )
$$;

-- =====================================================================
-- n8n üçün funksiyalar (yalnız service_role)
-- =====================================================================

-- 1) Şəkil gəldi: təkrar? seçilməyib? hash ilə tanınır? yoxsa AI lazımdır?
create or replace function public.ingest_precheck(
  p_msg_id text, p_chat_jid text, p_chat_name text, p_is_group boolean,
  p_direction text, p_sha text, p_ts timestamptz
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_owner text;
  v_selected boolean;
  v_talon bigint;
begin
  if exists (select 1 from ingest_log where wa_message_id = p_msg_id and status <> 'pending_ocr') then
    return jsonb_build_object('action', 'skip', 'reason', 'duplicate_message');
  end if;

  -- kontaktı yadda saxla (adı yalnız gələn mesajdan götürürük: fromMe-də pushName müştərinin öz adıdır)
  insert into contacts (jid, name, is_group, last_message_at)
  values (p_chat_jid, case when p_direction = 'in' and not p_is_group then nullif(p_chat_name, '') end,
          p_is_group, p_ts)
  on conflict (jid) do update
     set name = coalesce(contacts.name, excluded.name),
         last_message_at = greatest(contacts.last_message_at, excluded.last_message_at);

  select owner_jid into v_owner from settings where id = 1;
  if v_owner is not null and p_chat_jid = v_owner then
    insert into ingest_log values (p_msg_id, 'skipped', 'self_chat') on conflict (wa_message_id) do update set status = 'skipped', reason = 'self_chat';
    return jsonb_build_object('action', 'skip', 'reason', 'self_chat');
  end if;

  if p_direction = 'in' then
    select selected into v_selected from contacts where jid = p_chat_jid;
    if not coalesce(v_selected, false) then
      insert into ingest_log values (p_msg_id, 'skipped', 'not_selected') on conflict (wa_message_id) do update set status = 'skipped', reason = 'not_selected';
      return jsonb_build_object('action', 'skip', 'reason', 'not_selected');
    end if;
  end if;

  -- forward olunan şəkil eyni hash-ı daşıyır
  if p_sha is not null then
    select talon_id into v_talon from talon_events
     where file_sha256 = p_sha order by happened_at limit 1;
    if v_talon is not null then
      if p_direction = 'in' then
        insert into ingest_log values (p_msg_id, 'skipped', 'same_image_again') on conflict (wa_message_id) do update set status = 'skipped', reason = 'same_image_again';
        return jsonb_build_object('action', 'skip', 'reason', 'same_image_again');
      end if;
      insert into talon_events (talon_id, direction, chat_jid, wa_message_id, file_sha256, happened_at)
      values (v_talon, 'out', p_chat_jid, p_msg_id, p_sha, p_ts)
      on conflict (wa_message_id) do nothing;
      insert into ingest_log values (p_msg_id, 'matched', 'sha256') on conflict (wa_message_id) do update set status = 'matched', reason = 'sha256';
      return jsonb_build_object('action', 'matched', 'talon_id', v_talon);
    end if;
  end if;

  insert into ingest_log values (p_msg_id, 'pending_ocr', null) on conflict (wa_message_id) do nothing;
  return jsonb_build_object('action', 'need_ocr');
end $$;

-- 2) AI şəkli oxudu: talonu tap/yarat və hadisəni yaz
create or replace function public.ingest_talon(
  p_msg_id text, p_chat_jid text, p_direction text, p_sha text, p_ts timestamptz,
  p_is_talon boolean, p_talon_no text, p_plate text, p_brand text, p_confident boolean
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_no    text := norm_code(p_talon_no);
  v_plate text := norm_code(p_plate);
  v_talon bigint;
  v_status text := 'matched';
begin
  if not coalesce(p_is_talon, false) or (v_no is null and v_plate is null) then
    insert into ingest_log values (p_msg_id, 'skipped', 'not_a_talon')
      on conflict (wa_message_id) do update set status = 'skipped', reason = 'not_a_talon';
    return jsonb_build_object('action', 'skip', 'reason', 'not_a_talon');
  end if;

  if v_no is not null then
    select id into v_talon from talons where talon_no = v_no;
  end if;
  if v_talon is null and v_plate is not null then
    -- talon nömrəsi oxunmayıbsa: eyni nişanlı, hələ atılmamış ən son talon
    select t.id into v_talon from talons t
     where t.plate = v_plate
       and (v_no is null or t.talon_no is null)
     order by t.created_at desc limit 1;
  end if;

  if v_talon is null then
    insert into talons (talon_no, plate, brand_model, needs_review)
    values (v_no, v_plate, nullif(p_brand, ''),
            not coalesce(p_confident, false) or v_no is null or p_direction = 'out')
    returning id into v_talon;
    v_status := 'created';
  else
    update talons set
      talon_no    = coalesce(talon_no, v_no),
      plate       = coalesce(plate, v_plate),
      brand_model = coalesce(brand_model, nullif(p_brand, ''))
     where id = v_talon;
  end if;

  insert into talon_events (talon_id, direction, chat_jid, wa_message_id, file_sha256, happened_at)
  values (v_talon, p_direction, p_chat_jid, p_msg_id, p_sha, p_ts)
  on conflict (wa_message_id) do nothing;

  insert into ingest_log values (p_msg_id, v_status, 'ocr')
    on conflict (wa_message_id) do update set status = v_status, reason = 'ocr';
  return jsonb_build_object('action', v_status, 'talon_id', v_talon);
end $$;

-- 3) Hesabat vaxtı çatıb? (hər 5 dəqiqədən bir çağırılır; eyni slot iki dəfə qaytarılmır)
create or replace function public.claim_due_report() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_now  timestamp := now() at time zone local_tz();
  v_slot time;
  v_id   bigint;
begin
  select max(u.slot) into v_slot
    from settings s, unnest(s.report_times) as u(slot)
   where s.id = 1 and u.slot <= v_now::time;
  if v_slot is null then return null; end if;

  insert into daily_reports (day, slot) values (v_now::date, v_slot)
  on conflict (day, slot) do nothing
  returning id into v_id;
  if v_id is null then return null; end if;

  return jsonb_build_object('report_id', v_id, 'day', v_now::date, 'slot', v_slot)
      || jsonb_build_object('settings', (select to_jsonb(s) - 'owner_email' from settings s where id = 1));
end $$;

-- =====================================================================
-- Sayt üçün funksiya: əl ilə talon əlavə etmək
-- =====================================================================
create or replace function public.add_manual_event(
  p_direction text, p_plate text, p_talon_no text, p_chat_name text, p_at timestamptz default now()
) returns bigint
language plpgsql security invoker set search_path = public as $$
declare
  v_no text := norm_code(p_talon_no);
  v_plate text := norm_code(p_plate);
  v_talon bigint;
begin
  if p_direction not in ('in','out') then raise exception 'direction'; end if;
  if v_no is null and v_plate is null then raise exception 'plate_or_talon_required'; end if;
  if v_no is not null then select id into v_talon from talons where talon_no = v_no; end if;
  if v_talon is null and v_plate is not null then
    select id into v_talon from talons where plate = v_plate order by created_at desc limit 1;
  end if;
  if v_talon is null then
    insert into talons (talon_no, plate) values (v_no, v_plate) returning id into v_talon;
  end if;
  insert into talon_events (talon_id, direction, chat_name, happened_at, is_manual)
  values (v_talon, p_direction, nullif(p_chat_name, ''), p_at, true);
  return v_talon;
end $$;

-- =====================================================================
-- Təhlükəsizlik (RLS): sayta yalnız settings.owner_email girə bilər
-- =====================================================================
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from settings
     where id = 1 and owner_email is not null
       and lower(owner_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;

alter table public.settings      enable row level security;
alter table public.contacts      enable row level security;
alter table public.talons        enable row level security;
alter table public.talon_events  enable row level security;
alter table public.daily_notes   enable row level security;
alter table public.daily_reports enable row level security;
alter table public.ingest_log    enable row level security;

drop policy if exists owner_select on public.settings;
drop policy if exists owner_update on public.settings;
create policy owner_select on public.settings for select to authenticated using (is_owner());
create policy owner_update on public.settings for update to authenticated using (is_owner()) with check (is_owner());

drop policy if exists owner_all on public.contacts;
create policy owner_all on public.contacts for all to authenticated using (is_owner()) with check (is_owner());
drop policy if exists owner_all on public.talons;
create policy owner_all on public.talons for all to authenticated using (is_owner()) with check (is_owner());
drop policy if exists owner_all on public.talon_events;
create policy owner_all on public.talon_events for all to authenticated using (is_owner()) with check (is_owner());
drop policy if exists owner_all on public.daily_notes;
create policy owner_all on public.daily_notes for all to authenticated using (is_owner()) with check (is_owner());
drop policy if exists owner_select on public.daily_reports;
create policy owner_select on public.daily_reports for select to authenticated using (is_owner());
-- ingest_log: siyasət yoxdur → yalnız service_role (n8n) görür

-- Funksiya icazələri
revoke all on function public.ingest_precheck(text,text,text,boolean,text,text,timestamptz) from public, anon, authenticated;
revoke all on function public.ingest_talon(text,text,text,text,timestamptz,boolean,text,text,text,boolean) from public, anon, authenticated;
revoke all on function public.claim_due_report() from public, anon, authenticated;
grant execute on function public.ingest_precheck(text,text,text,boolean,text,text,timestamptz) to service_role;
grant execute on function public.ingest_talon(text,text,text,text,timestamptz,boolean,text,text,text,boolean) to service_role;
grant execute on function public.claim_due_report() to service_role;

revoke all on function public.day_report(date) from public, anon;
revoke all on function public.add_manual_event(text,text,text,text,timestamptz) from public, anon;
grant execute on function public.day_report(date) to authenticated, service_role;
grant execute on function public.add_manual_event(text,text,text,text,timestamptz) to authenticated, service_role;

revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on sequence public.talon_seq to authenticated, service_role;
-- settings: sayt yalnız hesabat saatlarını dəyişə bilər (email / WhatsApp sahələri yox)
revoke insert, update, delete on public.settings from authenticated;
grant update (report_times, updated_at) on public.settings to authenticated;

-- =====================================================================
-- v2 (2026-12-08): maşının ili, eyni şəklin təkrarı, müştərilərə gün sonu mesajı, Excel saxlama yeri
-- =====================================================================
-- ---------- 1) Maşının ili ----------
alter table public.talons add column if not exists car_year smallint;

-- ---------- 2) Eyni şəkil yenə gəlibsə: kimdən, hansı talon, nə vaxt ----------
alter table public.ingest_log add column if not exists chat_jid    text;
alter table public.ingest_log add column if not exists talon_id    bigint;
alter table public.ingest_log add column if not exists happened_at timestamptz;

-- ---------- 3) Müştəri mesajları: ayarlar və jurnal ----------
alter table public.settings add column if not exists customer_msg_mode text not null default 'off';
alter table public.settings add column if not exists customer_msg_time time not null default '18:30';
-- bu nömrələrə müştəri mesajı getmir (müştərinin öz nömrələri)
alter table public.settings add column if not exists customer_msg_skip text[] not null
  default array['994508991793', '994507766764'];
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'settings_customer_msg_mode_chk') then
    alter table public.settings add constraint settings_customer_msg_mode_chk
      check (customer_msg_mode in ('off', 'preview', 'live'));
  end if;
end $$;

create table if not exists public.customer_messages (
  id         bigint generated always as identity primary key,
  day        date not null,
  chat_jid   text not null,
  mode       text not null,                       -- preview: sahibinə sınaq | live: müştəriyə
  status     text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  message    text,
  error      text,
  sent_at    timestamptz,
  created_at timestamptz not null default now(),
  unique (day, chat_jid, mode)
);
alter table public.customer_messages enable row level security;
drop policy if exists owner_select on public.customer_messages;
create policy owner_select on public.customer_messages for select to authenticated using (is_owner());
grant select on public.customer_messages to authenticated;

-- ---------- View-lar: ili də göstər ----------
create or replace view public.v_events with (security_invoker = true) as
select e.id, e.day, e.direction, e.happened_at, e.is_manual, e.wa_message_id,
       e.chat_jid, coalesce(c.name, e.chat_name, e.chat_jid) as chat_name,
       t.id as talon_id, t.seq, t.talon_no, t.plate, t.brand_model, t.needs_review,
       exists (select 1 from talon_events o where o.talon_id = t.id and o.direction = 'out') as is_sent,
       t.car_year
  from talon_events e
  join talons t on t.id = e.talon_id
  left join contacts c on c.jid = e.chat_jid;

drop view if exists public.v_talons;
create view public.v_talons with (security_invoker = true) as
select t.*,
       fi.chat_name   as from_name,
       fi.day         as in_day,
       fi.happened_at as in_at,
       coalesce(o.cnt, 0)   as out_count,
       o.last_out_at,
       o.first_out_day,
       (coalesce(o.cnt, 0) = 0 and t.seq is not null) as is_left
  from talons t
  left join lateral (
    select coalesce(c.name, e.chat_name, e.chat_jid) as chat_name, e.day, e.happened_at
      from talon_events e left join contacts c on c.jid = e.chat_jid
     where e.talon_id = t.id and e.direction = 'in'
     order by e.happened_at limit 1) fi on true
  left join lateral (
    select count(*) as cnt, max(happened_at) as last_out_at, min(day) as first_out_day
      from talon_events e where e.talon_id = t.id and e.direction = 'out') o on true;
grant select on public.v_talons to authenticated, service_role;
grant select on public.v_events to authenticated, service_role;

-- ---------- Precheck: eyni şəklin təkrarını kim/hansı talon ilə yadda saxla ----------
create or replace function public.ingest_precheck(
  p_msg_id text, p_chat_jid text, p_chat_name text, p_is_group boolean,
  p_direction text, p_sha text, p_ts timestamptz
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_owner text;
  v_selected boolean;
  v_talon bigint;
begin
  if exists (select 1 from ingest_log where wa_message_id = p_msg_id and status <> 'pending_ocr') then
    return jsonb_build_object('action', 'skip', 'reason', 'duplicate_message');
  end if;

  insert into contacts (jid, name, is_group, last_message_at)
  values (p_chat_jid, case when p_direction = 'in' and not p_is_group then nullif(p_chat_name, '') end,
          p_is_group, p_ts)
  on conflict (jid) do update
     set name = coalesce(contacts.name, excluded.name),
         last_message_at = greatest(contacts.last_message_at, excluded.last_message_at);

  select owner_jid into v_owner from settings where id = 1;
  if v_owner is not null and p_chat_jid = v_owner then
    insert into ingest_log values (p_msg_id, 'skipped', 'self_chat') on conflict (wa_message_id) do update set status = 'skipped', reason = 'self_chat';
    return jsonb_build_object('action', 'skip', 'reason', 'self_chat');
  end if;

  if p_direction = 'in' then
    select selected into v_selected from contacts where jid = p_chat_jid;
    if not coalesce(v_selected, false) then
      insert into ingest_log values (p_msg_id, 'skipped', 'not_selected') on conflict (wa_message_id) do update set status = 'skipped', reason = 'not_selected';
      return jsonb_build_object('action', 'skip', 'reason', 'not_selected');
    end if;
  end if;

  if p_sha is not null then
    select talon_id into v_talon from talon_events
     where file_sha256 = p_sha order by happened_at limit 1;
    if v_talon is not null then
      if p_direction = 'in' then
        insert into ingest_log (wa_message_id, status, reason, chat_jid, talon_id, happened_at)
        values (p_msg_id, 'skipped', 'same_image_again', p_chat_jid, v_talon, p_ts)
        on conflict (wa_message_id) do update
           set status = 'skipped', reason = 'same_image_again',
               chat_jid = excluded.chat_jid, talon_id = excluded.talon_id, happened_at = excluded.happened_at;
        return jsonb_build_object('action', 'skip', 'reason', 'same_image_again');
      end if;
      insert into talon_events (talon_id, direction, chat_jid, wa_message_id, file_sha256, happened_at)
      values (v_talon, 'out', p_chat_jid, p_msg_id, p_sha, p_ts)
      on conflict (wa_message_id) do nothing;
      insert into ingest_log values (p_msg_id, 'matched', 'sha256') on conflict (wa_message_id) do update set status = 'matched', reason = 'sha256';
      return jsonb_build_object('action', 'matched', 'talon_id', v_talon);
    end if;
  end if;

  insert into ingest_log values (p_msg_id, 'pending_ocr', null) on conflict (wa_message_id) do nothing;
  return jsonb_build_object('action', 'need_ocr');
end $$;

-- ---------- AI oxudu: ili də yaz ----------
drop function if exists public.ingest_talon(text,text,text,text,timestamptz,boolean,text,text,text,boolean);
-- Maşın nömrəsi (+ il) üzrə tutuşdurma: bax MASIN_NOMRESI.sql
create index if not exists talons_plate_idx on public.talons (plate);

create or replace function public.ingest_talon(
  p_msg_id text, p_chat_jid text, p_direction text, p_sha text, p_ts timestamptz,
  p_is_talon boolean, p_talon_no text, p_plate text, p_brand text, p_confident boolean,
  p_year integer default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_no     text := norm_code(p_talon_no);
  v_plate  text := norm_code(p_plate);
  v_year   smallint := case when p_year between 1950 and extract(year from now())::int + 1 then p_year end;
  v_no_ok  boolean;
  v_talon  bigint;
  v_t      talons%rowtype;
  v_note   text;
  v_review boolean := false;
  v_status text := 'matched';
begin
  if not coalesce(p_is_talon, false) or (v_no is null and v_plate is null) then
    insert into ingest_log values (p_msg_id, 'skipped', 'not_a_talon')
      on conflict (wa_message_id) do update set status = 'skipped', reason = 'not_a_talon';
    return jsonb_build_object('action', 'skip', 'reason', 'not_a_talon');
  end if;

  v_no_ok := v_no ~ '^[A-Z]{2}[0-9]{8}$';

  -- eyni anda gələn şəkillər növbə ilə yazılsın (dublikat talon olmasın)
  perform pg_advisory_xact_lock(hashtext('talon_ingest'));

  -- 1) Maşın nömrəsi (+ il) üzrə, son 60 gün
  if v_plate is not null then
    select t.id into v_talon from talons t
     where t.plate = v_plate
       and t.created_at > now() - interval '60 days'
       and (v_year is null or t.car_year is null or t.car_year = v_year)
     order by t.created_at desc limit 1;

    if v_talon is null and v_year is not null and exists (
         select 1 from talons t
          where t.plate = v_plate and t.created_at > now() - interval '60 days'
            and t.car_year is not null and t.car_year <> v_year) then
      v_review := true;
      v_note := 'Eyni maşın nömrəsi, fərqli il (' || v_year || ') - yoxlayın';
    end if;
  end if;

  -- 2) Talon nömrəsi üzrə
  if v_talon is null and v_no is not null then
    select id into v_talon from talons where talon_no = v_no;
    if v_talon is not null and v_plate is not null then
      select * into v_t from talons where id = v_talon;
      if v_t.plate is not null and v_t.plate <> v_plate then
        v_review := true;
        v_note := 'Maşın nömrəsi fərqli oxundu: ' || v_plate;
      end if;
    end if;
  end if;

  -- 3) Yeni talon
  if v_talon is null then
    insert into talons (talon_no, plate, brand_model, car_year, needs_review, note)
    values (v_no, v_plate, nullif(p_brand, ''), v_year,
            v_review or not coalesce(p_confident, false) or v_no is null or p_direction = 'out',
            v_note)
    returning id into v_talon;
    v_status := 'created';
  else
    select * into v_t from talons where id = v_talon;

    -- talon nömrəsi fərqli oxunubsa: yaxşı formatlı nömrə köhnə pis nömrəni əvəz edir
    if v_no is not null and v_t.talon_no is not null and v_t.talon_no <> v_no then
      if v_no_ok and v_t.talon_no !~ '^[A-Z]{2}[0-9]{8}$'
         and not exists (select 1 from talons where talon_no = v_no) then
        update talons set talon_no = v_no where id = v_talon;
      else
        v_review := true;
        v_note := concat_ws('; ', v_note, 'Talon nömrəsi fərqli oxundu: ' || v_no);
      end if;
    end if;

    update talons set
      talon_no     = coalesce(talon_no,
                       case when not exists (select 1 from talons where talon_no = v_no) then v_no end),
      plate        = coalesce(plate, v_plate),
      brand_model  = coalesce(brand_model, nullif(p_brand, '')),
      car_year     = coalesce(car_year, v_year),
      needs_review = needs_review or v_review,
      note         = case when v_note is null then note else concat_ws('; ', note, v_note) end,
      updated_at   = now()
     where id = v_talon;
  end if;

  insert into talon_events (talon_id, direction, chat_jid, wa_message_id, file_sha256, happened_at)
  values (v_talon, p_direction, p_chat_jid, p_msg_id, p_sha, p_ts)
  on conflict (wa_message_id) do nothing;

  insert into ingest_log values (p_msg_id, v_status, 'ocr')
    on conflict (wa_message_id) do update set status = v_status, reason = 'ocr';
  return jsonb_build_object('action', v_status, 'talon_id', v_talon);
end $$;
revoke all on function public.ingest_talon(text,text,text,text,timestamptz,boolean,text,text,text,boolean,integer) from public, anon, authenticated;
grant execute on function public.ingest_talon(text,text,text,text,timestamptz,boolean,text,text,text,boolean,integer) to service_role;

-- ---------- Əl ilə əlavə: ili də ----------
drop function if exists public.add_manual_event(text,text,text,text,timestamptz);
create or replace function public.add_manual_event(
  p_direction text, p_plate text, p_talon_no text, p_chat_name text, p_at timestamptz default now(),
  p_year integer default null
) returns bigint
language plpgsql security invoker set search_path = public as $$
declare
  v_no text := norm_code(p_talon_no);
  v_plate text := norm_code(p_plate);
  v_year smallint := case when p_year between 1950 and extract(year from now())::int + 1 then p_year end;
  v_talon bigint;
begin
  if p_direction not in ('in','out') then raise exception 'direction'; end if;
  if v_no is null and v_plate is null then raise exception 'plate_or_talon_required'; end if;
  if v_no is not null then select id into v_talon from talons where talon_no = v_no; end if;
  if v_talon is null and v_plate is not null then
    select id into v_talon from talons where plate = v_plate order by created_at desc limit 1;
  end if;
  if v_talon is null then
    insert into talons (talon_no, plate, car_year) values (v_no, v_plate, v_year) returning id into v_talon;
  elsif v_year is not null then
    update talons set car_year = coalesce(car_year, v_year) where id = v_talon;
  end if;
  insert into talon_events (talon_id, direction, chat_name, happened_at, is_manual)
  values (v_talon, p_direction, nullif(p_chat_name, ''), p_at, true);
  return v_talon;
end $$;
revoke all on function public.add_manual_event(text,text,text,text,timestamptz,integer) from public, anon;
grant execute on function public.add_manual_event(text,text,text,text,timestamptz,integer) to authenticated, service_role;

-- ---------- Müştəri mesajları vaxtı çatıb? (gündə bir dəfə, hər rejim üçün) ----------
-- Qaytarır: { day, mode, items:[{ id, jid, received:[...], given:[...] }] } və ya null
create or replace function public.claim_customer_batch() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_now  timestamp := now() at time zone local_tz();
  v_day  date := (now() at time zone local_tz())::date;
  s      settings;
  v_list jsonb;
begin
  select * into s from settings where id = 1;
  if s.customer_msg_mode is null or s.customer_msg_mode = 'off' or v_now::time < s.customer_msg_time then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtext('talon_claim_customer_batch'));
  if exists (select 1 from customer_messages where day = v_day and mode = s.customer_msg_mode) then
    return null;
  end if;

  with ev as (
    select e.chat_jid, e.direction, e.happened_at, t.id as talon_id, t.plate, t.talon_no, t.car_year
      from talon_events e join talons t on t.id = e.talon_id
     where e.day = v_day and e.chat_jid like '%@s.whatsapp.net'
    union all
    select l.chat_jid, 'in', l.happened_at, t.id, t.plate, t.talon_no, t.car_year
      from ingest_log l join talons t on t.id = l.talon_id
     where l.reason = 'same_image_again' and l.chat_jid like '%@s.whatsapp.net'
       and (l.happened_at at time zone local_tz())::date = v_day
  ),
  who as (
    select distinct ev.chat_jid from ev
      left join contacts c on c.jid = ev.chat_jid
     where coalesce(c.selected, true)
       and split_part(ev.chat_jid, '@', 1) <> all (s.customer_msg_skip)
       and ev.chat_jid is distinct from s.owner_jid
  ),
  ins as (
    insert into customer_messages (day, chat_jid, mode)
    select v_day, chat_jid, s.customer_msg_mode from who
    on conflict (day, chat_jid, mode) do nothing
    returning id, chat_jid
  )
  select jsonb_agg(jsonb_build_object(
           'id', i.id, 'jid', i.chat_jid,
           'received', coalesce((select jsonb_agg(jsonb_build_object('talon_id', ev.talon_id, 'plate', ev.plate,
                          'talon_no', ev.talon_no, 'year', ev.car_year, 'at', ev.happened_at) order by ev.happened_at)
                          from ev where ev.chat_jid = i.chat_jid and ev.direction = 'in'), '[]'::jsonb),
           'given', coalesce((select jsonb_agg(jsonb_build_object('talon_id', ev.talon_id, 'plate', ev.plate,
                          'talon_no', ev.talon_no, 'year', ev.car_year, 'at', ev.happened_at) order by ev.happened_at)
                          from ev where ev.chat_jid = i.chat_jid and ev.direction = 'out'), '[]'::jsonb)
         ) order by i.id)
    into v_list from ins i;

  return jsonb_build_object('day', v_day, 'mode', s.customer_msg_mode, 'items', coalesce(v_list, '[]'::jsonb));
end $$;
revoke all on function public.claim_customer_batch() from public, anon, authenticated;
grant execute on function public.claim_customer_batch() to service_role;

-- ---------- Sayt: müştəri mesajı ayarlarını dəyişə bilər ----------
grant update (report_times, customer_msg_mode, customer_msg_time, updated_at) on public.settings to authenticated;

-- ---------- 4) Excel faylı üçün gizli saxlama yeri ----------
insert into storage.buckets (id, name, public)
values ('hesabat', 'hesabat', false)
on conflict (id) do nothing;

-- =====================================================================
-- !!! Müştərinin giriş email-i (sayta yalnız bu email girə biləcək)
-- =====================================================================
update public.settings set owner_email = 'MUSTERI_EMAIL' where id = 1;
