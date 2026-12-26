import { posix } from 'node:path'
import { parse } from 'acorn'

// Reads the code without running it: does every file parse, and does each thing
// a file imports exist? Merging two changes breaks that first.
export function problems(files) {
  const found = []
  const modules = new Map()
  for (const [path, text] of files) {
    if (path.endsWith('.json')) {
      try {
        JSON.parse(text)
      } catch (e) {
        found.push(path + ' isn’t valid JSON: ' + String(e.message).slice(0, 120))
      }
    }
    if (!/\.m?js$/.test(path)) continue
    try {
      modules.set(path, parse(text, { sourceType: 'module', ecmaVersion: 'latest', allowHashBang: true, locations: true }))
    } catch (e) {
      try {
        parse(text, { sourceType: 'script', ecmaVersion: 'latest', allowHashBang: true })
        continue // an older kind of script, loaded without type="module"
      } catch {}
      found.push(path + ' has an error: ' + String(e.message).slice(0, 160))
      modules.set(path, null)
    }
  }
  const named = (id) => id.name ?? id.value
  const bound = (p) =>
    !p ? []
    : p.type === 'Identifier' ? [p.name]
    : p.type === 'ObjectPattern' ? p.properties.flatMap((x) => bound(x.value || x.argument))
    : p.type === 'ArrayPattern' ? p.elements.flatMap(bound)
    : bound(p.left || p.argument)
  const target = (from, to) => (/^\.{0,2}\//.test(to) ? posix.join(posix.dirname(from), to.replace(/[?#].*/, '')) : null)
  const known = new Map()
  // Null means it can't be told, so nothing is reported.
  function exported(path) {
    if (known.has(path)) return known.get(path)
    known.set(path, null)
    const tree = modules.get(path)
    if (!tree) return null
    const names = new Set()
    for (const n of tree.body) {
      if (n.type === 'ExportDefaultDeclaration') names.add('default')
      if (n.type === 'ExportNamedDeclaration') {
        for (const s of n.specifiers) names.add(named(s.exported))
        const d = n.declaration
        if (d) for (const name of d.declarations ? d.declarations.flatMap((x) => bound(x.id)) : [d.id.name]) names.add(name)
      }
      if (n.type === 'ExportAllDeclaration') {
        if (n.exported) names.add(named(n.exported))
        else {
          const at = target(path, n.source.value)
          const more = at && exported(at)
          if (!more) return null
          for (const name of more) names.add(name)
        }
      }
    }
    known.set(path, names)
    return names
  }
  for (const [path, tree] of modules)
    for (const n of tree?.body || []) {
      if (!n.source) continue
      const at = target(path, n.source.value)
      if (!at) continue
      if (!modules.has(at)) {
        found.push(path + ' loads ' + n.source.value + ', which isn’t there.')
        continue
      }
      const has = exported(at)
      if (!has) continue
      for (const s of n.specifiers || []) {
        const name = s.type === 'ImportDefaultSpecifier' ? 'default' : s.type === 'ImportSpecifier' ? named(s.imported) : n.type === 'ExportNamedDeclaration' ? named(s.local) : null
        if (name && !has.has(name)) found.push(path + ' uses ' + name + ' from ' + n.source.value + ', which doesn’t have it.')
      }
    }
  return found
}
