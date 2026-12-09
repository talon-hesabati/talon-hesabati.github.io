-- =====================================================================
-- Talonlar MAŞIN NÖMRƏSİ (+ buraxılış ili) üzrə tutuşdurulur
--   1) Eyni maşın nömrəsi, son 60 gün, il eyni və ya birində boş  -> eyni talon
--      (talon nömrəsi fərqli oxunsa da; fərq "yoxlanmalı" + qeyd kimi düşür)
--   2) Maşın nömrəsi ilə tapılmadısa -> talon nömrəsi ilə
--   3) Heç biri -> yeni talon
--   Eyni anda gələn iki şəkil iki talon yaratmasın deyə yazılar növbə ilə gedir.
-- Mövcud talonlara toxunmur, yalnız bundan sonra gələn şəkillərə təsir edir.
-- Supabase Studio > SQL Editor-da bir dəfə işlədin.
-- =====================================================================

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

-- Yoxlama (yalnız oxuyur): son 60 gündə eyni maşın nömrəsi ilə bir neçə talon.
-- Bunlar köhnə qaydadan qalan dublikatlardır; birləşdirmək ayrıca addımdır.
select t.plate, count(*) as talon_sayi,
       string_agg(coalesce(t.talon_no, '—') || ' (id ' || t.id || ')', ', ' order by t.created_at) as talonlar
  from public.talons t
 where t.plate is not null and t.created_at > now() - interval '60 days'
 group by t.plate
having count(*) > 1
 order by count(*) desc, t.plate;
