// @vitest-environment node
import { expect, it } from 'vitest'
import { cleanCode, cloudKeys, createCode, seal, unseal } from './vault'

it('opens the portfolio only with the same code', async () => {
  const code = createCode()
  expect(code).toMatch(/^([2-9A-HJ-NP-Z]{4}-){5}[2-9A-HJ-NP-Z]{4}$/)
  const keys = await cloudKeys(code)
  const sealed = await seal('{"name":"Żabka"}', keys.key)
  expect(sealed).not.toContain('name')
  expect(await unseal(sealed, (await cloudKeys(cleanCode(` ${code.toLowerCase().replaceAll('-', ' ')} `)!)).key)).toBe('{"name":"Żabka"}')

  const other = await cloudKeys(createCode())
  expect(other.id).not.toBe(keys.id)
  await expect(unseal(sealed, other.key)).rejects.toThrow()
})

it('recognizes text that cannot be a code', () => {
  expect(cleanCode('ABCD-EFGH')).toBeNull()
  expect(cleanCode('0'.repeat(24))).toBeNull()
})
