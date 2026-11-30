import { useEffect, useState } from 'react'

export type Loadable<T> =
  | { state: 'loading' }
  | { state: 'error'; error: Error }
  | { state: 'ready'; data: T }

/**
 * Run an API call whenever `deps` change, and track loading / error / data.
 * A response that arrives after the deps changed again is ignored, so a slow
 * Athena query for an old dt can't overwrite a newer one.
 */
export function useApi<T>(load: () => Promise<T>, deps: unknown[]): Loadable<T> {
  const [result, setResult] = useState<Loadable<T>>({ state: 'loading' })

  useEffect(() => {
    let current = true
    setResult({ state: 'loading' })
    load().then(
      (data) => current && setResult({ state: 'ready', data }),
      (error: Error) => current && setResult({ state: 'error', error }),
    )
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return result
}
