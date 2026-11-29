import { describe, expect, it } from 'vitest'
import type { Match } from './api'
import { emptyFilters, filterMatches, movement, options, sortMatches } from './filters'

function match(over: Partial<Match>): Match {
  return {
    rank: 1, score: 50, company_slug: 'acme', title: 'Data Engineer', location_match: 'remote_us',
    seniority: 'mid', why: null, posting_url: 'https://example.com', skill_score: 0.5,
    experience_score: 0.5, level_score: 0.5, freshness_score: 0.5, matched_skills: [],
    missing_required_skills: [], years_min: null, first_seen_date: '2026-11-20',
    posting_key: 'lever:acme:1', is_new: false, prev_rank: 1, ...over,
  }
}

const rows = [
  match({ rank: 1, score: 90, company_slug: 'stripe', matched_skills: ['python', 'dbt'], seniority: 'senior' }),
  match({ rank: 2, score: 70, company_slug: 'ramp', title: 'Analytics Engineer', is_new: true, prev_rank: null }),
  match({ rank: 3, score: 40, company_slug: 'zoox', location_match: 'chicago', prev_rank: 1, seniority: null }),
]

describe('filterMatches', () => {
  it('keeps everything with empty filters', () => {
    expect(filterMatches(rows, emptyFilters)).toHaveLength(3)
  })
  it('needs every search word, across company, title and skills', () => {
    expect(filterMatches(rows, { ...emptyFilters, search: 'stripe dbt' }).map((m) => m.rank)).toEqual([1])
    expect(filterMatches(rows, { ...emptyFilters, search: 'stripe analytics' })).toHaveLength(0)
    expect(filterMatches(rows, { ...emptyFilters, search: 'ANALYTICS' }).map((m) => m.rank)).toEqual([2])
  })
  it('filters by seniority, treating null as unknown', () => {
    expect(filterMatches(rows, { ...emptyFilters, seniority: 'unknown' }).map((m) => m.rank)).toEqual([3])
  })
  it('filters by location, min score and new', () => {
    expect(filterMatches(rows, { ...emptyFilters, location: 'chicago' }).map((m) => m.rank)).toEqual([3])
    expect(filterMatches(rows, { ...emptyFilters, minScore: 60 }).map((m) => m.rank)).toEqual([1, 2])
    expect(filterMatches(rows, { ...emptyFilters, newOnly: true }).map((m) => m.rank)).toEqual([2])
  })
})

describe('sortMatches', () => {
  it('sorts by a column either way', () => {
    expect(sortMatches(rows, { key: 'company_slug', desc: false }).map((m) => m.company_slug)).toEqual(['ramp', 'stripe', 'zoox'])
    expect(sortMatches(rows, { key: 'score', desc: true }).map((m) => m.rank)).toEqual([1, 2, 3])
  })
  it('sorts new entries first when sorting by movement, descending', () => {
    expect(sortMatches(rows, { key: 'movement', desc: true }).map((m) => m.rank)).toEqual([2, 1, 3])
  })
  it('does not mutate its input', () => {
    const copy = [...rows]
    sortMatches(rows, { key: 'score', desc: false })
    expect(rows).toEqual(copy)
  })
})

describe('movement', () => {
  it('is positive when a posting moved up', () => {
    expect(movement(match({ rank: 2, prev_rank: 5 }))).toBe(3)
    expect(movement(match({ rank: 5, prev_rank: 2 }))).toBe(-3)
    expect(movement(match({ prev_rank: null }))).toBe(Infinity)
  })
})

describe('options', () => {
  it('lists distinct values, most common first', () => {
    expect(options(rows, (m) => m.location_match)).toEqual(['remote_us', 'chicago'])
    expect(options(rows, (m) => m.seniority)).toEqual(['mid', 'senior', 'unknown'])
  })
})
