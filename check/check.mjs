// Decides whether a pull request can go live. site is the project as it would
// be after merging, with main as the commit before it. It says why not in plain
// words, because the reason is posted on the pull request.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { problems } from './code.mjs'
import { guarded, guardedWhy } from './guard.mjs'
import { about, folder, reserved, topics } from './project.mjs'

const site = resolve(process.argv[2])
const git = (...a) => execFileSync('git', ['-c', 'safe.directory=*', '-C', site, ...a], { encoding: 'utf8', maxBuffer: 1e9 })
const no = (why) => {
  // GitHub shows this on the pull request, and merge.mjs reads it from there.
  const line = why.replace(/\s+/g, ' ').slice(0, 900)
  console.error(process.env.CI ? '::error::' + line.replace(/%/g, '%25') : line)
  process.exit(1)
}
const changed = git('diff', '--name-only', '-z', 'HEAD^1', 'HEAD').split('\0').filter(Boolean)
if (!changed.length) no('It doesn’t change any files.')
const held = guarded(changed)
if (held) no(guardedWhy(held))
const main = (f) => {
  try {
    return git('show', 'HEAD^1:' + f)
  } catch {}
}
// In the repo where projects start, a pull request adds one folder and nothing else.
let fresh
if (/"new-projects"/.test(main('opentoken.json') || '')) {
  const names = new Set(changed.map((f) => folder.exec(f)?.[1]))
  fresh = [...names][0]
  if (names.size !== 1 || !fresh) no('Add one new folder for your project, in lowercase like paper-boats, and leave everything else alone.')
  if (reserved.includes(fresh) || git('ls-tree', '--name-only', 'HEAD^1', fresh).trim() || (await fetch('https://github.com/monterey-ai-labs/' + fresh, { method: 'HEAD' })).status === 200)
    no('There is already a project called ' + fresh + '. Pick another folder name, or change that one in its own repo.')
  const read = (f) => (existsSync(join(site, fresh, f)) ? readFileSync(join(site, fresh, f), 'utf8') : '')
  if (!read('index.html')) no('Add ' + fresh + '/index.html, the page people open.')
  const { title, body, topic } = about(read('README.md'), read('opentoken.json'))
  if (!title || !body) no('Add ' + fresh + '/README.md with “# Its name” and then a short paragraph saying what it is. That is the post people see.')
  if (!topic) no('Add ' + fresh + '/opentoken.json with a topic, like { "topic": "Games" }. It can be ' + topics.join(', ') + '.')
}
const files = git('ls-tree', '-r', '-z', '-l', 'HEAD').split('\0').filter(Boolean).map((l) => /^(\d+) \w+ \w+ +(\S+)\t(.*)$/s.exec(l).slice(1))
for (const [mode, size, path] of files) {
  if (mode === '120000' || mode === '160000') no(path + ' is a link to somewhere else. Put the real file there.')
  if (+size > 25e6) no(path + ' is over 25 MB. Make it smaller.')
}
if (files.reduce((n, f) => n + (+f[1] || 0), 0) > 400e6) no('The whole project would be over 400 MB.')

// Only what this change broke. Something odd that was already there is let be.
const code = (rev) => {
  const list = git('ls-tree', '-r', '-z', '--name-only', rev).split('\0').filter((f) => /\.(m?js|json)$/.test(f))
  return new Map(list.filter((f) => rev !== 'HEAD' || existsSync(join(site, f))).map((f) => [f, git('show', rev + ':' + f)]))
}
const before = new Set(problems(code('HEAD^1')))
const broken = problems(code('HEAD')).filter((p) => !before.has(p))
if (broken.length) no(broken.slice(0, 3).join(' '))

const pages = fresh ? [fresh + '/index.html'] : [...new Set(changed.map((f) => /^remixes\/[^/]+\//.exec(f)?.[0] || ''))].map((d) => d + 'index.html').filter((p) => existsSync(join(site, p)))
const lost = ['index.html', ...changed].find((f) => /(^|\/)index\.html$/.test(f) && !existsSync(join(site, f)) && git('ls-tree', '--name-only', 'HEAD^1', f).trim())
if (lost) no(lost + ' is gone. That is the page people open.')
if (!pages.length) {
  if (existsSync(join(site, 'index.html'))) pages.push('index.html')
  else if (changed.every((f) => /\.md$|^LICENSE$/.test(f))) process.exit(0)
  else no('There is no page to open yet. Add index.html, or remixes/<name>/index.html for a separate take.')
}
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4' }
const policy = readFileSync(new URL('./policy.txt', import.meta.url), 'utf8').trim()
const settings = existsSync(join(site, 'opentoken.json')) ? JSON.parse(readFileSync(join(site, 'opentoken.json'), 'utf8')) : {}
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] })

// Opens one page the way OpenToken shows it, and reports what went wrong.
async function visit(root, path, seconds) {
  const missing = [], said = []
  const server = createServer((req, res) => {
    let at = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (at.endsWith('/')) at += 'index.html'
    const file = join(root, at)
    if (!file.startsWith(root + '/') || at.startsWith('/.git') || !existsSync(file) || !statSync(file).isFile()) {
      if (at !== '/favicon.ico') missing.push(at.slice(1))
      res.statusCode = 404
      return res.end()
    }
    res.setHeader('Content-Type', types[extname(at)] || 'application/octet-stream')
    // The same limits as on OpenToken, so nothing passes here and fails there.
    res.setHeader('Content-Security-Policy', policy)
    res.end(readFileSync(file))
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  // Small, because there is no graphics card here.
  const page = await browser.newPage({ viewport: { width: 360, height: 240 } })
  page.on('pageerror', (e) => said.push(e.message))
  page.on('console', (m) => m.type() === 'error' && /Content Security Policy/.test(m.text()) && said.push(m.text()))
  page.on('dialog', (d) => d.dismiss().catch(() => {}))
  await page.goto('http://127.0.0.1:' + server.address().port + '/' + path, { waitUntil: 'load', timeout: 60000 }).catch((e) => said.push(e.message))
  const start = Date.now()
  const ready = path === 'index.html' && typeof settings.ready === 'string' && settings.ready
  let up = true
  if (ready)
    for (up = false; !up && !said.length && !missing.length && Date.now() - start < seconds * 1000; await page.waitForTimeout(500).catch(() => {}))
      up = await page.locator(ready).count().then((n) => n > 0, () => false)
  if (ready) console.log(path, up ? 'ready after' : 'not ready after', Math.round((Date.now() - start) / 1000), 's')
  if (up) await page.waitForTimeout(6000)
  await page.close()
  server.closeAllConnections()
  server.close()
  return { said, missing: [...new Set(missing)], up }
}
for (const path of pages) {
  const now = await visit(site, path, 150)
  if (now.said.length) no(path + ' has an error when it opens: ' + now.said[0])
  if (now.missing.length) no(path + ' loads files that aren’t there: ' + now.missing.slice(0, 4).join(', '))
  if (now.up) continue
  // Too slow for this machine, or stuck? The version that is live now tells.
  const old = mkdtempSync(join(tmpdir(), 'main-'))
  git('worktree', 'add', '-q', '--detach', old, 'HEAD^1')
  if ((await visit(old, path, 180)).up) no(path + ' never finishes loading.')
}
await browser.close()
console.log('Works.')
