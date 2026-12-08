import { useEffect, useMemo, useState } from 'react'
import {
  sb, pad, todayBaku, shiftMonth, monthTitle, shortDate, dateTimeBaku, timeBaku, fmtJid, normCode, errText, go, who,
  AZ_WEEK_SHORT, Icon, Plate, Badge, ErrorLine,
  TimeInput, isTime, useTheme, type ThemePref, type TalonRow, type Contact, type ReportRow,
} from './lib'
import { EditPanel } from './Day'

// =====================================================================
// Təqvim
// =====================================================================
type Totals = { day: string; in_count: number; out_count: number; out_times: number }

export function CalendarPage({ month }: { month: string }) {
  const today = todayBaku()
  const [y, m] = month.split('-').map(Number)
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7 // həftə bazar ertəsindən
  const [totals, setTotals] = useState<Record<string, Totals>>({})
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    setTotals({})
    sb.from('v_day_totals').select('day,in_count,out_count,out_times')
      .gte('day', `${month}-01`).lte('day', `${month}-${pad(daysIn)}`)
      .then(({ data, error }) => {
        if (!alive) return
        setErr(errText(error))
        const map: Record<string, Totals> = {}
        for (const r of (data ?? []) as Totals[]) map[r.day] = r
        setTotals(map)
      })
    return () => { alive = false }
  }, [month, daysIn])

  const sum = Object.values(totals).reduce((a, t) => ({ i: a.i + t.in_count, o: a.o + t.out_count }), { i: 0, o: 0 })

  return (
    <div className="page">
      <header className="page-h">
        <div className="day-nav">
          <button className="icon-btn" onClick={() => go(`/teqvim/${shiftMonth(month, -1)}`)} aria-label="Əvvəlki ay"><Icon name="left" /></button>
          <div className="day-title">
            <h1>{monthTitle(month)}</h1>
            <div className="sub"><span className="c-green">{sum.i} gələn</span> · <span className="c-blue">{sum.o} atılan</span></div>
          </div>
          <button className="icon-btn" onClick={() => go(`/teqvim/${shiftMonth(month, 1)}`)} aria-label="Növbəti ay"
            disabled={month >= today.slice(0, 7)}><Icon name="right" /></button>
        </div>
        {month !== today.slice(0, 7) && <div className="actions"><a className="btn" href={`#/teqvim/${today.slice(0, 7)}`}>Bu ay</a></div>}
      </header>
      <ErrorLine text={err} />
      <div className="cal">
        {AZ_WEEK_SHORT.map((w) => <div key={w} className="cal-wd">{w}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={'b' + i} />)}
        {Array.from({ length: daysIn }, (_, i) => {
          const d = `${month}-${pad(i + 1)}`
          const t = totals[d]
          const future = d > today
          return (
            <a key={d} href={`#/gun/${d}`} className={`cal-d${d === today ? ' today' : ''}${future ? ' future' : ''}`}>
              <span className="cal-n">{i + 1}</span>
              {t && (t.in_count > 0 || t.out_count > 0) && (
                <span className="cal-c">
                  <span className="c-green" title="Gələn">{t.in_count}</span>
                  <span className="c-blue" title="Atılan">{t.out_count}</span>
                </span>
              )}
            </a>
          )
        })}
      </div>
      <div className="legend muted"><span className="dot bg-green" /> gələn <span className="dot bg-blue" /> atılan</div>
    </div>
  )
}

// =====================================================================
// Bütün talonlar
// =====================================================================
const PAGE = 50
type Filter = 'all' | 'left' | 'sent' | 'review'
const FILTERS: [Filter, string][] = [['all', 'Hamısı'], ['left', 'Qalanlar'], ['sent', 'Atılanlar'], ['review', 'Yoxlanmalı']]

