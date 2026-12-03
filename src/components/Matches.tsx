import { useCallback, useEffect, useState } from 'react'
import { deleteMyEntry, findMatches, type Match } from '../lib/db'
import { MONTHS } from '../lib/types'

const KIND: Record<Match['kind'], string> = {
  mutual: 'Mutual twins',
  my_twin: 'Looks like your twin',
  their_twin: 'You look like their twin',
}

export const fmtJoined = (j: string) => {
  const [y, m] = j.split('-')
  return y ? `${m ? MONTHS[Number(m) - 1]?.slice(0, 3) + ' ' : ''}${y}` : '—'
}

function contactLink(handle: string): string | null {
  const h = handle.trim()
  if (/^https?:\/\//i.test(h)) return h
  const m = h.match(/^(instagram|x|tiktok|telegram):\s*@?([\w.]+)$/i)
  if (!m) return null
  const u = m[2]
  switch (m[1].toLowerCase()) {
    case 'instagram':
      return `https://instagram.com/${u}`
    case 'x':
      return `https://x.com/${u}`
    case 'tiktok':
      return `https://tiktok.com/@${u}`
    case 'telegram':
      return `https://t.me/${u}`
  }
  return null
}

export function Matches({ secret, onDeleted }: { secret: string; onDeleted?: () => void }) {
  const [matches, setMatches] = useState<Match[] | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setMatches(await findMatches(secret))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [secret])

  useEffect(() => {
    void load()
  }, [load])

  const remove = async () => {
    if (!confirm('Remove your entry? Nobody will be able to find you any more. This cannot be undone.')) return
    try {
      await deleteMyEntry(secret)
      onDeleted?.()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <section className="matches">
      <div className="row between">
        <h2>Your matches</h2>
        <button className="btn ghost small" onClick={load} disabled={loading}>
          {loading ? 'Checking…' : 'Check again'}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {matches && matches.length === 0 && (
        <div className="empty-state">
          <p className="big">No twin here yet.</p>
          <p>
            Your entry is saved. When someone whose details match your twin card signs up, they show up here — and
            they can see you. Keep your private link and check back, or share the site so your twin finds it.
          </p>
        </div>
      )}
      {matches?.map((m, i) => {
        const link = contactLink(m.handle)
        return (
          <article key={i} className={`match ${m.kind}`}>
            <span className="tag">{KIND[m.kind]}</span>
            <h3>
              {[m.city, m.country].filter(Boolean).join(', ') || 'Somewhere'}
            </h3>
            <dl>
              <div><dt>Age</dt><dd>{m.age ?? '—'}</dd></div>
              <div><dt>Star sign</dt><dd>{m.sign || '—'}</dd></div>
              <div><dt>Listens</dt><dd>{m.listens || '—'}</dd></div>
              <div><dt>Joined</dt><dd>{fmtJoined(m.joined)}</dd></div>
            </dl>
            {m.artists.length > 0 && <p className="artists">♫ {m.artists.join(' · ')}</p>}
            <div className="contact">
              {!m.handle && !m.email && <p className="muted">They didn't leave contact details.</p>}
              {m.handle &&
                (link ? (
                  <a href={link} target="_blank" rel="noopener noreferrer nofollow">{m.handle}</a>
                ) : (
                  <span>{m.handle}</span>
                ))}
              {m.email && <a href={`mailto:${m.email}`}>{m.email}</a>}
            </div>
          </article>
        )
      })}
      <button className="link danger" onClick={remove}>
        Remove my entry
      </button>
    </section>
  )
}
