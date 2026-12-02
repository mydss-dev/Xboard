import fs from 'node:fs/promises'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
const root = path.resolve(import.meta.dirname, '..')
const backend = path.resolve(process.argv[2] ?? path.join(root, '../Xboard'))
const sha = execFileSync('git', ['-C', backend, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const endpoints = []
for (const version of ['V1', 'V2']) {
  const folder = path.join(backend, 'app/Http/Routes', version)
  for (const file of (await fs.readdir(folder)).sort()) {
    if (!['AdminRoute.php', 'PassportRoute.php', 'UserRoute.php'].includes(file)) continue
    const lines = (await fs.readFile(path.join(folder, file), 'utf8')).split(/\r?\n/)
    const stack = []
    for (const [i, line] of lines.entries()) {
      if (line.trim().startsWith('//')) continue
      if (line.includes('$router->group([')) stack.push('')
      if (line.includes("'prefix' => admin_setting(")) stack[stack.length - 1] = '{secure_path}'
      const prefix = line.match(/'prefix'\s*=>\s*'([^']+)'/)
      if (prefix) stack[stack.length - 1] = prefix[1]
      const route = line.match(/\$router->(get|post|any)\s*\(\s*'([^']+)'\s*,\s*(.*)/)
      if (route) {
        const [, , suffix, handler] = route
        const url =
          '/api/' +
          version.toLowerCase() +
          '/' +
          [...stack, suffix.replace(/^\//, '')].filter(Boolean).join('/')
        endpoints.push({
          method: route[1].toUpperCase(),
          path: url,
          handler: handler.replace(/\);\s*$/, '').trim(),
          source: `app/Http/Routes/${version}/${file}:${i + 1}`,
          protected:
            file === 'AdminRoute.php'
              ? 'admin + log'
              : file === 'UserRoute.php'
                ? 'user'
                : 'public',
        })
      }
      if (line.trim() === '});') stack.pop()
    }
  }
}
await fs.mkdir(path.join(root, 'docs'), { recursive: true })
await fs.writeFile(
  path.join(root, 'docs/api-inventory.json'),
  JSON.stringify(
    {
      backendCommit: sha,
      note: 'Static route inventory; availability is separately verified against the configured deployment. Admin prefix is runtime-configured.',
      endpoints,
    },
    null,
    2,
  ) + '\n',
)
await fs.writeFile(
  path.join(root, 'docs/api-inventory.md'),
  `# XBoard API 清单\n\n后端提交：\`${sha}\`。共 ${endpoints.length} 个声明路由。此清单来自源码，不等于全部已接入或已在线验证。\n\n管理前缀为后端运行时 secure_path；所有管理路由受 admin + log 中间件保护。\n\n| 方法 | 路径 | 权限 | 源码位置 |\n| --- | --- | --- | --- |\n` +
    endpoints
      .map((e) => `| ${e.method} | \`${e.path}\` | ${e.protected} | ${e.source} |`)
      .join('\n') +
    '\n',
)
console.log({
  backendCommit: sha,
  endpoints: endpoints.length,
  admin: endpoints.filter((e) => e.protected === 'admin + log').length,
})