export function TalonsPage() {
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [page, setPage] = useState(0)
  const [rows, setRows] = useState<TalonRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [edit, setEdit] = useState<number | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => { const t = setTimeout(() => { setDq(q.trim()); setPage(0) }, 300); return () => clearTimeout(t) }, [q])

  useEffect(() => {
    let alive = true
    setLoading(true)
    let query = sb.from('v_talons')
      .select('id,seq,talon_no,plate,brand_model,car_year,needs_review,note,from_name,in_day,in_at,out_count,last_out_at,first_out_day,is_left', { count: 'exact' })
    if (filter === 'left') query = query.eq('is_left', true)
    if (filter === 'sent') query = query.gt('out_count', 0)
    if (filter === 'review') query = query.eq('needs_review', true)
    if (dq) {
      const code = normCode(dq)
      const name = dq.replace(/[,()*"\\%:]/g, ' ').replace(/\s+/g, ' ').trim()
      const parts: string[] = []
      if (code) parts.push(`plate.ilike.*${code}*`, `talon_no.ilike.*${code}*`)
      if (name) parts.push(`from_name.ilike."*${name}*"`)
      if (parts.length) query = query.or(parts.join(','))
    }
    query.order('id', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1)
      .then(({ data, error, count }) => {
        if (!alive) return
        setErr(errText(error))
        setRows((data ?? []) as TalonRow[])
        setTotal(count ?? 0)
        setLoading(false)
      })
    return () => { alive = false }
  }, [dq, filter, page, tick])

  const pages = Math.max(1, Math.ceil(total / PAGE))

  return (
    <div className="page">
      <header className="page-h"><h1>Bütün talonlar</h1></header>
      <div className="toolbar">
        <label className="search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nişan, talon № və ya ad" aria-label="Axtarış" />
        </label>
        <div className="chips">
          {FILTERS.map(([k, l]) => (
            <button key={k} className={`chip${filter === k ? ' on' : ''}`} onClick={() => { setFilter(k); setPage(0) }}>{l}</button>
          ))}
        </div>
      </div>
      <ErrorLine text={err} />
      <div className="card">
        <table className="tbl">
          <thead>
            <tr><th>№</th><th>Nişan</th><th>Talon №</th><th>Marka</th><th>İl</th><th>Kimdən</th><th>Gəlib</th><th>Atılıb</th><th>Status</th></tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} onClick={() => setEdit(t.id)} tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter') setEdit(t.id) }}>
                <td data-l="№" className="seq">{t.seq ?? '–'}</td>
                <td data-l="Nişan"><Plate plate={t.plate} /></td>
                <td data-l="Talon №" className="mono small">{t.talon_no || '—'}</td>
                <td data-l="Marka">{t.brand_model || '—'}</td>
                <td data-l="İl">{t.car_year || '—'}</td>
                <td data-l="Kimdən">{t.from_name ? who(t.from_name) : '—'}</td>
                <td data-l="Gəlib">{t.in_day ? <a href={`#/gun/${t.in_day}`} onClick={(e) => e.stopPropagation()}>{shortDate(t.in_day)}</a> : '—'}</td>
                <td data-l="Atılıb">{t.out_count > 0 ? `${t.out_count} dəfə · ${dateTimeBaku(t.last_out_at).slice(0, 10)}` : '—'}</td>
                <td data-l="Status"><span className="tags">
                  {t.needs_review && <Badge tone="red">yoxla</Badge>}
                  {t.out_count > 0 ? <Badge tone="blue">atıldı</Badge> : <Badge tone="amber">qalıb</Badge>}
                </span></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && rows.length === 0 && <div className="empty">{dq || filter !== 'all' ? 'Heç nə tapılmadı' : 'Hələ talon yoxdur'}</div>}
        {loading && rows.length === 0 && <div className="empty">Yüklənir…</div>}
      </div>
      {total > PAGE && (
        <div className="pager">
          <button className="btn" disabled={page === 0} onClick={() => setPage(page - 1)}><Icon name="left" size={16} /> Əvvəlki</button>
          <span className="muted">{page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} / {total}</span>
          <button className="btn" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Növbəti <Icon name="right" size={16} /></button>
        </div>
      )}
      {edit !== null && (
        <EditPanel talonId={edit} onClose={() => setEdit(null)} onChanged={() => { setEdit(null); setTick((t) => t + 1) }} />
      )}
    </div>
  )
}

