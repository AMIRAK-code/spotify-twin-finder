import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Entry } from './types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

let client: SupabaseClient | null = null
export const dbConfigured = Boolean(url && key)

function db() {
  if (!url || !key) throw new Error('The database is not connected yet.')
  client ??= createClient(url, key, { auth: { persistSession: false } })
  return client
}

export interface Match {
  kind: 'mutual' | 'my_twin' | 'their_twin'
  score: number
  created_at: string
  city: string
  country: string
  age: number | null
  sign: string
  listens: string
  joined: string
  artists: string[]
  handle: string
  email: string
}

export async function submitEntry(entry: Entry): Promise<string> {
  const { data, error } = await db().rpc('submit_twin_entry', {
    entry: { ...entry, artists: entry.artists.filter((a) => a.trim()) },
  })
  if (error) throw new Error(error.message)
  return data as string
}

export async function findMatches(secret: string): Promise<Match[]> {
  const { data, error } = await db().rpc('find_twin_matches', { p_secret: secret })
  if (error) throw new Error(error.message)
  return (data ?? []) as Match[]
}

export interface StoredEntry {
  self_city: string
  self_country: string
  self_age: number | null
  self_sign: string
  self_listens: string
  self_joined: string
  twin_city: string
  twin_country: string
  twin_age: number | null
  twin_sign: string
  twin_listens: string
  twin_joined: string
  artists: string[]
  handle: string
  email: string
  created_at: string
}

export async function getMyEntry(secret: string): Promise<StoredEntry | null> {
  const { data, error } = await db().rpc('get_my_twin_entry', { p_secret: secret })
  if (error) throw new Error(error.message)
  return ((data as StoredEntry[]) ?? [])[0] ?? null
}

export async function deleteMyEntry(secret: string): Promise<boolean> {
  const { data, error } = await db().rpc('delete_my_twin_entry', { p_secret: secret })
  if (error) throw new Error(error.message)
  return Boolean(data)
}
