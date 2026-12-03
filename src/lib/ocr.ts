import { createWorker, PSM, type Worker } from 'tesseract.js'
import { parseArtistsCard, parseTwinCard, type OcrLine } from './parse'
import type { Profile } from './types'

let workerPromise: Promise<Worker> | null = null
let progressCb: ((p: number) => void) | null = null

function getWorker() {
  if (!workerPromise) {
    workerPromise = createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text') progressCb?.(m.progress)
      },
    })
  }
  return workerPromise
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not open that image'))
    img.src = url
  })
}

/**
 * The cards are light text on a dark, noisy background. Tesseract wants
 * dark text on white, so: grayscale → invert when dark → stretch contrast.
 * Optionally crop to a region given as fractions of the image.
 */
function prepare(
  img: HTMLImageElement,
  region = { x: 0, y: 0, w: 1, h: 1 },
): HTMLCanvasElement {
  const sx = img.naturalWidth * region.x
  const sy = img.naturalHeight * region.y
  const sw = img.naturalWidth * region.w
  const sh = img.naturalHeight * region.h
  const scale = Math.min(3, Math.max(1, 1200 / img.naturalWidth))
  const c = document.createElement('canvas')
  c.width = Math.round(sw * scale)
  c.height = Math.round(sh * scale)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height)
  const d = ctx.getImageData(0, 0, c.width, c.height)
  const px = d.data
  let sum = 0
  const gray = new Uint8ClampedArray(px.length / 4)
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    // max channel keeps the coloured (green/pink) text bright
    const g = Math.max(px[i], px[i + 1], px[i + 2])
    gray[j] = g
    sum += g
  }
  const invert = sum / gray.length < 128
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    let g = invert ? 255 - gray[j] : gray[j]
    // contrast stretch: push mid-greys towards white (background)
    g = g < 110 ? 0 : g > 170 ? 255 : Math.round(((g - 110) / 60) * 255)
    px[i] = px[i + 1] = px[i + 2] = g
  }
  ctx.putImageData(d, 0, 0)
  return c
}

async function readLines(canvas: HTMLCanvasElement, scaleBack: number, psm = PSM.SPARSE_TEXT): Promise<OcrLine[]> {
  const w = await getWorker()
  await w.setParameters({ tessedit_pageseg_mode: psm })
  const { data } = await w.recognize(canvas, {}, { blocks: true, text: true })
  const out: OcrLine[] = []
  for (const b of data.blocks ?? [])
    for (const p of b.paragraphs)
      for (const l of p.lines) {
        // keep only reasonably confident words
        const text = l.words
          .filter((wd) => wd.confidence > 35)
          .map((wd) => wd.text)
          .join(' ')
        if (!text.trim()) continue
        out.push({
          text,
          x0: l.bbox.x0 / scaleBack,
          y0: l.bbox.y0 / scaleBack,
          x1: l.bbox.x1 / scaleBack,
          y1: l.bbox.y1 / scaleBack,
        })
      }
  out.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)
  return out
}

// Fixed positions on the twin card (fractions of the screenshot).
const TWIN_REGIONS = {
  location: { x: 0.05, y: 0.33, w: 0.9, h: 0.11 },
  ageSign: { x: 0.05, y: 0.455, w: 0.9, h: 0.065 },
  listensJoined: { x: 0.05, y: 0.54, w: 0.9, h: 0.07 },
}

export interface TwinScan {
  profile: Profile
  rawText: string
}

export async function scanTwinCard(file: Blob, onProgress?: (p: number) => void): Promise<TwinScan> {
  progressCb = onProgress ?? null
  const img = await loadImage(file)
  const full = prepare(img)
  const scale = full.width / img.naturalWidth
  const lines = await readLines(full, scale)
  const profile = parseTwinCard(lines, img.naturalHeight)

  // Second pass on the fixed regions for anything the first pass missed.
  const missing = (keys: (keyof Profile)[]) => keys.some((k) => !profile[k])
  const regionPass = async (r: { x: number; y: number; w: number; h: number }) => {
    const c = prepare(img, r)
    const ls = await readLines(c, 1, PSM.SINGLE_BLOCK)
    return ls.map((l) => l.text)
  }
  if (missing(['city', 'country'])) {
    const t = await regionPass(TWIN_REGIONS.location)
    const p2 = parseTwinCard(
      ['Your audio twin is close to', ...t, 'Age'].map((text, i) => ({ text, x0: 0, y0: i, x1: 1, y1: i + 1 })),
      1,
    )
    profile.city ||= p2.city
    profile.country ||= p2.country
  }
  if (missing(['age', 'sign'])) {
    const t = await regionPass(TWIN_REGIONS.ageSign)
    const p2 = parseTwinCard(['Age Star sign', ...t].map((text, i) => ({ text, x0: 0, y0: i, x1: 1, y1: i + 1 })), 1)
    profile.age ||= p2.age
    profile.sign ||= p2.sign
  }
  if (missing(['listens', 'joined'])) {
    const t = await regionPass(TWIN_REGIONS.listensJoined)
    const p2 = parseTwinCard(['Usually listens Joined Spotify', ...t].map((text, i) => ({ text, x0: 0, y0: i, x1: 1, y1: i + 1 })), 1)
    profile.listens ||= p2.listens
    profile.joined ||= p2.joined
  }
  progressCb = null
  return { profile, rawText: lines.map((l) => l.text).join('\n') }
}

export interface ArtistScan {
  artists: [string, string]
  candidates: string[]
  rawText: string
}

export async function scanArtistsCard(file: Blob, onProgress?: (p: number) => void): Promise<ArtistScan> {
  progressCb = onProgress ?? null
  const img = await loadImage(file)
  const c = prepare(img)
  const lines = await readLines(c, c.width / img.naturalWidth)
  progressCb = null
  return { ...parseArtistsCard(lines, img.naturalHeight), rawText: lines.map((l) => l.text).join('\n') }
}
