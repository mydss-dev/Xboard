import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, connection, XboardApi, type Connection } from '@/api/client'
const CONFIG = 'xboard-admin:connection:v1',
  SESSION = 'xboard-admin:session:v1'
function initialConfig(): Connection {
  try {
    return (
      JSON.parse(localStorage.getItem(CONFIG) ?? 'null') ?? {
        apiOrigin: window.XBOARD_ADMIN_CONFIG?.apiOrigin ?? '',
        securePath: window.XBOARD_ADMIN_CONFIG?.securePath ?? '',
      }
    )
  } catch {
    return { apiOrigin: '', securePath: '' }
  }
}
type State = 'signed-out' | 'checking' | 'ready' | 'error'
interface Session {
  api: XboardApi
  config: Connection
  state: State
  error: string
  connect: (c: Connection, email: string, password: string) => Promise<void>
  logout: () => void
  retry: () => void
}
const Context = createContext<Session | null>(null)
export function SessionProvider({ children }: { children: ReactNode }) {
  const cache = useQueryClient()
  const [config, setConfig] = useState(initialConfig)
  const [token, setToken] = useState(() => sessionStorage.getItem(SESSION) ?? '')
  const [state, setState] = useState<State>(token ? 'checking' : 'signed-out')
  const [error, setError] = useState('')
  const logout = () => {
    sessionStorage.removeItem(SESSION)
    setToken('')
    setState('signed-out')
    cache.clear()
  }
  const api = useMemo(() => new XboardApi(config, token, fetch, logout), [config, token])
  useEffect(() => {
    if (!token) return
    let active = true
    setState('checking')
    api
      .authorize()
      .then(() => {
        if (active) setState('ready')
      })
      .catch((e) => {
        if (active) {
          setError(e.message)
          if (e instanceof ApiError && [401, 403].includes(e.status)) logout()
          else setState('error')
        }
      })
    return () => {
      active = false
    }
  }, [api])
  async function connect(raw: Connection, email: string, password: string) {
    const next = connection(raw)
    const nextToken = await new XboardApi(next).login(email, password)
    cache.clear()
    localStorage.setItem(CONFIG, JSON.stringify(next))
    sessionStorage.setItem(SESSION, nextToken)
    setConfig(next)
    setToken(nextToken)
    setError('')
  }
  return (
    <Context.Provider
      value={{ api, config, state, error, connect, logout, retry: () => setConfig({ ...config }) }}
    >
      {children}
    </Context.Provider>
  )
}
export function useSession() {
  const value = useContext(Context)
  if (!value) throw Error('SessionProvider required')
  return value
}
