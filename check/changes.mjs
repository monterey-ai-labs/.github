// Lists the latest changes for OpenToken: what, who, when, and what to open.
// Written into the published site after everything else, so a pull request can't fake it.
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { about, folder } from './project.mjs'
const site = process.argv[2], repo = process.env.GITHUB_REPOSITORY
const git = (...a) => execFileSync('git', ['-C', site, ...a], { encoding: 'utf8' }).trim()
const api = (path) => JSON.parse(execFileSync('gh', ['api', 'repos/' + repo + '/' + path], { encoding: 'utf8', maxBuffer: 1e8 }))
const sha = git('rev-parse', 'HEAD')
const changes = [], projects = []
const text = (f) => (existsSync(join(site, f)) ? readFileSync(join(site, f), 'utf8') : '')
const cover = (dir) => ['cover.png', 'cover.jpg', 'cover.jpeg', 'cover.webp'].find((f) => existsSync(join(site, dir, f))) || null
const starts = /"new-projects"/.test(text('opentoken.json'))
for (const c of api('commits?per_page=12&sha=' + sha)) {
  if (!c.parents.length) continue // the first commit only sets the project up
  const files = (api('commits/' + c.sha).files || []).map((f) => f.filename)
  const remix = files.map((f) => /^remixes\/[^/]+\//.exec(f)?.[0]).find(Boolean)
  const page = remix && existsSync(join(site, remix, 'index.html')) ? remix + 'index.html' : existsSync(join(site, 'index.html')) ? 'index.html' : null
  if (starts) {
    const name = files.map((f) => folder.exec(f)?.[1]).find(Boolean)
    if (name && existsSync(join(site, name, 'index.html')) && !projects.some((p) => p.name === name))
      projects.push({ name, ...about(text(name + '/README.md'), text(name + '/opentoken.json')), cover: cover(name), sha: c.sha, login: c.author?.login || null, by: c.author?.login || c.commit.author.name.slice(0, 60), avatar: c.author?.avatar_url || null, at: Date.parse(c.commit.committer.date) })
    continue
  }
  const title = c.commit.message.split('\n')[0], pr = / \(#(\d+)\)$/.exec(title)?.[1]
  changes.push({ sha: c.sha, title: title.replace(/ \(#\d+\)$/, '').slice(0, 200), login: c.author?.login || null, name: c.author?.login || c.commit.author.name.slice(0, 60), avatar: c.author?.avatar_url || null, url: 'https://github.com/' + repo + (pr ? '/pull/' + pr : '/commit/' + c.sha), at: Date.parse(c.commit.committer.date), page, kind: remix ? 'remix' : files.every((f) => /\.md$|^LICENSE$|^opentoken\.json$|^\.git/.test(f)) ? 'notes' : 'change' })
}
rmSync(join(site, '.git'), { recursive: true, force: true })
writeFileSync(join(site, 'opentoken-changes.json'), JSON.stringify({ repo, sha, page: existsSync(join(site, 'index.html')), cover: cover('.'), changes, ...(starts ? { projects } : {}) }, null, 1))
appendFileSync(process.env.GITHUB_OUTPUT, 'sha=' + sha + '\n')
