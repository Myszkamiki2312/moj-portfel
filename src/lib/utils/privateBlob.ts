import { get } from '@vercel/blob'

/** Reads a JSON file from the private Blob store, with the version to pass as `ifMatch` when replacing it. */
export async function readPrivateJson(path: string): Promise<{ value: unknown; version: string } | null> {
  const blob = await get(path, { access: 'private', useCache: false, abortSignal: AbortSignal.timeout(7000) })
  if (!blob) return null
  // A compressed answer has a weak tag (W/"..."), which the store never accepts when writing.
  const version = blob.blob.etag?.replace(/^W\//, '')
  if (blob.statusCode !== 200 || !version) throw new Error('Blob storage unavailable')
  return { value: await new Response(blob.stream).json(), version }
}
