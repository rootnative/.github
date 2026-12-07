// `*` and `?` stop at `/`, and `**` crosses it. `**/` also matches no folder,
// so `**/CLAUDE.md` matches a `CLAUDE.md` at the root.
export function globToRegExp(glob: string): RegExp {
  let source = ''
  for (let index = 0; index < glob.length; index++) {
    const char = glob[index]!
    if (char === '*' && glob[index + 1] === '*') {
      const folders = glob[index + 2] === '/'
      source += folders ? '(?:.*/)?' : '.*'
      index += folders ? 2 : 1
    } else if (char === '*') {
      source += '[^/]*'
    } else if (char === '?') {
      source += '[^/]'
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    }
  }
  return new RegExp(`^${source}$`)
}

export function matchesGlob(path: string, glob: string): boolean {
  return globToRegExp(glob).test(path)
}
