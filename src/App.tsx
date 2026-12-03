import { useEffect, useMemo, useState } from 'react'
import './App.css'
import { Matches, fmtJoined } from './components/Matches'
import { ProfileFields } from './components/ProfileFields'
import { UploadBox } from './components/UploadBox'
import { dbConfigured, getMyEntry, submitEntry, type StoredEntry } from './lib/db'
import { scanArtistsCard, scanTwinCard } from './lib/ocr'
import { emptyProfile, type Entry, type Profile } from './lib/types'

const STEPS = ['Twin card', 'Top artists', 'About you', 'Check', 'Contact', 'Matches'] as const
const DRAFT_KEY = 'twin-draft-v1'
const SECRETS_KEY = 'twin-secrets-v1'
const PLATFORMS = ['Instagram', 'X', 'TikTok', 'Telegram', 'Discord', 'Snapchat', 'Other'] as const

interface Draft {
  step: number
  twin: Profile
  artists: [string, string]
  me: Profile
  platform: string
  username: string
  email: string
}

const newDraft = (): Draft => ({
  step: 0,
  twin: emptyProfile(),
  artists: ['', ''],
  me: emptyProfile(),
  platform: 'Instagram',
  username: '',
  email: '',
})

function loadDraft(): Draft {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')
    if (d && d.twin && d.me) return { ...newDraft(), ...d, step: Math.min(d.step ?? 0, 4) }
  } catch {
    /* ignore */
  }
  return newDraft()
}

const savedSecrets = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(SECRETS_KEY) || '[]')
  } catch {
    return []
  }
}

function useHash() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const f = () => setHash(location.hash)
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  return hash
}

const required: (keyof Profile)[] = ['age', 'sign', 'joined']
const missingOf = (p: Profile) => required.filter((k) => !p[k])
const LABELS: Record<keyof Profile, string> = {
  city: 'city',
  country: 'country',
  age: 'age',
  sign: 'star sign',
  listens: 'listening time',
  joined: 'join date',
}

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)

