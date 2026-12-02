import { useState, type FormEvent } from 'react'
import { Layers, ShieldCheck } from 'lucide-react'
import { useSession } from '@/app/session'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ErrorBox } from '@/components/common'
export function Login() {
  const session = useSession()
  const [origin, setOrigin] = useState(session.config.apiOrigin)
  const [path, setPath] = useState(session.config.securePath)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await session.connect({ apiOrigin: origin, securePath: path }, email, password)
      setPassword('')
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="login-page">
      <section className="login-aside">
        <div className="brand">
          <Layers />
          <span>XBoard</span>
        </div>
        <div>
          <p className="eyebrow">ADMIN WORKSPACE</p>
          <h1>
            让管理，
            <br />
            回归清晰。
          </h1>
          <p>
            账户、订阅与基础设施。
            <br />
            在一个专注的工作空间中管理。
          </p>
        </div>
        <p className="text-sm text-neutral-400">独立管理端 · Shadcn Admin</p>
      </section>
      <main className="login-main">
        <form onSubmit={submit} className="login-form">
          <div className="mb-8">
            <div className="mb-4 flex items-center gap-2 text-sm text-muted-foreground">
              <ShieldCheck size={18} />
              管理员访问
            </div>
            <h1 className="text-3xl font-semibold tracking-tight">登录控制台</h1>
            <p className="mt-3 text-muted-foreground">使用现有 XBoard 管理员账号继续。</p>
          </div>
          <div className="field">
            <Label htmlFor="email">邮箱</Label>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="field">
            <Label htmlFor="password">密码</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <details className="connection-settings" open={!origin || !path}>
            <summary>后端连接设置</summary>
            <div className="field mt-4">
              <Label htmlFor="api-origin">API 后端地址</Label>
              <Input
                id="api-origin"
                type="url"
                placeholder="https://example.com"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
              />
              <p>填写能够访问后端的域名。</p>
            </div>
            <div className="field">
              <Label htmlFor="secure-path">管理 API 安全路径</Label>
              <Input
                id="secure-path"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                required
              />
              <p>与后端 secure_path 配置保持一致。</p>
            </div>
          </details>
          {error != null && <ErrorBox error={error} />}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? '正在验证权限…' : '登录'}
          </Button>
          <p className="mt-5 text-center text-sm text-muted-foreground">
            会话仅保存在当前浏览器标签页。
          </p>
        </form>
      </main>
    </div>
  )
}
