// After a check: merges the pull request, or says on it why not. The check ran
// the pull request's own copy of the workflow, so its word only counts when the
// pull request left the workflow alone. That is looked up here, from GitHub.
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { guarded, guardedWhy } from './guard.mjs'
import { folder } from './project.mjs'
const { GITHUB_REPOSITORY: repo, RUN, HEAD, RESULT } = process.env
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', maxBuffer: 1e8 })
const api = (path) => JSON.parse(gh('api', 'repos/' + repo + (path && '/' + path)))
const open = JSON.parse(gh('pr', 'list', '-R', repo, '--state', 'open', '--limit', '200', '--json', 'number,headRefOid,isDraft,baseRefName'))
const pr = open.find((p) => p.headRefOid === HEAD && p.baseRefName === 'main')
if (!pr || pr.isDraft) {
  console.log('Nothing to merge: closed, a draft, or changed since.')
  process.exit(0)
}
const say = (why) => {
  // Error text can hold anything, so it can't ping people or close the quote.
  gh('pr', 'comment', String(pr.number), '-R', repo, '--body', 'Not merged yet. ' + why.replace(/@/g, '@\u200b').slice(0, 900) + '\n\nPush a fix to this branch and it gets checked again.')
  process.exit(0)
}
const files = gh('api', '--paginate', 'repos/' + repo + '/pulls/' + pr.number + '/files', '--jq', '.[]|.filename,(.previous_filename//empty)').split('\n').filter(Boolean)
const held = guarded(files)
if (held) say(guardedWhy(held))
if (files.length >= 3000) say('It changes too many files to check.')
if (RESULT !== 'success') {
  const notes = api('actions/runs/' + RUN + '/jobs').jobs.flatMap((j) => api('check-runs/' + j.id + '/annotations'))
  say(notes.find((n) => n.annotation_level === 'failure' && !/^Process completed/.test(n.message))?.message || 'The check stopped before it finished. Its log says why.')
}
// Only the commit that was checked. A later push gets its own check.
try {
  gh('pr', 'merge', String(pr.number), '-R', repo, '--squash', '--match-head-commit', HEAD)
} catch (e) {
  console.error(e.stderr)
  say('It passed, but doesn’t fit on main any more. Merge main into your branch, sort out any conflicts and push again.')
}
// A new project's post is named after its folder. The others have their post as the repo's homepage.
const fresh = repo.endsWith('/new-projects') && files.map((f) => folder.exec(f)?.[1]).find(Boolean)
const home = fresh ? 'https://opentoken2.vercel.app/p/' + fresh : api('').homepage
const link = /^https:\/\/[\w.-]+\.vercel\.app\/[\w./%-]*$/.test(home) ? home : 'https://opentoken2.vercel.app'
appendFileSync(process.env.GITHUB_OUTPUT, 'merged=yes\nnumber=' + pr.number + '\nlink=' + link + '\n')