// =====================================================================
// Kontaktlar
// =====================================================================
export function ContactsPage() {
  const [list, setList] = useState<Contact[] | null>(null)
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  useEffect(() => {
    sb.from('contacts').select('jid,name,is_group,selected,last_message_at')
      .order('selected', { ascending: false })
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .then(({ data, error }) => { setErr(errText(error)); setList((data ?? []) as Contact[]) })
  }, [])

  const shown = useMemo(() => {
    const s = q.trim().toLocaleLowerCase('az')
    const digits = s.replace(/\D/g, '')
    if (!list || !s) return list ?? []
    return list.filter((c) =>
      (c.name ?? '').toLocaleLowerCase('az').includes(s) || (digits.length > 2 && c.jid.includes(digits)))
  }, [list, q])

  function patch(jid: string, p: Partial<Contact>) {
    setList((l) => l && l.map((c) => (c.jid === jid ? { ...c, ...p } : c)))
  }
  async function toggle(c: Contact) {
    patch(c.jid, { selected: !c.selected })
    const { error } = await sb.from('contacts').update({ selected: !c.selected }).eq('jid', c.jid)
    if (error) { patch(c.jid, { selected: c.selected }); setErr(errText(error)) }
  }
  async function rename(c: Contact) {
    const name = draft.trim() || null
    setRenaming(null)
    if (name === c.name) return
    patch(c.jid, { name })
    const { error } = await sb.from('contacts').update({ name }).eq('jid', c.jid)
    if (error) { patch(c.jid, { name: c.name }); setErr(errText(error)) }
  }

  const selectedCount = list?.filter((c) => c.selected).length ?? 0

  return (
    <div className="page">
      <header className="page-h">
        <div><h1>Kontaktlar</h1><div className="sub">{list ? `${selectedCount} söhbət analiz olunur` : ''}</div></div>
      </header>
      <p className="hint">Yeni yazan hər nömrə avtomatik yanılı gəlir və ondan gələn talonlar sayılır. Söndürdüyünüz söhbətlərdən gələn talonlar sayılmır. Göndərdiyiniz talonlar hara getsə də sayılır.</p>
      <div className="toolbar">
        <label className="search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ad və ya nömrə" aria-label="Axtarış" />
        </label>
      </div>
      <ErrorLine text={err} />
      <div className="card">
        {list === null ? <div className="empty">Yüklənir…</div>
          : shown.length === 0 ? <div className="empty">{q ? 'Heç nə tapılmadı' : 'Hələ kontakt yoxdur. WhatsApp-a mesaj gəldikcə burada görünəcək.'}</div>
          : <ul className="rows">
            {shown.map((c) => (
              <li key={c.jid} className="contact">
                <div className="c-main">
                  {renaming === c.jid ? (
                    <form className="rename" onSubmit={(e) => { e.preventDefault(); rename(c) }}>
                      <input value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus aria-label="Yeni ad"
                        onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null) }} />
                      <button className="btn btn-primary">Saxla</button>
                      <button type="button" className="btn" onClick={() => setRenaming(null)}>Ləğv</button>
                    </form>
                  ) : (
                    <div className="c-name">
                      <span className={c.name ? '' : 'muted'}>{c.name || 'Adsız'}</span>
                      {c.is_group && <Badge tone="grey">qrup</Badge>}
                      <button className="icon-btn sm" aria-label="Adı dəyiş"
                        onClick={() => { setRenaming(c.jid); setDraft(c.name ?? '') }}><Icon name="edit" size={15} /></button>
                    </div>
                  )}
                  <div className="muted small">
                    {c.is_group ? 'WhatsApp qrupu' : fmtJid(c.jid)}
                    {c.last_message_at && ` · son mesaj ${dateTimeBaku(c.last_message_at).slice(0, 10)}`}
                  </div>
                </div>
                <label className="switch">
                  <input type="checkbox" role="switch" checked={c.selected} onChange={() => toggle(c)}
                    aria-label={`${c.name || (c.is_group ? 'WhatsApp qrupu' : fmtJid(c.jid))} — analiz et`} />
                  <span className="track" aria-hidden="true" />
                  <span className="sw-l">Analiz et</span>
                </label>
              </li>
            ))}
          </ul>}
      </div>
    </div>
  )
}

// =====================================================================
// Ayarlar
// =====================================================================
const STATUS: Record<ReportRow['status'], [string, 'green' | 'grey' | 'red']> = {
  sent: ['getdi', 'green'], pending: ['gözləyir', 'grey'], failed: ['xəta', 'red'],
}

