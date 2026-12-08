import { createClient, type PostgrestError } from '@supabase/supabase-js'
import { useEffect, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { SUPABASE_KEY, SUPABASE_URL, TZ } from './config'

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  // hash marşrutları ilə toqquşmasın deyə URL-dən sessiya oxunmur (OAuth/magic link yoxdur)
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
})

// ---------- Tiplər (schema.sql ilə uyğun) ----------
export type Dir = 'in' | 'out'
export type EventRow = {
  id: number; day: string; direction: Dir; happened_at: string; is_manual: boolean
  chat_jid: string | null; chat_name: string | null
  talon_id: number; seq: number | null; talon_no: string | null; plate: string | null
  brand_model: string | null; needs_review: boolean; is_sent: boolean; car_year: number | null
}
export type DayReport = {
  day: string; in_count: number; out_count: number; out_times: number
  left_today: number; left_total: number; note: string | null
}
export type TalonRow = {
  id: number; seq: number | null; talon_no: string | null; plate: string | null
  brand_model: string | null; needs_review: boolean; note: string | null; car_year: number | null
  from_name: string | null; in_day: string | null; in_at: string | null
  out_count: number; last_out_at: string | null; first_out_day: string | null; is_left: boolean
}
export type Contact = {
  jid: string; name: string | null; is_group: boolean; selected: boolean; last_message_at: string | null
}
export type ReportRow = {
  id: number; day: string; slot: string; status: 'pending' | 'sent' | 'failed'
  sent_at: string | null; in_count: number | null; out_count: number | null; left_count: number | null
}

// ---------- Tarix / vaxt (Asia/Baku) ----------
const AZ_MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr']
const AZ_WEEKDAYS = ['bazar', 'bazar ertəsi', 'çərşənbə axşamı', 'çərşənbə', 'cümə axşamı', 'cümə', 'şənbə']
export const AZ_WEEK_SHORT = ['B.e', 'Ç.a', 'Ç', 'C.a', 'C', 'Ş', 'B']

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})
function bakuParts(d: Date) {
  const p: Record<string, string> = {}
  for (const x of partsFmt.formatToParts(d)) p[x.type] = x.value
  return { y: p.year, m: p.month, d: p.day, h: p.hour === '24' ? '00' : p.hour, mi: p.minute, s: p.second }
}
export const pad = (n: number) => String(n).padStart(2, '0')

/** Bakı vaxtı ilə bu günün tarixi (YYYY-MM-DD) */
export function todayBaku(): string {
  const p = bakuParts(new Date())
  return `${p.y}-${p.m}-${p.d}`
}
/** Bakı vaxtı ilə HH:MM */
export function timeBaku(iso?: string | null): string {
  if (!iso) return ''
  const p = bakuParts(new Date(iso))
  return `${p.h}:${p.mi}`
}
export function nowTimeBaku(): string {
  return timeBaku(new Date().toISOString())
}
export function dateTimeBaku(iso?: string | null): string {
  if (!iso) return ''
  const p = bakuParts(new Date(iso))
  return `${p.d}.${p.m}.${p.y} ${p.h}:${p.mi}`
}
/** Bakı vaxtı ilə verilmiş gün + HH:MM → ISO (UTC) */
export function bakuToIso(day: string, hm: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const [h, mi] = hm.split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, h, mi)
  const p = bakuParts(new Date(guess))
  const asUtc = Date.UTC(+p.y, +p.m - 1, +p.d, +p.h, +p.mi, +p.s)
  return new Date(guess - (asUtc - guess)).toISOString()
}
export const isDay = (s?: string): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'))

function utc(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
export function addDays(day: string, n: number): string {
  const d = utc(day)
  d.setUTCDate(d.getUTCDate() + n)
  return ymd(d)
}
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
}
/** "6 dekabr 2026, bazar" */
export function dayTitle(day: string): string {
  const d = utc(day)
  return `${d.getUTCDate()} ${AZ_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${AZ_WEEKDAYS[d.getUTCDay()]}`
}
export function monthTitle(month: string): string {
  const [y, m] = month.split('-').map(Number)
  const n = AZ_MONTHS[m - 1]
  return `${n[0].toUpperCase()}${n.slice(1)} ${y}`
}
/** 06.12.2026 */
export function shortDate(day?: string | null): string {
  if (!day) return ''
  const [y, m, d] = day.slice(0, 10).split('-')
  return `${d}.${m}.${y}`
}
/** "20:00-də" / "21:30-da" — Azərbaycan dilində ahəng qanunu ilə yerlik hal şəkilçisi */
export function timeLoc(hm: string): string {
  const [h, m] = hm.split(':').map(Number)
  const n = m !== 0 ? m : h
  const units = ['da', 'də', 'də', 'də', 'də', 'də', 'da', 'də', 'də', 'da']
  const tens = ['da', 'da', 'də', 'da', 'da', 'də']
  const sfx = n % 10 !== 0 ? units[n % 10] : tens[Math.floor(n / 10)] ?? 'da'
  return `${hm}-${sfx}`
}

// ---------- Format ----------
/** 47BA456 → "47 BA 456" */
export function fmtPlate(p?: string | null): string {
  if (!p) return ''
  return /^\d{2}[A-Z]{2}\d{3}$/.test(p) ? `${p.slice(0, 2)} ${p.slice(2, 4)} ${p.slice(4)}` : p
}
export const normCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** 994501234567@s.whatsapp.net → "+994 50 123 45 67" */
export function fmtJid(jid: string): string {
  if (!jid.endsWith('@s.whatsapp.net')) return jid
  const d = jid.split('@')[0]
  if (/^994\d{9}$/.test(d)) return `+994 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}`
  return '+' + d
}

