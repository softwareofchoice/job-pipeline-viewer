// Filtering and sorting for the ranked list. Plain functions, no React, so
// they're easy to test (filters.test.ts). All of it runs in the browser on
// the day's list: a few hundred rows, so there's no need to ask Athena again.

import type { Match } from './api'

export interface MatchFilters {
  search: string // matched against company, title and skills
  seniority: string // '' = any
  location: string // '' = any
  minScore: number
  newOnly: boolean
}

export const emptyFilters: MatchFilters = { search: '', seniority: '', location: '', minScore: 0, newOnly: false }

export type SortKey = 'rank' | 'score' | 'company_slug' | 'title' | 'first_seen_date' | 'movement'
export interface Sort {
  key: SortKey
  desc: boolean
}

export function filterMatches(rows: Match[], f: MatchFilters): Match[] {
  const terms = f.search.toLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter((m) => {
    if (f.seniority && (m.seniority ?? 'unknown') !== f.seniority) return false
    if (f.location && (m.location_match ?? 'unknown') !== f.location) return false
    if (m.score < f.minScore) return false
    if (f.newOnly && !m.is_new) return false
    if (terms.length) {
      const haystack = [m.company_slug, m.title, ...(m.matched_skills ?? [])].join(' ').toLowerCase()
      // every word must appear somewhere: "python chicago" narrows, not widens
      if (!terms.every((t) => haystack.includes(t))) return false
    }
    return true
  })
}

/** Places moved up since the previous snapshot (positive = better). New entries count as +Infinity. */
export function movement(m: Match): number {
  return m.prev_rank == null ? Infinity : m.prev_rank - m.rank
}

export function sortMatches(rows: Match[], s: Sort): Match[] {
  const value = (m: Match): number | string => (s.key === 'movement' ? movement(m) : m[s.key])
  return [...rows].sort((a, b) => {
    const va = value(a)
    const vb = value(b)
    const c = va < vb ? -1 : va > vb ? 1 : 0
    // ties: keep the pipeline's ranking, whichever way we sort
    return (s.desc ? -c : c) || a.rank - b.rank
  })
}

/** Distinct values of a column for a filter dropdown, most common first. */
export function options(rows: Match[], pick: (m: Match) => string | null): string[] {
  const counts = new Map<string, number>()
  for (const m of rows) {
    const v = pick(m) ?? 'unknown'
    counts.set(v, (counts.get(v) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([v]) => v)
}
