import type { CloudKeys } from './vault'
import { seal, unseal } from './vault'

export interface CloudCopy {
  text: string
  version: string
}

const MESSAGES: Record<number, string> = {
  403: 'Kod nie pasuje do tej chmury.',
  413: 'Portfel jest za duży na chmurę.',
}

async function request(method: 'GET' | 'PUT' | 'DELETE', { id }: CloudKeys, body?: object): Promise<Response> {
  const response = await fetch('/api/cloud', {
    method,
    cache: 'no-store',
    headers: { authorization: `Bearer ${id}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => { throw new Error('Brak połączenia z chmurą.') })
  if (!response.ok && response.status !== 409) throw new Error(MESSAGES[response.status] ?? 'Chmura jest chwilowo niedostępna.')
  return response
}

export async function readCloud(keys: CloudKeys): Promise<CloudCopy | null> {
  const { data, version } = await (await request('GET', keys)).json() as { data: string | null; version: string }
  return data === null ? null : { text: await unseal(data, keys.key), version }
}

/** Saves over `version`. Returns false when another device saved first. */
export async function writeCloud(keys: CloudKeys, text: string, version: string | undefined): Promise<boolean> {
  const response = await request('PUT', keys, { data: await seal(text, keys.key), version })
  return response.ok
}

export async function deleteCloud(keys: CloudKeys): Promise<void> {
  await request('DELETE', keys)
}