export function SettingsPage({ email }: { email: string }) {
  const [times, setTimes] = useState<string[] | null>(null)
  const [saved, setSaved] = useState<string[]>([])
  const [owner, setOwner] = useState('')
  const [newTime, setNewTime] = useState('')
  const [history, setHistory] = useState<ReportRow[] | null>(null)
  const [err, setErr] = useState('')
  const [state, setState] = useState<'' | 'saving' | 'ok'>('')

  useEffect(() => {
    sb.from('settings').select('report_times,owner_email').eq('id', 1).maybeSingle().then(({ data, error }) => {
      if (error) { setErr(errText(error)); return }
      const t = ((data?.report_times ?? []) as string[]).map((x) => x.slice(0, 5)).sort()
      setTimes(t); setSaved(t); setOwner(data?.owner_email ?? '')
    })
    sb.from('daily_reports').select('id,day,slot,status,sent_at,in_count,out_count,left_count')
      .order('day', { ascending: false }).order('slot', { ascending: false }).limit(30)
      .then(({ data, error }) => { if (error) setErr(errText(error)); setHistory((data ?? []) as ReportRow[]) })
  }, [])

  function add() {
    if (!times || !isTime(newTime) || times.includes(newTime)) return
    setTimes([...times, newTime].sort()); setNewTime(''); setState('')
  }
  async function save() {
    if (!times) return
    if (times.length === 0) { setErr('Ən azı bir hesabat vaxtı olmalıdır.'); return }
    setState('saving'); setErr('')
    const { error } = await sb.from('settings').update({ report_times: times, updated_at: new Date().toISOString() }).eq('id', 1)
    if (error) { setErr(errText(error)); setState(''); return }
    setSaved(times); setState('ok')
  }
  async function logout() { await sb.auth.signOut() }

  const dirty = times !== null && times.join() !== saved.join()

  return (
    <div className="page narrow">
      <header className="page-h"><h1>Ayarlar</h1></header>
      <ErrorLine text={err} />

      <section className="card">
        <div className="card-h"><h2>Hesabat vaxtları</h2></div>
        <div className="pad">
          <p className="muted small">Hər gün bu saatlarda (Bakı vaxtı) WhatsApp-a hesabat göndərilir.</p>
          {times === null ? <div className="muted">Yüklənir…</div> : (
            <>
              <div className="chips">
                {times.length === 0 && <span className="muted">Vaxt yoxdur</span>}
                {times.map((t) => (
                  <span key={t} className="chip time-chip">
                    {t}
                    <button aria-label={`${t} sil`} onClick={() => { setTimes(times.filter((x) => x !== t)); setState('') }}><Icon name="x" size={14} /></button>
                  </span>
                ))}
              </div>
              <div className="add-time">
                <TimeInput value={newTime} onChange={setNewTime} aria-label="Yeni vaxt"
                  onKeyDown={(e) => { if (e.key === 'Enter' && isTime(newTime)) add() }} />
                <button className="btn" onClick={add} disabled={!isTime(newTime)}><Icon name="plus" size={16} /> Əlavə et</button>
              </div>
              <div className="row-end">
                {state === 'ok' && !dirty && <span className="muted">Yadda saxlanıldı</span>}
                <button className="btn btn-primary" onClick={save} disabled={!dirty || state === 'saving'}>
                  {state === 'saving' ? 'Saxlanılır…' : 'Yadda saxla'}
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      <CustomerMsgCard />

      <ThemeCard />

      <section className="card">
        <div className="card-h"><h2>Hesab</h2></div>
        <div className="pad form">
          <label>Giriş email-i
            <input value={owner || email} readOnly />
          </label>
          <a className="btn link-row" href="#/kontaktlar"><Icon name="users" size={16} /> Kontaktlar və söhbətlər</a>
          <div className="row-end"><button className="btn btn-ghost-red" onClick={logout}>Çıxış</button></div>
        </div>
      </section>

      <section className="card">
        <div className="card-h"><h2>Hesabat tarixçəsi</h2><span className="muted small">son 30</span></div>
        {history === null ? <div className="empty">Yüklənir…</div>
          : history.length === 0 ? <div className="empty">Hələ hesabat göndərilməyib</div>
          : <ul className="rows">
            {history.map((r) => (
              <li key={r.id}>
                <a className="row" href={`#/gun/${r.day}`}>
                  <span className="name">{shortDate(r.day)} <span className="muted">· {r.slot.slice(0, 5)}</span></span>
                  <span className="muted small">
                    {r.in_count != null && <>{r.in_count} gələn · {r.out_count ?? 0} atılan · {r.left_count ?? 0} qalıq</>}
                  </span>
                  <span className="tags">
                    {r.sent_at && <span className="time">{timeBaku(r.sent_at)}</span>}
                    <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge>
                  </span>
                </a>
              </li>
            ))}
          </ul>}
      </section>
    </div>
  )
}

// ---------- Müştərilərə gün sonu mesajı ----------
type CmMode = 'off' | 'preview' | 'live'
type CmRow = { id: number; day: string; chat_jid: string; mode: CmMode; status: ReportRow['status']; sent_at: string | null; error: string | null }
const CM_MODES: [CmMode, string][] = [['off', 'Söndürülüb'], ['preview', 'Sınaq: yalnız mənə'], ['live', 'Müştərilərə']]

function CustomerMsgCard() {
  const [mode, setMode] = useState<CmMode | null>(null)
  const [time, setTime] = useState('')
  const [saved, setSaved] = useState<{ mode: CmMode; time: string } | null>(null)
  const [rows, setRows] = useState<CmRow[] | null>(null)
  const [err, setErr] = useState('')
  const [state, setState] = useState<'' | 'saving' | 'ok'>('')

  useEffect(() => {
    sb.from('settings').select('customer_msg_mode,customer_msg_time').eq('id', 1).maybeSingle().then(({ data, error }) => {
      if (error) { setErr(errText(error)); return }
      const m = (data?.customer_msg_mode ?? 'off') as CmMode
      const t = String(data?.customer_msg_time ?? '18:30').slice(0, 5)
      setMode(m); setTime(t); setSaved({ mode: m, time: t })
    })
    sb.from('customer_messages').select('id,day,chat_jid,mode,status,sent_at,error')
      .order('id', { ascending: false }).limit(30)
      .then(({ data, error }) => { if (error) setErr(errText(error)); setRows((data ?? []) as CmRow[]) })
  }, [])

  async function save() {
    if (!mode) return
    if (!isTime(time)) { setErr('Vaxtı 24 saat formatında yazın, məsələn 18:30.'); return }
    setState('saving'); setErr('')
    const { error } = await sb.from('settings')
      .update({ customer_msg_mode: mode, customer_msg_time: time, updated_at: new Date().toISOString() }).eq('id', 1)
    if (error) { setErr(errText(error)); setState(''); return }
    setSaved({ mode, time }); setState('ok')
  }

  const dirty = !!saved && (saved.mode !== mode || saved.time !== time)

  return (
    <section className="card">
      <div className="card-h"><h2>Müştərilərə gün sonu mesajı</h2></div>
      <div className="pad">
        <p className="muted small">
          Hər müştəriyə öz söhbətinə, talon nömrəsindən: o gün ondan aldıqlarınız və ona verdikləriniz
          (maşın nömrəsi / ili). Eyni şəkil yenə gəlibsə yanına “eynisi, təkrar” yazılır. Mesajlar arasında 20 saniyə fasilə olur.
        </p>
        {mode === null ? <div className="muted">Yüklənir…</div> : (
          <>
            <div className="seg seg3" role="radiogroup" aria-label="Müştəri mesajları">
              {CM_MODES.map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={mode === v} className={mode === v ? 'on' : ''}
                  onClick={() => { setMode(v); setState('') }}>{l}</button>
              ))}
            </div>
            <p className="muted small">
              {mode === 'off' && 'Müştərilərə heç nə getmir.'}
              {mode === 'preview' && 'Mesajlar müştəriyə yox, hesabat gələn nömrənizə gəlir: “bu mesaj … nömrəsinə gedəcəkdi”. Yoxlamaq üçün.'}
              {mode === 'live' && 'Mesajlar hər gün bu saatda müştərilərin özlərinə gedir.'}
            </p>
            <div className="add-time">
              <label className="muted small" htmlFor="cm-time">Göndərmə vaxtı</label>
              <TimeInput id="cm-time" value={time} onChange={(v) => { setTime(v); setState('') }} placeholder="18:30" />
            </div>
            <ErrorLine text={err} />
            <div className="row-end">
              {state === 'ok' && !dirty && <span className="muted">Yadda saxlanıldı</span>}
              <button className="btn btn-primary" onClick={save} disabled={!dirty || state === 'saving'}>
                {state === 'saving' ? 'Saxlanılır…' : 'Yadda saxla'}
              </button>
            </div>
          </>
        )}
      </div>
      {rows && rows.length > 0 && (
        <>
          <div className="card-h"><h2>Son göndərilənlər</h2><span className="muted small">son 30</span></div>
          <ul className="cm-list">
            {rows.map((r) => (
              <li key={r.id}>
                <span className="name">{fmtJid(r.chat_jid)} <span className="muted small">· {shortDate(r.day)}{r.mode === 'preview' ? ' · sınaq' : ''}</span></span>
                {r.sent_at && <span className="time">{timeBaku(r.sent_at)}</span>}
                <span title={r.error ?? undefined}><Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge></span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function ThemeCard() {
  const t = useTheme()
  const opts: [ThemePref, string][] = [['auto', 'Avtomatik'], ['light', 'Ağ'], ['dark', 'Qara']]
  return (
    <section className="card">
      <div className="card-h"><h2>Görünüş</h2></div>
      <div className="pad">
        <div className="seg seg3" role="radiogroup" aria-label="Rejim">
          {opts.map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={t.pref === v} className={t.pref === v ? 'on' : ''}
              onClick={() => t.set(v)}>{l}</button>
          ))}
        </div>
        <p className="muted small" style={{ marginTop: 8 }}>Avtomatik: telefonun / kompüterin ayarına uyğun.</p>
      </div>
    </section>
  )
}
