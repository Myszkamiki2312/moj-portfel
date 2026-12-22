// How long past `revalidate` a cached response is still acceptable.
const GRACE_SECONDS = 300

/**
 * Cached fetch with a bounded age. Next.js answers with an expired entry of any
 * age while it refreshes in the background, so after a quiet period the first
 * visitor would get old quotes presented as current ones.
 */
export async function fetchFresh(url: string | URL, revalidate: number, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(url, { ...init, next: { revalidate } })
  // Cached entries keep the upstream Date header. Without one the age is unknown.
  const age = (Date.now() - Date.parse(response.headers?.get('date') ?? '')) / 1000
  return age > revalidate + GRACE_SECONDS ? fetch(url, { ...init, cache: 'no-store' }) : response
}
