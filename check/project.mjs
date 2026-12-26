// What a new project's folder says about itself.
export const topics = ['Health', 'Technology', 'Science', 'Business', 'Energy', 'Finance', 'Culture', 'Music', 'ML', 'Games', 'Climate', 'Space', 'Other']
export const folder = /^([a-z][a-z0-9-]{1,39})\//
export const reserved = ['clips', 'assets', 'remixes', 'new-projects', 'opentoken']
const words = (s) => s.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]*>/g, '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim()
export function about(readme, settings) {
  const lines = String(readme || '').replace(/\r/g, '').split('\n')
  const at = lines.findIndex((l) => /^#\s+\S/.test(l))
  const title = at < 0 ? '' : words(lines[at].slice(1)).slice(0, 120)
  const text = lines.slice(at + 1).join('\n').split(/\n\s*\n/).map((p) => p.trim()).find((p) => p && !/^(#|!\[|```|[-*] |\|)/.test(p)) || ''
  let topic
  try { topic = JSON.parse(settings).topic } catch {}
  return { title, body: words(text).slice(0, 1000), topic: topics.includes(topic) ? topic : null }
}
