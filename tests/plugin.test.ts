import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import { pluginPayload, pluginValues, savePluginConfig } from '../src/domain/plugin'
const source = {
  key: { type: 'password', value: 'fixture-only' },
  optional: { type: 'text', value: null },
  advanced: { type: 'json', value: { nested: [0, false, null] } },
}
it('preserves untouched null and advanced values in a replacing plugin save', () => {
  expect(pluginPayload(source, { key: 'updated' })).toEqual({
    key: 'updated',
    optional: null,
    advanced: { nested: [0, false, null] },
  })
  expect(() => pluginPayload(source, { unlisted: 1 })).toThrow('未知')
})
it('verifies a message-only write receipt by loading the complete configuration again', async () => {
  const next = { ...source, key: { ...source.key, value: 'updated' } }
  const f = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ data: source })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'success' })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ data: next })))
  const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', f)
  expect(pluginValues(await savePluginConfig(api, 'fixture', source, { key: 'updated' }))).toEqual(
    pluginPayload(source, { key: 'updated' }),
  )
  expect(JSON.parse(f.mock.calls[1][1].body).config.optional).toBeNull()
})
