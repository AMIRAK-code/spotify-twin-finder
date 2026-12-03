/** One person's profile, as shown on the "audio twin" card. */
export interface Profile {
  city: string
  country: string
  age: string
  sign: string
  listens: string
  /** "YYYY-MM" (from <input type="month">) */
  joined: string
}

export interface Contact {
  handle: string
  email: string
}

export interface Entry {
  twin: Profile
  artists: [string, string]
  me: Profile
  contact: Contact
}

export const emptyProfile = (): Profile => ({
  city: '',
  country: '',
  age: '',
  sign: '',
  listens: '',
  joined: '',
})

export const SIGNS = [
  'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
  'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces',
] as const

export const LISTEN_TIMES = [
  'Morning', 'Afternoon', 'Evening', 'Night', 'Late night',
] as const

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const
