import { StrictMode, useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import type { Session } from '@supabase/supabase-js'
import './styles.css'
import { sb, useRoute, todayBaku, isDay, dateTimeBaku, errText, Icon, ErrorLine, useTheme } from './lib'
import DayPage from './Day'
import { CalendarPage, TalonsPage, ContactsPage, SettingsPage } from './Pages'

type Access = 'checking' | 'ok' | 'denied' | 'error'
type WaState = { wa_state: string | null; wa_checked_at: string | null }

function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [access, setAccess] = useState<Access>('checking')
  const [wa, setWa] = useState<WaState | null>(null)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  // settings oxuna bilmirsə (RLS) bu hesabın girişi yoxdur
  const uid = session?.user.id
  useEffect(() => {
    if (!uid) return
    let alive = true
    const check = async (first: boolean) => {
      const { data, error } = await sb.from('settings').select('id,wa_state,wa_checked_at').eq('id', 1).maybeSingle()
      if (!alive) return
      if (error) { if (first) setAccess('error'); return }
      if (first) setAccess(data ? 'ok' : 'denied')
      if (data) setWa({ wa_state: data.wa_state, wa_checked_at: data.wa_checked_at })
    }
    setAccess('checking')
    check(true)
    const t = setInterval(() => check(false), 120_000)
    const vis = () => { if (document.visibilityState === 'visible') check(false) }
    document.addEventListener('visibilitychange', vis)
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', vis) }
  }, [uid, retry])

  if (session === undefined) return <div className="center muted">Yüklənir…</div>
  if (!session) return <Login />
  if (access === 'checking') return <div className="center muted">Yüklənir…</div>
  if (access === 'error') return (
    <div className="center">
      <div className="auth-card">
        <p>Serverə qoşulmaq olmadı.</p>
        <button className="btn btn-primary" onClick={() => setRetry((r) => r + 1)}>Yenidən yoxla</button>
      </div>
    </div>
  )
  if (access === 'denied') return (
    <div className="center">
      <div className="auth-card">
        <h1>Bu hesabın girişi yoxdur</h1>
        <p className="muted">{session.user.email}</p>
        <button className="btn" onClick={() => sb.auth.signOut()}>Çıxış</button>
      </div>
    </div>
  )
  return <Shell email={session.user.email ?? ''} wa={wa} />
}

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setErr('')
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) setErr(/invalid/i.test(error.message) ? 'Email və ya şifrə yanlışdır.' : errText(error))
  }
  return (
    <div className="center">
      <form className="auth-card form" onSubmit={submit}>
        <h1>Talon hesabatı</h1>
        <label>Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus />
        </label>
        <label>Şifrə
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        <ErrorLine text={err} />
        <button className="btn btn-primary wide" disabled={busy}>{busy ? 'Gözləyin…' : 'Daxil ol'}</button>
      </form>
    </div>
  )
}

const NAV = [
  { key: 'gun', href: '#/gun', label: 'Bu gün', icon: 'day', phone: true },
  { key: 'teqvim', href: '#/teqvim', label: 'Təqvim', icon: 'cal', phone: true },
  { key: 'talonlar', href: '#/talonlar', label: 'Talonlar', icon: 'list', phone: true },
  { key: 'kontaktlar', href: '#/kontaktlar', label: 'Kontaktlar', icon: 'users', phone: false },
  { key: 'ayarlar', href: '#/ayarlar', label: 'Ayarlar', icon: 'gear', phone: true },
]

function Shell({ email, wa }: { email: string; wa: WaState | null }) {
  const route = useRoute()
  const today = todayBaku()
  const known = ['gun', 'teqvim', 'talonlar', 'kontaktlar', 'ayarlar']
  const section = known.includes(route[0]) ? route[0] : 'gun'

  useEffect(() => { window.scrollTo(0, 0) }, [section, route[1]])

  let page
  if (section === 'teqvim') {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(route[1] ?? '') ? route[1] : today.slice(0, 7)
    page = <CalendarPage key={month} month={month} />
  } else if (section === 'talonlar') page = <TalonsPage />
  else if (section === 'kontaktlar') page = <ContactsPage />
  else if (section === 'ayarlar') page = <SettingsPage email={email} />
  else {
    const day = isDay(route[1]) ? route[1] : today
    page = <DayPage key={day} day={day} />
  }

  const waDown = !!wa?.wa_state && wa.wa_state !== 'open'

  return (
    <div className="app">
      <nav className="side" aria-label="Menyu">
        <div className="brand">Talon hesabatı</div>
        {NAV.map((n) => (
          <a key={n.key} href={n.href} className={`nav-i${section === n.key ? ' on' : ''}`}
            aria-current={section === n.key ? 'page' : undefined}>
            <Icon name={n.icon} /> {n.label}
          </a>
        ))}
        <ThemeButton />
      </nav>
      <main className="main">
        {waDown && (
          <div className="banner" role="alert">
            <Icon name="alert" />
            <div>
              WhatsApp bağlantısı kəsilib — talonlar qeydə alınmır. AiMedia ilə əlaqə saxlayın.
              {wa?.wa_checked_at && <span className="banner-t"> Son yoxlama: {dateTimeBaku(wa.wa_checked_at)}</span>}
            </div>
          </div>
        )}
        {page}
      </main>
      <nav className="tabs" aria-label="Menyu">
        {NAV.filter((n) => n.phone).map((n) => {
          const on = section === n.key || (n.key === 'ayarlar' && section === 'kontaktlar')
          return (
            <a key={n.key} href={n.href} className={`tab${on ? ' on' : ''}`} aria-current={on ? 'page' : undefined}>
              <Icon name={n.icon} size={22} /><span>{n.label}</span>
            </a>
          )
        })}
      </nav>
    </div>
  )
}

function ThemeButton() {
  const t = useTheme()
  return (
    <button className="theme-btn" onClick={() => t.set(t.dark ? 'light' : 'dark')}
      aria-label={t.dark ? 'Ağ rejimə keç' : 'Qara rejimə keç'}>
      <Icon name={t.dark ? 'sun' : 'moon'} /> {t.dark ? 'Ağ rejim' : 'Qara rejim'}
    </button>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
