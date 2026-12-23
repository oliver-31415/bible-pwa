// The owner's preferences, as on Android (data/Prefs.kt), kept in localStorage, and the theme they produce.

import { Hct, argbFromHex, hexFromArgb } from '@material/material-color-utilities'
import type { Dating } from './data/searchFilters'

export type ThemeMode = 'system' | 'light' | 'dark'
export type ReadingFont = 'system' | 'literata' | 'garamond' | 'sans'
export type LineSpacing = 'compact' | 'normal' | 'relaxed'
export type Margins = 'narrow' | 'normal' | 'wide'

export const ACCENTS: { name: string; hex: string }[] = [
  { name: 'Plum', hex: '#6b4e9b' },
  { name: 'Blue', hex: '#2b6cb0' },
  { name: 'Teal', hex: '#00796b' },
  { name: 'Green', hex: '#4f7a3a' },
  { name: 'Rose', hex: '#a64d6b' },
  { name: 'Amber', hex: '#b7791f' },
  { name: 'Slate', hex: '#5a6b7d' },
]

export const FONTS: { id: ReadingFont; label: string; family: string }[] = [
  // ui-serif is New York on Apple devices: the system's own book face.
  { id: 'system', label: 'New York', family: "ui-serif, 'New York', Georgia, serif" },
  { id: 'literata', label: 'Literata', family: "'Literata', ui-serif, Georgia, serif" },
  { id: 'garamond', label: 'Garamond', family: "'EB Garamond', ui-serif, Georgia, serif" },
  { id: 'sans', label: 'San Francisco', family: '-apple-system, system-ui, sans-serif' },
]

export const SPACING: Record<LineSpacing, { label: string; factor: number }> = {
  compact: { label: 'Compact', factor: 1.45 },
  normal: { label: 'Normal', factor: 1.63 },
  relaxed: { label: 'Relaxed', factor: 1.85 },
}

export const MARGINS: Record<Margins, { label: string; px: number }> = {
  narrow: { label: 'Narrow', px: 22 },
  normal: { label: 'Normal', px: 30 },
  wide: { label: 'Wide', px: 46 },
}

export interface Settings {
  themeMode: ThemeMode
  accent: string
  /** Warm paper tones instead of plain surfaces. */
  paper: boolean
  /** True black in dark theme. */
  pureBlack: boolean
  textScale: number
  font: ReadingFont
  spacing: LineSpacing
  margins: Margins
  verseNumbers: boolean
  headings: boolean
  // Things that take space on the page, each of which some readers won't want.
  footnoteMarkers: boolean
  /** Place names in the text are underlined and open the atlas. */
  placeLinks: boolean
  personLinks: boolean
  marginNotes: boolean
  noteLinks: boolean
  introLink: boolean
  studyButton: boolean
  /** The navigator asks for a verse after the chapter. */
  pickVerse: boolean
  /** The translation the app opens in; 0 means whichever was read last. */
  defaultTranslation: number
  /** The dates Search's Chronological order goes by. */
  dating: Dating
  /** Bible search also looks for close spellings of a word that isn't in the Bible. */
  fixSpelling: boolean
  /** Bible search lists matching Hebrew and Greek words above the verses. */
  originalInSearch: boolean
  /** The screen stays on while the app is open. */
  keepAwake: boolean
  /** The readings chosen in the family trees: a question's id, and the answer's place in its list. */
  readings: Record<string, number>
}

const DEFAULTS: Settings = {
  themeMode: 'system',
  accent: ACCENTS[0].hex,
  paper: false,
  pureBlack: false,
  textScale: 1,
  font: 'literata',
  spacing: 'normal',
  margins: 'narrow',
  verseNumbers: true,
  headings: true,
  footnoteMarkers: true,
  placeLinks: true,
  personLinks: true,
  marginNotes: true,
  noteLinks: true,
  introLink: true,
  studyButton: true,
  pickVerse: false,
  defaultTranslation: 0,
  dating: 'classical',
  fixSpelling: true,
  originalInSearch: true,
  keepAwake: false,
  readings: {},
}

const KEY = 'bible.settings'

function load(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}

const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

class SettingsStore {
  value = $state<Settings>(load())
  systemIsDark = $state(systemDark.matches)

  constructor() {
    systemDark.addEventListener('change', (e) => (this.systemIsDark = e.matches))
  }

  get dark() {
    return this.value.themeMode === 'dark' || (this.value.themeMode === 'system' && this.systemIsDark)
  }

  update(change: Partial<Settings>) {
    this.value = { ...this.value, ...change }
    try {
      localStorage.setItem(KEY, JSON.stringify(this.value))
    } catch {
      // Private browsing: the change still applies for this session.
    }
  }

  /**
   * The accent as a tint. iOS dark tints are vivid rather than pastel (systemIndigo, systemPurple sit around tone
   * 55–65 at high chroma), so dark lifts to tone 62, which still reads at over 4.5:1 on the dark page.
   */
  tint(dark = this.dark) {
    const hct = Hct.fromInt(argbFromHex(this.value.accent))
    return dark ? hexFromArgb(Hct.from(hct.hue, Math.max(hct.chroma, 48), 62).toInt()) : hexFromArgb(Hct.from(hct.hue, Math.max(hct.chroma, 36), 40).toInt())
  }

  /** A fill under white text or glyphs: in dark mode a deeper tone than the tint, so white still reads on it. */
  tintFill(dark = this.dark) {
    if (!dark) return this.tint(false)
    const hct = Hct.fromInt(argbFromHex(this.value.accent))
    return hexFromArgb(Hct.from(hct.hue, Math.max(hct.chroma, 48), 48).toInt())
  }