export function errText(e: PostgrestError | Error | { message?: string } | null | undefined): string {
  if (!e) return ''
  const msg = e.message || ''
  if ('code' in e && e.code === '23505') return 'Bu talon nömrəsi artıq başqa talonda var.'
  if (/plate_or_talon_required/.test(msg)) return 'Nişan və ya talon nömrəsi yazın.'
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'İnternet bağlantısı yoxdur. Yenidən cəhd edin.'
  return 'Xəta: ' + msg
}

// ---------- Hash marşrutlaşdırma ----------
export function useRoute(): string[] {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const f = () => setHash(location.hash)
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  return hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
}
export const go = (path: string) => { location.hash = path }

// ---------- Kiçik UI hissələri ----------
const ICONS: Record<string, ReactNode> = {
  day: <><rect x="3" y="4.5" width="18" height="16" rx="2" /><path d="M3 9h18M8 2.5v4M16 2.5v4" /><rect x="7" y="12.5" width="4" height="4" rx="1" /></>,
  cal: <><rect x="3" y="4.5" width="18" height="16" rx="2" /><path d="M3 9h18M8 2.5v4M16 2.5v4M7.5 13h1M11.5 13h1M15.5 13h1M7.5 17h1M11.5 17h1" /></>,
  list: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.5M3.5 12h.5M3.5 18h.5" />,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.5-3.5 3.2-5.5 6.5-5.5s6 2 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .8 3.2 2.6 3.5 5.2" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  left: <path d="M15 5l-7 7 7 7" />,
  right: <path d="M9 5l7 7-7 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  download: <path d="M12 4v11M7 10.5l5 5 5-5M4.5 19.5h15" />,
  alert: <><path d="M12 3.5L2.5 20h19L12 3.5z" /><path d="M12 10v4.5M12 17.5v.01" /></>,
}
export function Icon({ name, size = 18 }: { name: keyof typeof ICONS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  )
}

export function Plate({ plate, talonNo }: { plate?: string | null; talonNo?: string | null }) {
  if (plate) return <span className="plate">{fmtPlate(plate)}</span>
  if (talonNo) return <span className="plate plate-alt">{talonNo}</span>
  return <span className="plate plate-alt">—</span>
}

export function Badge({ tone, children }: { tone: 'green' | 'blue' | 'amber' | 'red' | 'grey' | 'violet'; children: ReactNode }) {
  return <span className={`badge b-${tone}`}>{children}</span>
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', f)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { removeEventListener('keydown', f); document.body.style.overflow = prev }
  }, [onClose])
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-h">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Bağla"><Icon name="x" /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function ErrorLine({ text }: { text: string }) {
  return text ? <div className="err" role="alert">{text}</div> : null
}

/** Göstəriləcək ad: kontakt adı; ad yoxdursa nömrə, qrup və ya "Naməlum" */
export function who(name: string | null | undefined): string {
  const v = (name || '').trim()
  if (!v) return 'Naməlum'
  if (v.endsWith('@s.whatsapp.net')) return fmtJid(v)
  if (v.endsWith('@g.us')) return 'Qrup'
  if (v.includes('@')) return 'Naməlum'
  return v
}

/* ---------- Ağ / qara rejim ---------- */
export type ThemePref = 'auto' | 'light' | 'dark'
const THEME_KEY = 'theme'
const darkMq = () => window.matchMedia('(prefers-color-scheme: dark)')
function readPref(): ThemePref {
  try { const v = localStorage.getItem(THEME_KEY); return v === 'light' || v === 'dark' ? v : 'auto' } catch { return 'auto' }
}
function applyPref(p: ThemePref) {
  const el = document.documentElement
  if (p === 'auto') delete el.dataset.theme; else el.dataset.theme = p
  try { if (p === 'auto') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, p) } catch { /* ignore */ }
  window.dispatchEvent(new Event('themechange'))
}
/** pref: istifadəçi seçimi; dark: hazırda qara görünürmü */
export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(readPref)
  const [sysDark, setSysDark] = useState(() => darkMq().matches)
  useEffect(() => {
    const mq = darkMq()
    const onMq = () => setSysDark(mq.matches)
    const onChange = () => setPref(readPref())
    mq.addEventListener('change', onMq)
    window.addEventListener('themechange', onChange)
    return () => { mq.removeEventListener('change', onMq); window.removeEventListener('themechange', onChange) }
  }, [])
  const dark = pref === 'dark' || (pref === 'auto' && sysDark)
  return { pref, dark, set: applyPref }
}

/** 24 saatlıq vaxt sahəsi (brauzer dilindən asılı olmayaraq "HH:MM") */
export const isTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
export function TimeInput({ value, onChange, ...rest }:
  { value: string; onChange: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  function handle(raw: string) {
    let d = raw.replace(/\D/g, '').slice(0, 4)
    if (d.length === 1 && Number(d) > 2) d = '0' + d
    onChange(d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d)
  }
  return (
    <input {...rest} className={`time-in ${rest.className ?? ''}`.trim()} value={value} inputMode="numeric" autoComplete="off"
      placeholder={rest.placeholder ?? '20:00'} maxLength={5} pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
      title="Saat:dəqiqə, məsələn 20:00" onChange={(e) => handle(e.target.value)} />
  )
}