export default function App() {
  const hash = useHash()
  const mine = hash.match(/^#\/me\/([0-9a-f-]{36})$/i)?.[1]
  return (
    <div className="app">
      <header className="top">
        <a href="#/" className="brand" onClick={() => scrollTo(0, 0)}>
          <span className="logo" aria-hidden>
            <i />
            <i />
          </span>
          Audio Twin Finder
        </a>
        {savedSecrets().length > 0 && !mine && (
          <a className="btn ghost small" href={`#/me/${savedSecrets()[0]}`}>
            My matches
          </a>
        )}
      </header>
      {mine ? <MyPage secret={mine} /> : <Wizard />}
      <footer>
        Not affiliated with Spotify. Screenshots are read on your device and never uploaded. Your contact details are
        shown only to people whose details match yours as audio twins.
      </footer>
    </div>
  )
}

function Wizard() {
  const [d, setD] = useState<Draft>(loadDraft)
  const [busy, setBusy] = useState<'' | 'twin' | 'artists' | 'submit'>('')
  const [progress, setProgress] = useState(0)
  const [twinImg, setTwinImg] = useState<string | null>(null)
  const [artistImg, setArtistImg] = useState<string | null>(null)
  const [twinScanned, setTwinScanned] = useState<Partial<Record<keyof Profile, boolean>>>({})
  const [candidates, setCandidates] = useState<string[]>([])
  const [rawText, setRawText] = useState({ twin: '', artists: '' })
  const [error, setError] = useState('')
  const [secret, setSecret] = useState<string | null>(null)
  const [agree, setAgree] = useState(false)

  useEffect(() => {
    if (d.step < 5) localStorage.setItem(DRAFT_KEY, JSON.stringify(d))
  }, [d])

  const up = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const go = (step: number) => {
    setError('')
    up({ step })
    scrollTo({ top: 0, behavior: 'smooth' })
  }

  const readTwin = async (f: File) => {
    setTwinImg(URL.createObjectURL(f))
    setBusy('twin')
    setProgress(0)
    setError('')
    try {
      const r = await scanTwinCard(f, setProgress)
      const got = Object.fromEntries(Object.entries(r.profile).map(([k, v]) => [k, Boolean(v)]))
      setTwinScanned(got)
      setRawText((t) => ({ ...t, twin: r.rawText }))
      // keep anything the user already typed if the scan found nothing for it
      setD((x) => ({
        ...x,
        twin: Object.fromEntries(
          Object.entries(r.profile).map(([k, v]) => [k, v || x.twin[k as keyof Profile]]),
        ) as unknown as Profile,
      }))
      if (!Object.values(got).some(Boolean)) setError("We couldn't read that one. Try a sharper screenshot or type it in below.")
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const readArtists = async (f: File) => {
    setArtistImg(URL.createObjectURL(f))
    setBusy('artists')
    setProgress(0)
    setError('')
    try {
      const r = await scanArtistsCard(f, setProgress)
      setCandidates(r.candidates)
      setRawText((t) => ({ ...t, artists: r.rawText }))
      setD((x) => ({ ...x, artists: [r.artists[0] || x.artists[0], r.artists[1] || x.artists[1]] }))
      if (!r.artists[0]) setError("We couldn't find artist names. Type them in below.")
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const entry: Entry = useMemo(
    () => ({
      twin: d.twin,
      artists: d.artists,
      me: d.me,
      contact: {
        handle: d.username.trim() ? `${d.platform}: ${d.username.trim().replace(/^@/, '')}` : '',
        email: d.email.trim(),
      },
    }),
    [d],
  )

  const submit = async () => {
    if (d.email && !isEmail(d.email.trim())) return setError('That email address looks off.')
    setBusy('submit')
    setError('')
    try {
      const s = await submitEntry(entry)
      localStorage.setItem(SECRETS_KEY, JSON.stringify([s, ...savedSecrets()].slice(0, 5)))
      localStorage.removeItem(DRAFT_KEY)
      setSecret(s)
      go(5)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const twinMissing = missingOf(d.twin)
  const meMissing = missingOf(d.me)
  const step = d.step

  return (
    <main>
      {step === 0 && !twinImg && !d.twin.city && (
        <section className="hero">
          <h1>
            Find your <em>audio twin</em> for real.
          </h1>
          <p>
            Spotify says someone out there listens just like you. Drop in your twin cards, add your own details, and
            when your twin does the same, you'll find each other. No sign-up.
          </p>
        </section>
      )}

      <ol className="steps" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>
            <button
              type="button"
              disabled={i > step || step === 5 || !!busy}
              onClick={() => go(i)}
              aria-current={i === step ? 'step' : undefined}
            >
              <b>{i + 1}</b>
              <span>{s}</span>
            </button>
          </li>
        ))}
      </ol>

      {error && <p className="error">{error}</p>}

      {step === 0 && (
        <section className="card">
          <h2>Your twin's card</h2>
          <p className="lead">
            Upload the “Your audio twin is close to…” screenshot. We read the city, country, age, star sign, listening
            time and join date. Or just type them in.
          </p>
          <UploadBox
            label="Twin card screenshot"
            hint="The one with the city, age, star sign, ‘Usually listens’ and ‘Joined Spotify’."
            preview={twinImg}
            busy={busy === 'twin'}
            progress={progress}
            onFile={readTwin}
          />
          <h3 className="sub">Twin details {Object.values(twinScanned).some(Boolean) && <small>green = read from your screenshot, please check</small>}</h3>
          <ProfileFields id="twin" value={d.twin} onChange={(twin) => up({ twin })} scanned={twinScanned} />
          <RawText text={rawText.twin} />
          <Nav
            onNext={() => go(1)}
            nextDisabled={!!busy || twinMissing.length > 0}
            hint={twinMissing.length ? `Still needed: ${twinMissing.map((k) => LABELS[k]).join(', ')}` : ''}
          />
        </section>
      )}

      {step === 1 && (
        <section className="card">
          <h2>Top 2 artists</h2>
          <p className="lead">Upload the “How you’re connected” card from your twin story (the one that says “you two hop from … to …”), or type the two artists in.</p>
          <UploadBox
            label="Artists screenshot"
            hint="We pick out the two artists named in the sentence."
            preview={artistImg}
            busy={busy === 'artists'}
            progress={progress}
            onFile={readArtists}
          />
          <div className="grid">
            {[0, 1].map((i) => (
              <label key={i} className={`field${d.artists[i] ? '' : ' empty'}`}>
                <span>Artist {i + 1}</span>
                <input
                  id={`artist-${i}`}
                  value={d.artists[i]}
                  autoComplete="off"
                  onChange={(e) => {
                    const a = [...d.artists] as [string, string]
                    a[i] = e.target.value
                    up({ artists: a })
                  }}
                />
              </label>
            ))}
          </div>
          {candidates.length > 2 && (
            <div className="chips">
              <span className="muted">Wrong one? Tap the right name:</span>
              {candidates.slice(0, 12).map((c) => (
                <button
                  key={c}
                  type="button"
                  className="chip"
                  onClick={() => up({ artists: d.artists[0] && d.artists[0] !== c ? [d.artists[0], c] : [c, d.artists[1]] })}
                >
                  {c}
                </button>
              ))}
            </div>
          )}
          <RawText text={rawText.artists} />
          <Nav onBack={() => go(0)} onNext={() => go(2)} nextDisabled={!!busy} hint="" />
        </section>
      )}

      {step === 2 && (
        <section className="card">
          <h2>About you</h2>
          <p className="lead">
            Now the same details, but yours. This is how your twin will recognise you, so match what Spotify would
            show about you.
          </p>
          <ProfileFields id="me" value={d.me} onChange={(me) => up({ me })} />
          <Nav
            onBack={() => go(1)}
            onNext={() => go(3)}
            nextDisabled={meMissing.length > 0}
            hint={meMissing.length ? `Still needed: ${meMissing.map((k) => LABELS[k]).join(', ')}` : ''}
          />
        </section>
      )}

      {step === 3 && (
        <section className="card">
          <h2>Check everything</h2>
          <p className="lead">Scanners make mistakes. Fix anything that's off.</p>
          <div className="review">
            <div>
              <h3 className="sub">Your twin {twinImg && <img className="mini" src={twinImg} alt="" />}</h3>
              <ProfileFields id="r-twin" value={d.twin} onChange={(twin) => up({ twin })} scanned={twinScanned} />
              <h3 className="sub">Top artists {artistImg && <img className="mini" src={artistImg} alt="" />}</h3>
              <div className="grid">
                {[0, 1].map((i) => (
                  <label key={i} className="field">
                    <span>Artist {i + 1}</span>
                    <input
                      id={`r-artist-${i}`}
                      value={d.artists[i]}
                      onChange={(e) => {
                        const a = [...d.artists] as [string, string]
                        a[i] = e.target.value
                        up({ artists: a })
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>
            <div>
              <h3 className="sub">You</h3>
              <ProfileFields id="r-me" value={d.me} onChange={(me) => up({ me })} />
            </div>
          </div>
          <Nav
            onBack={() => go(2)}
            onNext={() => go(4)}
            nextDisabled={twinMissing.length + meMissing.length > 0}
            hint={
              twinMissing.length + meMissing.length
                ? `Still needed: ${[...twinMissing.map((k) => "twin's " + LABELS[k]), ...meMissing.map((k) => 'your ' + LABELS[k])].join(', ')}`
                : ''
            }
            nextLabel="Looks right"
          />
        </section>
      )}

      {step === 4 && (
        <section className="card">
          <h2>How can your twin reach you?</h2>
          <p className="lead">
            Both optional. Only someone whose details match yours as audio twins will ever see these.
          </p>
          <div className="grid">
            <div className="field">
              <span>Social handle</span>
              <div className="pair">
                <select aria-label="Platform" value={d.platform} onChange={(e) => up({ platform: e.target.value })}>
                  {PLATFORMS.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
                <input
                  id="username"
                  placeholder="@yourname"
                  value={d.username}
                  maxLength={80}
                  onChange={(e) => up({ username: e.target.value })}
                />
              </div>
            </div>
            <label className="field">
              <span>Email</span>
              <input
                id="email"
                type="email"
                placeholder="you@example.com"
                value={d.email}
                maxLength={200}
                onChange={(e) => up({ email: e.target.value })}
              />
            </label>
          </div>
          <div className="summary">
            Your twin: {d.twin.age}, {d.twin.sign}, near {[d.twin.city, d.twin.country].filter(Boolean).join(', ') || '—'},
            joined {fmtJoined(d.twin.joined)}. You: {d.me.age}, {d.me.sign}, {[d.me.city, d.me.country].filter(Boolean).join(', ') || '—'}.
          </div>
          <label className="check">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>
              Save my details so my twin can find me. I can remove them any time from my private link.
            </span>
          </label>
          {!dbConfigured && <p className="error">The database isn't connected on this build yet, so saving won't work.</p>}
          <Nav
            onBack={() => go(3)}
            onNext={submit}
            nextDisabled={!agree || busy === 'submit'}
            nextLabel={busy === 'submit' ? 'Saving…' : 'Find my twin'}
            hint=""
          />
        </section>
      )}

      {step === 5 && secret && (
        <section className="card">
          <h2>You're in.</h2>
          <PrivateLink secret={secret} />
          <Matches
            secret={secret}
            onDeleted={() => {
              localStorage.setItem(SECRETS_KEY, JSON.stringify(savedSecrets().filter((s) => s !== secret)))
              setD(newDraft())
              setSecret(null)
            }}
          />
          <button className="link" onClick={() => setD(newDraft())}>
            Start a new entry
          </button>
        </section>
      )}
    </main>
  )
}

function PrivateLink({ secret }: { secret: string }) {
  const url = `${location.origin}${location.pathname}#/me/${secret}`
  const [copied, setCopied] = useState(false)
  return (
    <div className="private">
      <p>
        <b>Your private link.</b> Bookmark it to check for your twin later or to remove your entry. Don't share it:
        anyone with it can see your matches.
      </p>
      <div className="pair">
        <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Private link" />
        <button
          className="btn small"
          onClick={async () => {
            await navigator.clipboard.writeText(url)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  )
}

function MyPage({ secret }: { secret: string }) {
  const [entry, setEntry] = useState<StoredEntry | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [gone, setGone] = useState(false)
  useEffect(() => {
    getMyEntry(secret).then(setEntry, (e: Error) => setError(e.message))
  }, [secret])

  if (gone || entry === null)
    return (
      <main>
        <section className="card">
          <h2>{gone ? 'Entry removed.' : 'Nothing here.'}</h2>
          <p className="lead">{gone ? 'Your details are gone from the site.' : 'This link has no entry (it may have been removed).'}</p>
          <a className="btn" href="#/">Start a new search</a>
        </section>
      </main>
    )
  return (
    <main>
      <section className="card">
        {error && <p className="error">{error}</p>}
        {entry === undefined && !error && <p className="muted">Loading…</p>}
        {entry && (
          <>
            <h2>Looking for your twin</h2>
            <p className="lead">
              {entry.twin_age}, {entry.twin_sign}, near {[entry.twin_city, entry.twin_country].filter(Boolean).join(', ')},
              usually listens {entry.twin_listens.toLowerCase() || '—'}, joined {fmtJoined(entry.twin_joined)}
              {entry.artists.length ? ` · ♫ ${entry.artists.join(' · ')}` : ''}
            </p>
            <PrivateLink secret={secret} />
            <Matches
              secret={secret}
              onDeleted={() => {
                localStorage.setItem(SECRETS_KEY, JSON.stringify(savedSecrets().filter((s) => s !== secret)))
                setGone(true)
              }}
            />
          </>
        )}
      </section>
    </main>
  )
}

function Nav(props: {
  onBack?: () => void
  onNext: () => void
  nextDisabled?: boolean
  hint: string
  nextLabel?: string
}) {
  return (
    <div className="nav">
      {props.onBack ? (
        <button className="btn ghost" onClick={props.onBack}>
          Back
        </button>
      ) : (
        <span />
      )}
      <div className="nav-right">
        {props.hint && <small className="muted">{props.hint}</small>}
        <button className="btn primary" onClick={props.onNext} disabled={props.nextDisabled}>
          {props.nextLabel ?? 'Next'}
        </button>
      </div>
    </div>
  )
}

function RawText({ text }: { text: string }) {
  if (!text) return null
  return (
    <details className="raw">
      <summary>What the scanner saw</summary>
      <pre>{text}</pre>
    </details>
  )
}
