import { afterEach, expect, it, vi } from 'vitest'
import proxy from '../scripts/pages-proxy-readonly.mjs'
const base = 'https://preview.example.test'
const env = {
  XBOARD_PREVIEW_UPSTREAM: 'https://upstream.example.test',
  XBOARD_UPSTREAM_ADMIN_PATH: 'separate',
  ASSETS: { fetch: async () => new Response('asset') },
}
const run = (path: string, options?: RequestInit) =>
  proxy.fetch(new Request(base + path, options), env)
afterEach(() => vi.unstubAllGlobals())
it('blocks mutation, token access, and method override at the preview boundary', async () => {
  const f = vi.fn()
  vi.stubGlobal('fetch', f)
  for (const path of ['save', 'drop', 'resetToken', 'getToken', 'installCommand']) {
    for (const method of ['POST', 'GET', 'DELETE']) {
      expect((await run('/api/v2/routing_preview/server/machine/' + path, { method })).status).toBe(
        405,
      )
    }
  }
  expect((await run('/api/v2/separate/server/machine/fetch')).status).toBe(405)
  expect((await run('/api/v2/user/info')).status).toBe(401)
  expect(
    (
      await run('/api/v2/passport/auth/login', {
        method: 'POST',
        headers: { Origin: 'https://unrelated.example.test' },
      })
    ).status,
  ).toBe(403)
  expect(f).not.toHaveBeenCalled()
})
it('sends only the real login fields and never relays cookies or follows redirects', async () => {
  const f = vi
    .fn()
    .mockResolvedValue(
      Response.json(
        { data: { auth_data: 'Bearer test', anything: 'hidden' } },
        { headers: { 'Set-Cookie': 'cookie=private' } },
      ),
    )
  vi.stubGlobal('fetch', f)
  const res = await run('/api/v2/passport/auth/login?not_forwarded=1', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: 'cookie=private' },
    body: JSON.stringify({
      email: 'fixture@example.test',
      password: 'fixture-only',
      _method: 'DELETE',
    }),
  })
  expect(await res.json()).toEqual({ data: { auth_data: 'Bearer test' } })
  expect(res.headers.has('Set-Cookie')).toBe(false)
  const [url, init] = f.mock.calls[0]
  expect(String(url)).toBe('https://upstream.example.test/api/v2/passport/auth/login')
  expect(init.redirect).toBe('manual')
  expect(init.headers.has('Cookie')).toBe(false)
  expect(JSON.parse(init.body)).toEqual({ email: 'fixture@example.test', password: 'fixture-only' })
})
it('queries the configured upstream and returns only machine-list fields', async () => {
  const f = vi
    .fn()
    .mockResolvedValue(
      Response.json({
        data: [
          {
            id: 8,
            name: 'fixture',
            token: 'private',
            load_status: { cpu: 4, device_id: 'private' },
          },
        ],
      }),
    )
  vi.stubGlobal('fetch', f)
  const res = await run('/api/v2/routing_preview/server/machine/fetch?_method=DELETE', {
    headers: { Authorization: 'Bearer test', 'X-HTTP-Method-Override': 'DELETE' },
  })
  expect(await res.json()).toEqual({ data: [{ id: 8, name: 'fixture', load_status: { cpu: 4 } }] })
  const [url, init] = f.mock.calls[0]
  expect(String(url)).toBe('https://upstream.example.test/api/v2/separate/server/machine/fetch')
  expect(init.headers.get('Authorization')).toBe('Bearer test')
  expect(init.headers.has('X-HTTP-Method-Override')).toBe(false)
})