  readingFamily() {
    return FONTS.find((f) => f.id === this.value.font)?.family ?? FONTS[1].family
  }
}

export const settings = new SettingsStore()

/** Reflects the settings on <html>, so every component's colours follow. */
export function applyTheme() {
  $effect(() => {
    const s = settings.value
    const root = document.documentElement
    const dark = settings.dark
    root.dataset.theme = dark ? 'dark' : 'light'
    root.toggleAttribute('data-paper', s.paper)
    root.toggleAttribute('data-black', s.pureBlack)
    root.style.setProperty('--tint', settings.tint(dark))
    root.style.setProperty('--tint-fill', settings.tintFill(dark))
    root.style.setProperty('--font-reading', settings.readingFamily())
  })
}

/** The alert's dim (Overlays .dim), as a fraction of black. */
const ALERT_DIM = 0.36

/** A #rgb or #rrggbb colour under black at [alpha]; anything else as it is. */
function darken(color: string, alpha: number) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1]
  if (!hex || alpha <= 0) return color
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
  const rgb = [0, 2, 4].map((i) => Math.round(parseInt(full.slice(i, i + 2), 16) * (1 - alpha)))
  return '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join('')
}

/** What shows under the status bar: the reader's or a scrolled screen's bar, or an unscrolled screen's background. */
export type StatusTone = 'bar' | 'bg' | 'grouped'

/**
 * theme-color follows the screen beneath the status bar, darkened as the page is when a sheet dims it, for browsers
 * that tint their bars with it. (A home-screen app on iOS draws under a translucent status bar, so the page itself
 * shows there.) Once the app's own theme is known it wins over the system's, in both tags.
 */
export function setStatusBar(tone: StatusTone, dimmed: boolean, grouped: boolean, sheet = false, alert = false, bottom?: string) {
  const css = getComputedStyle(document.documentElement)
  const scrim = Number(/([\d.]+)\s*\)\s*$/.exec(css.getPropertyValue('--scrim'))?.[1] ?? 0)
  let color = css.getPropertyValue({ bar: '--bar-solid', bg: '--bg', grouped: '--bg-grouped' }[tone]).trim()
  // The page's own background shows wherever the app doesn't draw: the margins beside it in landscape, and on iOS 27 a
  // home-screen app's bottom 62 pt (the web view is moved up under the status bar without growing). It continues
  // what's at the bottom of the screen: an open sheet, else the screen's own bottom (the atlas's map) or page, darkened
  // under an alert's dim.
  const under = css.getPropertyValue(sheet ? '--bg-sheet' : bottom ?? (grouped ? '--bg-grouped' : '--bg')).trim()
  document.body.style.background = alert ? darken(under, ALERT_DIM) : under
  if (dimmed) color = darken(color, scrim)
  if (alert) color = darken(color, ALERT_DIM)
  if (!color) return
  // Swapped for fresh tags rather than edited: a home-screen app may only notice a theme-color tag that's new.
  const tags = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')]
  if (tags.length && tags.every((m) => m.content === color)) return
  for (const old of tags) {
    const m = document.createElement('meta')
    m.name = 'theme-color'
    m.content = color
    if (old.media) m.media = old.media
    old.replaceWith(m)
  }
}

/** Topic colours on a dark page: lifted to tone 70 so they read, as on Android. */
export function tagColor(argb: number, dark = settings.dark) {
  const hex = hexFromArgb(argb >>> 0)
  if (!dark) return hex
  const hct = Hct.fromInt(argb >>> 0)
  return hexFromArgb(Hct.from(hct.hue, hct.chroma, 70).toInt())
}

export const TAG_COLORS = [0xff6750a4, 0xffb3261e, 0xff00897b, 0xff1e88e5, 0xfff57c00, 0xff43a047, 0xff6d4c41, 0xff546e7a].map((c) => c | 0)
const TAG_COLOR_NAMES = ['Purple', 'Red', 'Teal', 'Blue', 'Orange', 'Green', 'Brown', 'Slate']

/** A colour's name for VoiceOver, whether a topic's or a highlight's. */
export function colourName(argb: number) {
  const i = TAG_COLORS.indexOf(argb | 0)
  return i >= 0 ? TAG_COLOR_NAMES[i] : (HIGHLIGHTS.find((h) => h.argb === (argb | 0))?.name ?? 'Colour')
}

/** The six highlight colours, with the opaque deep shade each takes on a dark page. */
export const HIGHLIGHTS: { argb: number; name: string; light: string; dark: string }[] = [
  { argb: 0xffffd54f | 0, name: 'Yellow', light: 'rgba(255, 213, 79, 0.42)', dark: '#5c4b0e' },
  { argb: 0xff81c784 | 0, name: 'Green', light: 'rgba(129, 199, 132, 0.42)', dark: '#24472c' },
  { argb: 0xff64b5f6 | 0, name: 'Blue', light: 'rgba(100, 181, 246, 0.42)', dark: '#1d4060' },
  { argb: 0xfff48fb1 | 0, name: 'Pink', light: 'rgba(244, 143, 177, 0.42)', dark: '#5e2a43' },
  { argb: 0xffffb74d | 0, name: 'Orange', light: 'rgba(255, 183, 77, 0.42)', dark: '#66391a' },
  { argb: 0xffb39ddb | 0, name: 'Purple', light: 'rgba(179, 157, 219, 0.42)', dark: '#3f3666' },
]

export function highlightFill(argb: number, dark = settings.dark) {
  const h = HIGHLIGHTS.find((x) => x.argb === argb)
  if (!h) return dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)'
  return dark ? h.dark : h.light
}
