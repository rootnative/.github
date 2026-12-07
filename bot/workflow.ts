export const WORKFLOW_PATH = /^\.github\/workflows\/[^/]+\.ya?ml$/

const USES = /^\s*(?:-\s+)?uses:\s*(["']?)([^\s"'#]+)\1\s*(?:#\s*(\S.*))?$/

/**
 * Gives the problems of one workflow file. It reads the text line by line,
 * with no YAML parser, so it knows only the shapes that the org uses.
 */
export function lintWorkflow(
  path: string,
  text: string,
  owner: string,
): string[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const problems: string[] = []
  lines.forEach((line, index) => {
    const match = USES.exec(line)
    if (!match) return
    const problem = checkPin(match[2]!, match[3], owner)
    if (problem) problems.push(`\`${path}\` line ${index + 1}: ${problem}`)
  })
  const missing = jobsWithoutPermissions(lines, owner)
  if (missing.length > 0) {
    problems.push(
      `\`${path}\`: set \`permissions\` at the top level, or in each job. These jobs have none: ${missing.map((job) => `\`${job}\``).join(', ')}.`,
    )
  }
  return problems
}

function checkPin(
  ref: string,
  comment: string | undefined,
  owner: string,
): string | null {
  if (ref.startsWith('./')) return null
  if (ref.startsWith('docker://')) {
    return /@sha256:[0-9a-f]{64}$/.test(ref)
      ? null
      : `pin \`${ref}\` to an image digest (\`@sha256:...\`).`
  }
  const at = ref.lastIndexOf('@')
  const name = at === -1 ? ref : ref.slice(0, at)
  const version = at === -1 ? '' : ref.slice(at + 1)
  const ownRepo = name.split('/')[0]!.toLowerCase() === owner.toLowerCase()
  if (ownRepo && version === 'main') return null
  if (!/^[0-9a-f]{40}$/.test(version)) {
    const tag = version || '<tag>'
    return `pin \`${ref}\` to a full commit SHA, with the tag in a comment: \`uses: ${name}@<sha> # ${tag}\`.`
  }
  if (!comment) {
    return `add the tag in a comment after the SHA of \`${name}\`, for example \`# v1.2.3\`.`
  }
  return null
}

function jobsWithoutPermissions(lines: string[], owner: string): string[] {
  if (lines.some((line) => /^permissions:/.test(line))) return []
  const start = lines.findIndex((line) => /^jobs:\s*(#.*)?$/.test(line))
  if (start === -1) return []

  type Job = { name: string; keyIndent?: number; permissions: boolean }
  const jobs: Job[] = []
  let jobIndent: number | undefined
  for (const line of lines.slice(start + 1)) {
    if (/^\s*(#.*)?$/.test(line)) continue
    const indent = line.length - line.trimStart().length
    if (indent === 0) break
    jobIndent ??= indent
    const job = jobs.at(-1)
    if (indent === jobIndent) {
      jobs.push({ name: line.trim().replace(/:.*$/, ''), permissions: false })
    } else if (job && indent > jobIndent) {
      // Lines of a `run: |` block sit deeper than the keys of the job, so
      // the first deeper line gives the indent of the keys.
      job.keyIndent ??= indent
      if (indent === job.keyIndent && isCovered(line, owner)) {
        job.permissions = true
      }
    }
  }
  return jobs.filter((job) => !job.permissions).map((job) => job.name)
}

// A job that calls a reusable workflow of the org needs no `permissions`.
// The called workflow sets its own, and the bot checks them in its own repo.
function isCovered(line: string, owner: string): boolean {
  if (/^\s*permissions:/.test(line)) return true
  const call = /^\s*uses:\s*["']?([^\s"'#/]+)\//.exec(line)
  return call !== null && call[1]!.toLowerCase() === owner.toLowerCase()
}
