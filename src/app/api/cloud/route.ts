import { createHash } from 'node:crypto'
import { BlobPreconditionFailedError, del, get, put } from '@vercel/blob'
import { NextRequest, NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/utils/readJsonBody'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// One encrypted portfolio for the whole site: strangers cannot use up the owner's free storage.
const PATH = 'portfolio-cloud/state-v1.json'
const MAXIMUM_BYTES = 1024 * 1024
const headers = { 'Cache-Control': 'no-store' }

interface Stored {
  owner: string
  data: string
}

const fail = (status: number) => NextResponse.json({ error: 'Chmura odrzuciła żądanie.' }, { status, headers })

/** The hash of the caller's id: a leaked file does not reveal how to overwrite it. */
function callerOf(request: NextRequest): string | null {
  const id = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('authorization') ?? '')?.[1]
  return id ? createHash('sha256').update(id).digest('hex') : null
}

async function readStored(): Promise<(Stored & { version: string }) | null> {
  const blob = await get(PATH, { access: 'private', useCache: false, abortSignal: AbortSignal.timeout(7000) })
  if (!blob) return null
  if (blob.statusCode !== 200 || !blob.blob.etag) throw new Error('Cloud storage unavailable')
  return { ...await new Response(blob.stream).json() as Stored, version: blob.blob.etag }
}

async function forOwner(request: NextRequest, answer: (caller: string, stored: Awaited<ReturnType<typeof readStored>>) => Promise<NextResponse>) {
  const caller = callerOf(request)
  if (!caller) return fail(401)
  try {
    const stored = await readStored()
    return stored && stored.owner !== caller ? fail(403) : await answer(caller, stored)
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) return fail(409)
    console.error('Cloud API error:', error)
    return fail(503)
  }
}

export async function GET(request: NextRequest) {
  return forOwner(request, async (_, stored) => NextResponse.json({ data: stored?.data ?? null, version: stored?.version }, { headers }))
}

export async function PUT(request: NextRequest) {
  if (Number(request.headers.get('content-length')) > MAXIMUM_BYTES) return fail(413)
  const body = await readJsonBody(request, MAXIMUM_BYTES) as { data?: unknown; version?: unknown } | undefined
  const data = body?.data
  if (typeof data !== 'string' || !/^[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/.test(data)) return fail(400)

  return forOwner(request, async (owner, stored) => {
    if (stored?.version !== body?.version) return fail(409)
    const saved = await put(PATH, JSON.stringify({ owner, data } satisfies Stored), {
      access: 'private',
      addRandomSuffix: false,
      contentType: 'application/json',
      allowOverwrite: Boolean(stored),
      ifMatch: stored?.version,
      abortSignal: AbortSignal.timeout(7000),
    })
    return NextResponse.json({ version: saved.etag }, { headers })
  })
}

export async function DELETE(request: NextRequest) {
  return forOwner(request, async (_, stored) => {
    if (stored) await del(PATH, { abortSignal: AbortSignal.timeout(7000) })
    return NextResponse.json({ deleted: true }, { headers })
  })
}
