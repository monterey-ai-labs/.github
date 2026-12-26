// Decides whether a pull request can go live. site is the project as it would
// be after merging, with main as the commit before it. It says why not in plain
// words, because the reason is posted on the pull request.
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { problems } from './code.mjs'

const site = resolve(process.argv[2])
const git = (...a) => execFileSync('git', ['-c', 'safe.directory=*', '-C', site, ...a], { encoding: 'utf8', maxBuffer: 1e9 })
const no = (why) => {
  console.error(why)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'reason=' + why.replace(/\s+/g, ' ').slice(0, 900) + '\n')
  process.exit(1)
}
const changed = git('diff', '--name-only', '-z', 'HEAD^1', 'HEAD').split('\0').filter(Boolean)
if (!changed.length) no('It doesn’t change any files.')
// Everyone's agents read these files or run what is in them, so nobody can change them unseen.
const guarded = changed.find((f) => /(^|\/)(\.[^/]|(agents|claude|gemini|copilot-instructions)[^/]*\.md$|package\.json$|.*\.(sh|command|bat|ps1)$)/i.test(f))
if (guarded) no(guarded + ' tells other people’s computers what to do, so a person has to approve that part. Take it out to go live now.')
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

const pages = [...new Set(changed.map((f) => /^remixes\/[^/]+\//.exec(f)?.[0] || ''))].map((d) => d + 'index.html').filter((p) => existsSync(join(site, p)))
const lost = ['index.html', ...changed].find((f) => /(^|\/)index\.html$/.test(f) && !existsSync(join(site, f)) && git('ls-tree', '--name-only', 'HEAD^1', f).trim())
if (lost) no(lost + ' is gone. That is the page people open.')
if (!pages.length) {
  if (existsSync(join(site, 'index.html'))) pages.push('index.html')
  else if (changed.every((f) => /\.md$|^LICENSE$/.test(f))) process.exit(0)
  else no('There is no page to open yet. Add index.html, or remixes/<name>/index.html for a separate take.')
}
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4' }
let missing = []
const server = createServer((req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (path.endsWith('/')) path += 'index.html'
  const file = join(site, path)
  if (!file.startsWith(site + '/') || path.startsWith('/.git') || !existsSync(file) || !statSync(file).isFile()) {
    if (path !== '/favicon.ico') missing.push(path.slice(1))
    res.statusCode = 404
    return res.end()
  }
  res.setHeader('Content-Type', types[extname(path)] || 'application/octet-stream')
  // The same limits as on OpenToken, so nothing passes here and fails there.
  res.setHeader('Content-Security-Policy', readFileSync(new URL('./policy.txt', import.meta.url), 'utf8').trim())
  res.end(readFileSync(file))
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] })
const settings = existsSync(join(site, 'opentoken.json')) ? JSON.parse(readFileSync(join(site, 'opentoken.json'), 'utf8')) : {}
for (const path of pages) {
  missing = []
  const said = []
  const page = await browser.newPage({ viewport: { width: 1000, height: 640 } })
  page.on('pageerror', (e) => said.push(e.message))
  page.on('console', (m) => m.type() === 'error' && /Content Security Policy/.test(m.text()) && said.push(m.text()))
  page.on('dialog', (d) => d.dismiss().catch(() => {}))
  await page.goto('http://127.0.0.1:' + server.address().port + '/' + path, { waitUntil: 'load', timeout: 60000 }).catch((e) => said.push(e.message))
  const ready = path === 'index.html' && typeof settings.ready === 'string' && settings.ready
  if (ready) {
    const start = Date.now()
    const up = await page.click(ready, { trial: true, timeout: 240000 }).then(() => true, () => false)
    console.log(up ? 'Ready after ' + Math.round((Date.now() - start) / 1000) + ' s' : 'Never got ready')
    if (!up && !said.length) said.push('it never finished loading (' + ready + ' can’t be pressed)')
  }
  await page.waitForTimeout(6000)
  console.log(path, said, missing)
  if (said.length) no(path + ' has an error when it opens: ' + said[0])
  if (missing.length) no(path + ' loads files that aren’t there: ' + [...new Set(missing)].slice(0, 4).join(', '))
  await page.close()
}
await browser.close()
server.close()
console.log('Works.')
