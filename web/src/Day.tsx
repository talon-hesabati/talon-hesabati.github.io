import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  sb, addDays, fmtPlate, todayBaku, dayTitle, timeBaku, timeLoc, nowTimeBaku, bakuToIso, errText, go, who, TimeInput, isTime, isDay,
  Icon, Plate, Badge, Modal, ErrorLine,
  type DayReport, type EventRow, type ReportRow, type Dir,
} from './lib'
import { buildXlsx, dayLong, type ExcelEvent } from './excel'

export default function DayPage({ day }: { day: string }) {
  const today = todayBaku()
  const [rep, setRep] = useState<DayReport | null>(null)
  const [events, setEvents] = useState<EventRow[]>([])
  const [reports, setReports] = useState<ReportRow[]>([])
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)
  const [edit, setEdit] = useState<EventRow | null>(null)
  const [adding, setAdding] = useState(false)
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    let alive = true
    ;(async () => {
      const [a, b, c] = await Promise.all([
        sb.rpc('day_report', { d: day }),
        sb.from('v_events')
          .select('id,day,direction,happened_at,is_manual,chat_jid,chat_name,talon_id,seq,talon_no,plate,brand_model,needs_review,is_sent,car_year')
          .eq('day', day).order('happened_at'),
        sb.from('daily_reports').select('id,day,slot,status,sent_at,in_count,out_count,left_count').eq('day', day),
      ])
      if (!alive) return
      setErr(errText(a.error || b.error || c.error))
      if (!a.error) setRep(a.data as DayReport)
      if (!b.error) setEvents((b.data ?? []) as EventRow[])
      if (!c.error) setReports((c.data ?? []) as ReportRow[])
      setLoading(false)
    })()
    return () => { alive = false }
  }, [day, tick])

  const lastSent = reports
    .filter((r) => r.status === 'sent' && r.sent_at)
    .sort((x, y) => Date.parse(y.sent_at!) - Date.parse(x.sent_at!))[0]
  const failed = reports.find((r) => r.status === 'failed')
  const incoming = events.filter((e) => e.direction === 'in')
  const outgoing = events.filter((e) => e.direction === 'out')
  const isToday = day === today

  let reportLine = isToday ? 'Bu günün hesabatı hələ getməyib' : 'Bu gün üçün hesabat göndərilməyib'
  if (lastSent) reportLine = `Hesabat ${timeLoc(timeBaku(lastSent.sent_at))} getdi`
  else if (failed) reportLine = `Hesabat göndərilə bilmədi (${failed.slot.slice(0, 5)})`

  return (
    <div className="page">
      <header className="page-h">
        <div className="day-nav">
          <button className="icon-btn" onClick={() => go(`/gun/${addDays(day, -1)}`)} aria-label="Əvvəlki gün">
            <Icon name="left" />
          </button>
          <div className="day-title">
            <h1><a href={`#/teqvim/${day.slice(0, 7)}`} className="plain">{dayTitle(day)}</a></h1>
            <div className={`sub ${failed && !lastSent ? 'sub-red' : ''}`}>{reportLine}</div>
          </div>
          <button className="icon-btn" onClick={() => go(`/gun/${addDays(day, 1)}`)} aria-label="Növbəti gün"
            disabled={day >= today}>
            <Icon name="right" />
          </button>
        </div>
        <div className="actions">
          {!isToday && <a className="btn" href={`#/gun/${today}`}>Bu gün</a>}
          <button className="btn btn-primary" onClick={() => setAdding(true)}>
            <Icon name="plus" size={16} /> Əl ilə əlavə et
          </button>
        </div>
      </header>

      <ErrorLine text={err} />

      <div className="metrics">
        <div className="metric"><span>Gələn</span><b className="c-green">{rep?.in_count ?? '–'}</b></div>
        <div className="metric">
          <span>Atılan{rep && rep.out_times > 0 && <em> · {rep.out_times} dəfə</em>}</span>
          <b className="c-blue">{rep?.out_count ?? '–'}</b>
        </div>
        <div className="metric"><span>Bu gün qalan</span><b className="c-amber">{rep?.left_today ?? '–'}</b></div>
        <div className="metric"><span>Ümumi qalıq</span><b className="c-amber">{rep?.left_total ?? '–'}</b></div>
      </div>

      <div className="cols">
        <section className="card">
          <div className="card-h"><h2>Aldıqlarım</h2><span className="muted">{incoming.length}</span></div>
          {loading ? <div className="empty">Yüklənir…</div>
            : incoming.length === 0 ? <div className="empty">Bu tarixdə gələn talon yoxdur</div>
            : <ul className="rows">
              {incoming.map((e) => (
                <li key={e.id}>
                  <button className="row" onClick={() => setEdit(e)}>
                    <span className="seq">{e.seq ?? '–'}</span>
                    <span className="name">{who(e.chat_name)}</span>
                    <span className="plate-y"><Plate plate={e.plate} talonNo={e.talon_no} />{e.car_year && <span className="year">{e.car_year}</span>}</span>
                    <span className="tags">
                      {e.needs_review && <Badge tone="red">yoxla</Badge>}
                      {e.is_sent ? <Badge tone="blue">atıldı</Badge> : <Badge tone="amber">qalıb</Badge>}
                      <span className="time">{timeBaku(e.happened_at)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>}
        </section>

        <section className="card">
          <div className="card-h"><h2>Verdiklərim</h2><span className="muted">{outgoing.length}</span></div>
          {loading ? <div className="empty">Yüklənir…</div>
            : outgoing.length === 0 ? <div className="empty">Bu tarixdə atılan talon yoxdur</div>
            : <ul className="rows">
              {outgoing.map((e) => (
                <li key={e.id}>
                  <button className="row" onClick={() => setEdit(e)}>
                    <span className="name">{who(e.chat_name)}</span>
                    <span className="plate-y"><Plate plate={e.plate} talonNo={e.talon_no} />{e.car_year && <span className="year">{e.car_year}</span>}</span>
                    <span className="tags">
                      {e.needs_review && <Badge tone="red">yoxla</Badge>}
                      {lastSent && new Date(e.happened_at) > new Date(lastSent.sent_at!) &&
                        <Badge tone="violet">hesabatdan sonra</Badge>}
                      <span className="time">{timeBaku(e.happened_at)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>}
        </section>
      </div>

      <ExcelCard key={'x' + day} day={day} />

      {rep && <NoteBox key={day} day={day} initial={rep.note ?? ''} />}

      {edit && (
        <EditPanel talonId={edit.talon_id} event={edit}
          onClose={() => setEdit(null)} onChanged={() => { setEdit(null); reload() }} />
      )}
      {adding && (
        <AddForm day={day} onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload() }} />
      )}
    </div>
  )
}

// ---------- Excel çıxarışı ----------
const EXCEL_COLS = 'day,direction,happened_at,talon_id,chat_jid,chat_name,plate,talon_no,car_year'
const MAX_DAYS = 92

type XEvent = ExcelEvent & { day: string }
async function loadEvents(from: string, to: string): Promise<XEvent[]> {
  const all: XEvent[] = []
  for (let page = 0; ; page++) {
    const { data, error } = await sb.from('v_events').select(EXCEL_COLS)
      .gte('day', from).lte('day', to).order('happened_at').order('id')
      .range(page * 1000, page * 1000 + 999)
    if (error) throw error
    all.push(...((data ?? []) as unknown as XEvent[]))
    if (!data || data.length < 1000) break
  }
  return all
}

async function downloadExcel(from: string, to: string) {
  const events = await loadEvents(from, to)
  const byDay = new Map<string, ExcelEvent[]>()
  for (const e of events) {
    if (!byDay.has(e.day)) byDay.set(e.day, [])
    byDay.get(e.day)!.push(e)
  }
  // Bir gün seçilibsə həmişə o gün; aralıqda yalnız talonu olan günlər (heç biri yoxdursa ilk gün boş)
  const days = from === to || byDay.size === 0
    ? [{ day: from, events: byDay.get(from) ?? [] }]
    : [...byDay.keys()].sort().map((d) => ({ day: d, events: byDay.get(d)! }))
  const bytes = buildXlsx(days)
  const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = from === to ? `talon-hesabati-${from}.xlsx` : `talon-hesabati-${from}--${to}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function ExcelCard({ day }: { day: string }) {
  const today = todayBaku()
  const [from, setFrom] = useState(day.slice(0, 8) + '01')
  const [to, setTo] = useState(day)
  const [busy, setBusy] = useState<'' | 'day' | 'range'>('')
  const [err, setErr] = useState('')

  async function run(kind: 'day' | 'range') {
    setErr('')
    const a = kind === 'day' ? day : from
    const b = kind === 'day' ? day : to
    if (kind === 'range') {
      if (!isDay(a) || !isDay(b)) { setErr('Hər iki tarixi seçin.'); return }
      if (a > b) { setErr('Başlanğıc tarixi sondan sonra ola bilməz.'); return }
      if ((Date.parse(b) - Date.parse(a)) / 86_400_000 + 1 > MAX_DAYS) { setErr(`Bir dəfəyə ən çox ${MAX_DAYS} gün seçin.`); return }
    }
    setBusy(kind)
    try { await downloadExcel(a, b) } catch (e) { setErr(errText(e as Error)) }
    setBusy('')
  }

  return (
    <section className="card">
      <div className="card-h"><h2>Excel çıxarışı</h2></div>
      <div className="pad">
        <p className="muted small">Aldıqlarım və Verdiklərim: kontakt nömrəsi, maşın nömrəsi, maşının ili. Eyni sətir eyni talondur.</p>
        <div className="row-start">
          <button className="btn btn-primary" onClick={() => run('day')} disabled={!!busy}>
            <Icon name="download" size={16} /> {busy === 'day' ? 'Hazırlanır…' : `${dayLong(day)} — Excel yüklə`}
          </button>
        </div>
        <div className="excel-range">
          <label>Başlanğıc
            <input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>Son
            <input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} />
          </label>
          <button className="btn" onClick={() => run('range')} disabled={!!busy}>
            <Icon name="download" size={16} /> {busy === 'range' ? 'Hazırlanır…' : 'Aralığı yüklə'}
          </button>
        </div>
        <p className="muted small">Aralıqda hər gün ayrı vərəqdədir (yalnız talonu olan günlər).</p>
        <ErrorLine text={err} />
      </div>
    </section>
  )
}

// ---------- Günün qeydi ----------
function NoteBox({ day, initial }: { day: string; initial: string }) {
  const [body, setBody] = useState(initial)
  const [saved, setSaved] = useState(initial)
  const [state, setState] = useState<'' | 'saving' | 'ok'>('')
  const [err, setErr] = useState('')
  async function save() {
    setState('saving'); setErr('')
    const { error } = await sb.from('daily_notes').upsert({ day, body, updated_at: new Date().toISOString() }, { onConflict: 'day' })
    if (error) { setErr(errText(error)); setState(''); return }
    setSaved(body); setState('ok')
  }
  return (
    <section className="card note">
      <div className="card-h"><h2>Günün qeydi</h2></div>
      <div className="pad">
        <textarea value={body} onChange={(e) => { setBody(e.target.value); setState('') }} rows={3}
          placeholder="Bu gün üçün qeyd yazın…" aria-label="Günün qeydi" />
        <ErrorLine text={err} />
        <div className="row-end">
          {state === 'ok' && body === saved && <span className="muted">Yadda saxlanıldı</span>}
          <button className="btn btn-primary" onClick={save} disabled={state === 'saving' || body === saved}>
            {state === 'saving' ? 'Saxlanılır…' : 'Yadda saxla'}
          </button>
        </div>
      </div>
    </section>
  )
}

// İl: boş → null, düzgün il → rəqəm, səhv → undefined
const YEAR_ERR = 'Maşının ilini 4 rəqəmlə yazın, məsələn 2018.'
function parseYear(v: string): number | null | undefined {
  const t = v.trim()
  if (!t) return null
  const n = Number(t)
  return /^\d{4}$/.test(t) && n >= 1950 && n <= new Date().getFullYear() + 1 ? n : undefined
}

// ---------- Talona düzəliş (Gün və Talonlar səhifələri üçün) ----------
type TalonForm = { talon_no: string; plate: string; brand_model: string; car_year: string; needs_review: boolean; note: string }

export function EditPanel({ talonId, event, onClose, onChanged }: {
  talonId: number; event?: EventRow; onClose: () => void; onChanged: () => void
}) {
  const [f, setF] = useState<TalonForm | null>(null)
  const [seq, setSeq] = useState<number | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)

  useEffect(() => {
    sb.from('talons').select('seq,talon_no,plate,brand_model,car_year,needs_review,note').eq('id', talonId).maybeSingle()
      .then(({ data, error }) => {
        if (error || !data) { setErr(error ? errText(error) : 'Talon tapılmadı.'); return }
        setSeq(data.seq)
        setF({
          talon_no: data.talon_no ?? '', plate: fmtPlate(data.plate), brand_model: data.brand_model ?? '', car_year: data.car_year ? String(data.car_year) : '',
          needs_review: data.needs_review, note: data.note ?? '',
        })
      })
  }, [talonId])

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!f) return
    if (!f.talon_no.trim() && !f.plate.trim()) { setErr('Nişan və ya talon nömrəsi yazın.'); return }
    const year = parseYear(f.car_year)
    if (year === undefined) { setErr(YEAR_ERR); return }
    setBusy(true); setErr('')
    const { error } = await sb.from('talons').update({
      car_year: year,
      talon_no: f.talon_no.trim() || null, plate: f.plate.trim() || null,
      brand_model: f.brand_model.trim() || null, needs_review: f.needs_review, note: f.note.trim() || null,
    }).eq('id', talonId)
    setBusy(false)
    if (error) setErr(errText(error)); else onChanged()
  }

  async function del() {
    if (!event) return
    setBusy(true); setErr('')
    const { error } = await sb.from('talon_events').delete().eq('id', event.id)
    if (error) { setBusy(false); setErr(errText(error)); return }
    // Talonun başqa hadisəsi qalmayıbsa talonu da silirik, yoxsa "Ümumi qalıq"da əbədi qalır
    const { count } = await sb.from('talon_events').select('id', { count: 'exact', head: true }).eq('talon_id', talonId)
    if (count === 0) await sb.from('talons').delete().eq('id', talonId)
    setBusy(false)
    onChanged()
  }

  const set = <K extends keyof TalonForm>(k: K, v: TalonForm[K]) => setF((p) => (p ? { ...p, [k]: v } : p))

  return (
    <Modal title={seq ? `Talon № ${seq}` : 'Talon'} onClose={onClose}>
      {event && (
        <div className="meta">
          <Badge tone={event.direction === 'in' ? 'green' : 'blue'}>{event.direction === 'in' ? 'gələn' : 'atılan'}</Badge>
          <span>{who(event.chat_name)}</span>
          <span className="muted">{timeBaku(event.happened_at)}</span>
          {event.is_manual && <Badge tone="grey">əl ilə</Badge>}
        </div>
      )}
      {!f ? <div className="empty">{err || 'Yüklənir…'}</div> : (
        <form onSubmit={save} className="form">
          <label>Talon nömrəsi
            <input value={f.talon_no} onChange={(e) => set('talon_no', e.target.value)} className="mono" autoComplete="off" />
          </label>
          <label>Dövlət nişanı
            <input value={f.plate} onChange={(e) => set('plate', e.target.value)} className="mono" placeholder="47 BA 456" autoComplete="off" />
          </label>
          <label>Marka / model
            <input value={f.brand_model} onChange={(e) => set('brand_model', e.target.value)} autoComplete="off" />
          </label>
          <label>Maşının ili
            <input value={f.car_year} onChange={(e) => set('car_year', e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="2018" autoComplete="off" />
          </label>
          <label className="check">
            <input type="checkbox" checked={f.needs_review} onChange={(e) => set('needs_review', e.target.checked)} />
            Yoxlanmalıdır
          </label>
          <label>Qeyd
            <textarea value={f.note} onChange={(e) => set('note', e.target.value)} rows={2} />
          </label>
          <ErrorLine text={err} />
          <div className="row-end">
            <button type="button" className="btn" onClick={onClose}>Ləğv et</button>
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Saxlanılır…' : 'Yadda saxla'}</button>
          </div>
          {event && (
            <div className="danger-zone">
              {!confirmDel ? (
                <button type="button" className="btn btn-ghost-red" onClick={() => setConfirmDel(true)}>Bu hadisəni sil</button>
              ) : (
                <div className="confirm">
                  <span>Bu {event.direction === 'in' ? 'gələn' : 'atılan'} qeydi silinsin? Geri qaytarmaq olmur.</span>
                  <div className="row-end">
                    <button type="button" className="btn" onClick={() => setConfirmDel(false)}>Xeyr</button>
                    <button type="button" className="btn btn-red" onClick={del} disabled={busy}>Bəli, sil</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </form>
      )}
    </Modal>
  )
}

// ---------- Əl ilə əlavə ----------
function AddForm({ day, onClose, onDone }: { day: string; onClose: () => void; onDone: () => void }) {
  const [dir, setDir] = useState<Dir>('in')
  const [plate, setPlate] = useState('')
  const [talonNo, setTalonNo] = useState('')
  const [year, setYear] = useState('')
  const [name, setName] = useState('')
  const [time, setTime] = useState(day === todayBaku() ? nowTimeBaku() : '12:00')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!plate.trim() && !talonNo.trim()) { setErr('Nişan və ya talon nömrəsi yazın.'); return }
    if (!isTime(time)) { setErr('Vaxtı 24 saat formatında yazın, məsələn 14:30.'); return }
    const y = parseYear(year)
    if (y === undefined) { setErr(YEAR_ERR); return }
    setBusy(true); setErr('')
    const { error } = await sb.rpc('add_manual_event', {
      p_direction: dir, p_plate: plate.trim() || null, p_talon_no: talonNo.trim() || null,
      p_chat_name: name.trim() || null, p_at: bakuToIso(day, time), p_year: y,
    })
    setBusy(false)
    if (error) setErr(errText(error)); else onDone()
  }

  return (
    <Modal title="Əl ilə əlavə et" onClose={onClose}>
      <form onSubmit={submit} className="form">
        <div className="seg" role="radiogroup" aria-label="İstiqamət">
          <button type="button" role="radio" aria-checked={dir === 'in'} className={dir === 'in' ? 'on' : ''} onClick={() => setDir('in')}>Gələn</button>
          <button type="button" role="radio" aria-checked={dir === 'out'} className={dir === 'out' ? 'on' : ''} onClick={() => setDir('out')}>Atılan</button>
        </div>
        <label>Dövlət nişanı
          <input value={plate} onChange={(e) => setPlate(e.target.value)} className="mono" placeholder="47 BA 456" autoComplete="off" autoFocus />
        </label>
        <label>Talon nömrəsi
          <input value={talonNo} onChange={(e) => setTalonNo(e.target.value)} className="mono" placeholder="MF18745802" autoComplete="off" />
        </label>
        <label>Maşının ili
          <input value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="2018" autoComplete="off" />
        </label>
        <label>{dir === 'in' ? 'Kimdən' : 'Kimə'}
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Seyidi" autoComplete="off" />
        </label>
        <label>Vaxt
          <TimeInput value={time} onChange={setTime} required />
        </label>
        <ErrorLine text={err} />
        <div className="row-end">
          <button type="button" className="btn" onClick={onClose}>Ləğv et</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Əlavə olunur…' : 'Əlavə et'}</button>
        </div>
      </form>
    </Modal>
  )
}
