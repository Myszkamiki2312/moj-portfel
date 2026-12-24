// The server only sees an id and encrypted text. Both come from the code, which never leaves the user's devices.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const CODE_LENGTH = 24

export interface CloudKeys {
  id: string
  key: CryptoKey
}

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), char => char.charCodeAt(0))

/** 120 random bits, too many to guess, in groups that can be retyped on a phone. */
export function createCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
  return Array.from(bytes, byte => ALPHABET[byte % ALPHABET.length]).join('').replace(/(.{4})(?=.)/g, '$1-')
}

/** The code as it was created, or null when the text cannot be one. */
export function cleanCode(text: string): string | null {
  const code = text.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (code.length !== CODE_LENGTH || [...code].some(char => !ALPHABET.includes(char))) return null
  return code.replace(/(.{4})(?=.)/g, '$1-')
}

export async function cloudKeys(code: string): Promise<CloudKeys> {
  const encode = (text: string) => new TextEncoder().encode(text)
  const secret = await crypto.subtle.importKey('raw', encode(code), 'HKDF', false, ['deriveBits', 'deriveKey'])
  const from = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: encode('moj-portfel'), info: encode(info) })
  const id = await crypto.subtle.deriveBits(from('id'), secret, 256)
  const key = await crypto.subtle.deriveKey(from('key'), secret, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  return { id: Array.from(new Uint8Array(id), byte => byte.toString(16).padStart(2, '0')).join(''), key }
}

export async function seal(text: string, key: CryptoKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text))
  return `${toBase64(iv)}.${toBase64(new Uint8Array(sealed))}`
}

export async function unseal(data: string, key: CryptoKey): Promise<string> {
  const [iv, sealed] = data.split('.').map(fromBase64)
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, sealed))
}
