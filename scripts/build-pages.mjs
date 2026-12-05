import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

export async function packagePages(directory = 'dist', env = process.env) {
  const config = JSON.parse(env.XBOARD_FRONTEND_CONFIG ?? '{}')
  const settings = config.settings
  if (settings?.base_url !== '/' || !/^[\w-]+$/.test(settings?.secure_path ?? ''))
    throw Error('Invalid Pages admin connection settings')
  const origin = new URL(env.XBOARD_API_BASE ?? '')
  if (
    origin.protocol !== 'https:' ||
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash ||
    origin.pathname !== '/'
  )
    throw Error('Pages API must use an HTTPS origin')

  const html = await readFile(join(directory, 'index.html'), 'utf8')
  const configTag = /<script\b[^>]*\bsrc=["']\/settings\.js["'][^>]*>\s*<\/script>/g
  if (html.match(configTag)?.length !== 1) throw Error('Expected one admin connection script')
  const settingsSource = `window.XBOARD_ADMIN_CONFIG = { apiOrigin: window.location.origin, securePath: ${JSON.stringify(settings.secure_path)} };\n`
  const settingsFile = `settings.${createHash('sha256').update(settingsSource).digest('hex').slice(0, 12)}.js`
  const proxy = await readFile(new URL('./pages-proxy.mjs', import.meta.url), 'utf8')
  await writeFile(join(directory, 'settings.js'), settingsSource)
  await writeFile(join(directory, settingsFile), settingsSource)
  await writeFile(
    join(directory, 'index.html'),
    html.replace(configTag, `<script data-cfasync="false" src="/${settingsFile}"></script>`),
  )
  await writeFile(join(directory, '_worker.js'), proxy)
  await writeFile(
    join(directory, '_routes.json'),
    JSON.stringify({
      version: 1,
      include: ['/api/v2', '/api/v2/*', '/monitor', '/monitor/*'],
      exclude: [],
    }),
  )
  await writeFile(
    join(directory, '_headers'),
    ['/settings.js', `/${settingsFile}`, '/index.html', '/loading.css', '/build-info.json']
      .map((path) => `${path}\n  Cache-Control: no-cache\n`)
      .join(''),
  )
  await mkdir(join(directory, 'assets'), { recursive: true })
  await writeFile(
    join(directory, 'assets', '404.html'),
    '<!doctype html><html lang="en"><title>Not found</title><body>Asset not found</body></html>\n',
  )
  await writeFile(
    join(directory, 'build-info.json'),
    JSON.stringify({ commit: env.CF_PAGES_COMMIT_SHA || 'local' }) + '\n',
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await packagePages()
