/** Parses a JSON request body, or returns undefined when it is not JSON or is longer than allowed. */
export async function readJsonBody(request: Request, maximumBytes: number): Promise<unknown> {
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json' ||
      Number(request.headers.get('content-length')) > maximumBytes || !request.body) return

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maximumBytes) {
        await reader.cancel()
        return
      }
      chunks.push(value)
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return
  } finally {
    reader.releaseLock()
  }
}
