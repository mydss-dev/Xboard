// Preview-only proxy. Never merge this branch's proxy into the production admin.
const denied = (message, status = 405) =>
  Response.json({ message }, { status, headers: { 'Cache-Control': 'private, no-store' } })
const projected = {
  'server/group/fetch': ['id', 'name'],
  'server/machine/fetch': [
    'id',
    'name',
    'notes',
    'is_active',
    'servers_count',
    'last_seen_at',
    'load_status',
  ],
  'server/machine/nodes': ['id', 'name', 'type', 'port', 'enabled', 'machine_id'],
  'server/machine/history': [
    'recorded_at',
    'cpu',
    'mem_used',
    'mem_total',
    'disk_used',
    'disk_total',
    'net_in_speed',
    'net_out_speed',
  ],
}
const pick = (row, keys) =>
  Object.fromEntries(keys.filter((k) => Object.hasOwn(row, k)).map((k) => [k, row[k]]))
const localPrefix = '/api/v2/routing_preview/'
const loginPath = '/api/v2/passport/auth/login'
const userPath = '/api/v2/user/info'

export default {
  async fetch(request, env) {
    const input = new URL(request.url)
    const path = input.pathname
    if (!/^\/(?:api\/v2|monitor)(?:\/|$)/.test(path)) return env.ASSETS.fetch(request)
    if (request.headers.has('Origin') && request.headers.get('Origin') !== input.origin)
      return denied('此预览不接受跨站请求。', 403)
    const login = path === loginPath && request.method === 'POST'
    const leaf = path.startsWith(localPrefix) ? path.slice(localPrefix.length) : ''
    const key = Object.hasOwn(projected, leaf) ? leaf : ''
    const user = path === userPath
    if (!login && (request.method !== 'GET' || (!key && !user)))
      return denied('只读预览：此操作不发送到正式后端。')
    const base = env.XBOARD_PREVIEW_UPSTREAM
    const adminPath = env.XBOARD_UPSTREAM_ADMIN_PATH
    let upstream
    try {
      upstream = new URL(base)
      if (
        upstream.protocol !== 'https:' ||
        upstream.username ||
        upstream.password ||
        upstream.pathname !== '/' ||
        upstream.search ||
        upstream.hash ||
        !/^[\w-]+$/.test(adminPath ?? '')
      )
        return denied('预览后端未配置。', 503)
    } catch {
      return denied('预览后端未配置。', 503)
    }
    upstream.pathname = key ? '/api/v2/' + adminPath + '/' + key : path
    const headers = new Headers({ Accept: 'application/json' })
    let body
    if (login) {
      let credentials
      try {
        if (!request.headers.get('Content-Type')?.startsWith('application/json'))
          return denied('请使用预览登录页。', 415)
        const raw = await request.text()
        if (raw.length > 4096) return denied('登录请求过大。', 413)
        credentials = JSON.parse(raw)
      } catch {
        return denied('登录请求格式不正确。', 400)
      }
      if (typeof credentials?.email !== 'string' || typeof credentials?.password !== 'string')
        return denied('请输入账号和密码。', 400)
      headers.set('Content-Type', 'application/json')
      body = JSON.stringify({ email: credentials.email, password: credentials.password })
    } else {
      const auth = request.headers.get('Authorization')
      if (!auth?.startsWith('Bearer ')) return denied('请先登录。', 401)
      headers.set('Authorization', auth)
    }
    if (key === 'server/machine/nodes' || key === 'server/machine/history') {
      const id = input.searchParams.get('machine_id')
      if (!id || !/^[1-9]\d{0,14}$/.test(id)) return denied('主机 ID 不正确。', 400)
      upstream.searchParams.set('machine_id', id)
      if (key.endsWith('/history')) {
        const hours = Number(input.searchParams.get('range_hours'))
        if (!Number.isInteger(hours) || hours < 1 || hours > 24)
          return denied('历史范围不正确。', 400)
        upstream.searchParams.set('range_hours', String(hours))
        upstream.searchParams.set('limit', '1440')
      }
    }
    try {
      const result = await fetch(upstream, {
        method: request.method,
        headers,
        body,
        redirect: 'manual',
        cf: { cacheEverything: false, cacheTtl: 0 },
      })
      if (!result.ok) {
        return denied(
          result.status === 401 || result.status === 403
            ? '登录无效或当前账号没有管理权限。'
            : '现有 API 未接受请求。',
          result.status >= 400 ? result.status : 502,
        )
      }
      const payload = (await result.json()).data
      if (login && typeof payload?.auth_data === 'string')
        return Response.json(
          { data: { auth_data: payload.auth_data } },
          { headers: { 'Cache-Control': 'private, no-store' } },
        )
      if (user && typeof payload?.email === 'string')
        return Response.json(
          { data: { email: payload.email } },
          { headers: { 'Cache-Control': 'private, no-store' } },
        )
      if (key && Array.isArray(payload)) {
        const rows = payload.map((row) => {
          const out = pick(row, projected[key])
          if (
            key === 'server/machine/fetch' &&
            out.load_status &&
            typeof out.load_status === 'object'
          )
            out.load_status = pick(out.load_status, ['cpu', 'updated_at'])
          return out
        })
        return Response.json({ data: rows }, { headers: { 'Cache-Control': 'private, no-store' } })
      }
      return denied('现有 API 返回的格式不符合预览约定。', 502)
    } catch {
      return denied('预览无法连接现有 API。', 502)
    }
  },
}
