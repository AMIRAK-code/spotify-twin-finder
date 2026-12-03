import { LISTEN_TIMES, MONTHS, SIGNS, type Profile, emptyProfile } from './types'

/** A line of OCR text with its position (pixels in the source image). */
export interface OcrLine {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
}

export function levenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (!m) return n
  if (!n) return m
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    prev = cur
  }
  return prev[n]
}

const clean = (s: string) =>
  s
    .replace(/[|_~`'"“”‘’«»<>{}[\]\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')

/** Closest option to `word`, if close enough (OCR typos tolerated). */
export function fuzzyPick<T extends string>(word: string, options: readonly T[], maxRatio = 0.34): T | '' {
  const w = letters(word)
  if (w.length < 3) return ''
  let best: T | '' = ''
  let bestD = Infinity
  for (const o of options) {
    const d = levenshtein(w, letters(o))
    if (d < bestD) {
      bestD = d
      best = o
    }
  }
  return best && bestD <= Math.max(1, Math.floor(letters(best).length * maxRatio)) ? best : ''
}

const words = (s: string) => s.split(/[\s,.;:!?·•-]+/).filter(Boolean)

function findSign(text: string): string {
  for (const w of words(text)) {
    const s = fuzzyPick(w, SIGNS, 0.25)
    if (s) return s
  }
  return ''
}

function findListens(text: string): string {
  const l = letters(text)
  if (/latenight|latenite/.test(l)) return 'Late night'
  for (const w of words(text)) {
    // "Evening" vs "Even" etc: require a reasonably long token
    const t = fuzzyPick(w, LISTEN_TIMES, 0.3)
    if (t) return t
  }
  return ''
}

function findJoined(text: string): string {
  const toks = words(text)
  for (let i = 0; i < toks.length; i++) {
    const yearMatch = toks[i].match(/^(20[0-3]\d)$/)
    if (!yearMatch) continue
    const year = yearMatch[1]
    // month is usually the token right before the year
    for (const j of [i - 1, i - 2]) {
      if (j < 0) continue
      const tok = toks[j]
      const short = letters(tok).slice(0, 3)
      let idx = MONTHS.findIndex((m) => letters(m) === letters(tok))
      if (idx < 0) idx = MONTHS.findIndex((m) => letters(m).slice(0, 3) === short)
      if (idx < 0) {
        const f = fuzzyPick(tok, MONTHS, 0.34)
        idx = f ? MONTHS.indexOf(f) : -1
      }
      if (idx >= 0) return `${year}-${String(idx + 1).padStart(2, '0')}`
    }
    return `${year}-01`
  }
  return ''
}

function findAge(text: string): string {
  for (const w of words(text)) {
    const m = w.replace(/[oO]/g, '0').match(/^(\d{2})$/)
    if (m) {
      const n = Number(m[1])
      if (n >= 13 && n <= 99) return String(n)
    }
  }
  return ''
}

function splitLocation(raw: string[]): { city: string; country: string } {
  const joined = clean(raw.join(' ')).replace(/^close to\s*/i, '')
  const comma = joined.indexOf(',')
  if (comma >= 0) {
    return { city: clean(joined.slice(0, comma)), country: clean(joined.slice(comma + 1).replace(/,/g, ' ')) }
  }
  if (raw.length >= 2) return { city: clean(raw[0]), country: clean(raw.slice(1).join(' ')) }
  return { city: joined, country: '' }
}

const LABEL = /\b(age|star ?sign|usually|listens|joined|spotify)\b/i

/**
 * Parse the "Your audio twin is close to …" card.
 * Works on label anchors first ("close to", "Age", "Usually listens"),
 * then falls back to the card's fixed vertical layout.
 */
export function parseTwinCard(lines: OcrLine[], imgH: number): Profile {
  const p = emptyProfile()
  const L = lines.map((l) => ({ ...l, text: clean(l.text) })).filter((l) => l.text)
  const all = L.map((l) => l.text).join('\n')

  // ---- location
  const closeIdx = L.findIndex((l) => /clo\w*\s*t[o0]\b/i.test(l.text) || /twin is/i.test(l.text))
  let locLines: string[] = []
  if (closeIdx >= 0) {
    // the heading itself may already contain the place: "...close to Dushanbe,"
    const tail = L[closeIdx].text.split(/clo\w*\s*t[o0]/i)[1]?.trim()
    if (tail) locLines.push(tail)
    for (let i = closeIdx + 1; i < L.length && locLines.length < 3; i++) {
      if (LABEL.test(L[i].text)) break
      locLines.push(L[i].text)
    }
  }
  if (!locLines.length) {
    // fixed layout: city/country sits at ~34%–43% of the card height
    locLines = L.filter((l) => {
      const cy = (l.y0 + l.y1) / 2 / imgH
      return cy > 0.33 && cy < 0.44
    }).map((l) => l.text)
  }
  Object.assign(p, splitLocation(locLines))

  // ---- values that sit under their labels
  const ageIdx = L.findIndex((l) => /\bage\b/i.test(l.text) || /star ?sign/i.test(l.text))
  const usuallyIdx = L.findIndex((l) => /usually|listens|joined/i.test(l.text))

  const valueText = (labelIdx: number) =>
    labelIdx >= 0 ? L.slice(labelIdx + 1, labelIdx + 3).map((l) => l.text).join(' ') : ''

  p.age = findAge(valueText(ageIdx)) || findAge(L.filter((l) => !/\d{1,2}:\d{2}/.test(l.text) && !/20\d\d/.test(l.text)).map((l) => l.text).join(' '))
  p.sign = findSign(valueText(ageIdx)) || findSign(all)
  p.listens = findListens(valueText(usuallyIdx).replace(/usually|listens/gi, '')) || findListens(all.replace(/usually listens/gi, ''))
  p.joined = findJoined(valueText(usuallyIdx)) || findJoined(all)
  return p
}

const ARTIST_NOISE =
  /\b(share|story|next|spotify|twin|top|artists?|your|you|both|listen|listened|minutes|plays|streams|wrapped|close to)\b|^\d{1,2}:\d{2}|^#?\d+$/i

/**
 * Parse the top-artists card. Artist names are the biggest text on that
 * card, so we keep non-label lines and rank them by text height.
 * Returns the best two plus all candidates (so the user can pick).
 */
export function parseArtistsCard(lines: OcrLine[]): { artists: [string, string]; candidates: string[] } {
  const L = lines
    .map((l) => ({
      ...l,
      text: clean(l.text)
        .replace(/^(#?\d+[.)]?|[•·-])\s+/, '') // "1. Name", "#2 Name"
        .replace(/\s+\d+$/, ''),
      h: l.y1 - l.y0,
    }))
    .filter((l) => l.text.length >= 2 && /[a-z]/i.test(l.text) && !ARTIST_NOISE.test(l.text))

  const candidates = [...new Set(L.map((l) => l.text))]
  const byHeight = [...L].sort((a, b) => b.h - a.h)
  const top = byHeight.slice(0, 2).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)
  return {
    artists: [top[0]?.text ?? '', top[1]?.text ?? ''],
    candidates,
  }
}
