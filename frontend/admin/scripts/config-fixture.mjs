import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
const backend = process.argv[2]
if (!backend) throw Error('Provide the read-only original backend checkout')
const commit = 'b85bea16d0892decb4796352e92a431c173b6134'
if (
  execFileSync('git', ['-C', backend, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== commit
)
  throw Error('Backend reference changed; review the contract before updating')
const file = 'app/Http/Controllers/V2/Admin/ConfigController.php'
const bytes = await fs.readFile(path.join(backend, file)),
  controller = bytes.toString('utf8')
const cases = []
let group = ''
const start = controller.indexOf('private function getConfigMappings'),
  end = controller.indexOf('public function save(ConfigSave')
if (start < 0 || end <= start) throw Error('Original configuration mapping not found')
for (const line of controller.slice(start, end).split('\n')) {
  const g = line.match(/^ {12}'(\w+)' => \[/)
  if (g) group = g[1]
  const f = line.match(/^ {16}'(\w+)' =>/)
  if (f && !cases.some((c) => c.key === f[1])) cases.push({ key: f[1], group })
}
if (new Set(cases.map((c) => c.group)).size !== 10 || cases.length < 80)
  throw Error('Incomplete mapping')
const result = {
  source: {
    repository: 'mydss-dev/Xboard',
    commit,
    file,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  },
  cases,
}
const target = path.resolve(import.meta.dirname, '../tests/fixtures/config-mappings.json')
await fs.mkdir(path.dirname(target), { recursive: true })
await fs.writeFile(target, JSON.stringify(result, null, 2) + '\n')
console.log({ target, fields: cases.length, source: result.source })
