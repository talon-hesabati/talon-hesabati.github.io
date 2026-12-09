-- =====================================================================
-- Köhnə qaydadan qalan dublikat talonları birləşdir
--   Eyni maşın nömrəsi, son 60 gün, il ziddiyyətli deyil -> bir talon.
--   Saxlanan: ən kiçik sıra nömrəli (ilk gələn) talon.
--   Bütün alındı/verildi hadisələri ona keçir, qalan dublikat silinir.
--   Talon nömrəsi: qrupda düzgün formatlı (2 hərf + 8 rəqəm) olan.
--   MF18745802 AI-ın uydurduğu nümunə nömrədir, istifadə olunmur.
--   Birləşən talon "yoxlanmalı" işarələnir, köhnə nömrələr qeydə yazılır.
-- MASIN_NOMRESI.sql-dan SONRA işlədin. Hamısı bir əməliyyatdır.
-- =====================================================================

create temp table if not exists _birlesme (plate text, saxlanan bigint, silinen bigint[], talon_no text);
truncate _birlesme;

do $$
declare
  g        record;
  k        bigint;
  v_best   text;
  v_seq    integer;
  v_first  timestamptz;
  v_year   smallint;
  v_brand  text;
  v_old    text;
begin
  for g in
    select t.plate,
           array_agg(t.id order by t.seq nulls last, t.created_at, t.id) as ids
      from public.talons t
     where t.plate is not null and t.created_at > now() - interval '60 days'
     group by t.plate
    having count(*) > 1 and count(distinct t.car_year) <= 1
  loop
    k := g.ids[1];

    select t.talon_no into v_best from public.talons t
     where t.id = any(g.ids) and t.talon_no ~ '^[A-Z]{2}[0-9]{8}$' and t.talon_no <> 'MF18745802'
     order by t.seq nulls last, t.created_at limit 1;

    select min(t.seq), min(t.first_in_at), max(t.car_year),
           (array_agg(t.brand_model order by t.seq nulls last) filter (where t.brand_model is not null))[1],
           string_agg(t.talon_no, ', ' order by t.id) filter (where t.talon_no is not null)
      into v_seq, v_first, v_year, v_brand, v_old
      from public.talons t where t.id = any(g.ids);

    update public.talon_events set talon_id = k where talon_id = any(g.ids) and talon_id <> k;
    update public.ingest_log   set talon_id = k where talon_id = any(g.ids) and talon_id <> k;
    delete from public.talons where id = any(g.ids) and id <> k;

    update public.talons set
      talon_no     = v_best,
      seq          = v_seq,
      first_in_at  = v_first,
      car_year     = coalesce(car_year, v_year),
      brand_model  = coalesce(brand_model, v_brand),
      needs_review = true,
      note         = concat_ws('; ', note, 'Birləşdirildi (oxunan nömrələr: ' || coalesce(v_old, '—') || ')')
     where id = k;

    insert into _birlesme values (g.plate, k, g.ids[2:], v_best);
  end loop;
end $$;

-- Nəticə: nə birləşdi
select plate as masin_nomresi, saxlanan as saxlanan_talon_id, silinen as silinen_idler, talon_no
  from _birlesme order by plate;
