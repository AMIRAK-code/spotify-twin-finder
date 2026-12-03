import { LISTEN_TIMES, MONTHS, SIGNS, type Profile } from '../lib/types'

interface Props {
  value: Profile
  onChange: (p: Profile) => void
  id: string
  /** highlight fields that were filled by the scanner */
  scanned?: Partial<Record<keyof Profile, boolean>>
}

export function ProfileFields({ value, onChange, id, scanned = {} }: Props) {
  const set = (k: keyof Profile) => (e: { target: { value: string } }) =>
    onChange({ ...value, [k]: e.target.value })
  const cls = (k: keyof Profile) => `field${scanned[k] ? ' scanned' : ''}${value[k] ? '' : ' empty'}`

  return (
    <div className="grid">
      <label className={cls('city')}>
        <span>City</span>
        <input id={`${id}-city`} value={value.city} onChange={set('city')} placeholder="Dushanbe" autoComplete="off" />
      </label>
      <label className={cls('country')}>
        <span>Country</span>
        <input id={`${id}-country`} value={value.country} onChange={set('country')} placeholder="Tajikistan" autoComplete="off" />
      </label>
      <label className={cls('age')}>
        <span>Age</span>
        <input
          id={`${id}-age`}
          type="number"
          inputMode="numeric"
          min={10}
          max={110}
          value={value.age}
          onChange={set('age')}
          placeholder="34"
        />
      </label>
      <label className={cls('sign')}>
        <span>Star sign</span>
        <select id={`${id}-sign`} value={value.sign} onChange={set('sign')}>
          <option value="">Choose…</option>
          {SIGNS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <label className={cls('listens')}>
        <span>Usually listens</span>
        <select id={`${id}-listens`} value={value.listens} onChange={set('listens')}>
          <option value="">Choose…</option>
          {LISTEN_TIMES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <div className={cls('joined')}>
        <span>Joined Spotify</span>
        <div className="pair">
          <select
            aria-label="Joined month"
            id={`${id}-joined-month`}
            value={value.joined.slice(5, 7)}
            onChange={(e) => onChange({ ...value, joined: `${value.joined.slice(0, 4) || YEARS[0]}-${e.target.value}` })}
          >
            <option value="">Month</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={String(i + 1).padStart(2, '0')}>
                {m.slice(0, 3)}
              </option>
            ))}
          </select>
          <select
            aria-label="Joined year"
            id={`${id}-joined-year`}
            value={value.joined.slice(0, 4)}
            onChange={(e) => onChange({ ...value, joined: `${e.target.value}-${value.joined.slice(5, 7) || '01'}` })}
          >
            <option value="">Year</option>
            {YEARS.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </div>
      </div>
    </div>
  )
}

const YEARS = Array.from({ length: new Date().getFullYear() - 2007 }, (_, i) => String(new Date().getFullYear() - i))
