import { fixedInMarker, renderFixedIn } from './comment.ts'
import { CONFIG_PATH, loadConfig } from './config.ts'
import type { GitHub } from './github.ts'
import { compareVersions, parseVersion } from './semver.ts'
import type { AppIdentity, Outcome } from './triage.ts'
import { isOwn } from './triage.ts'

export type ReleasePayload = {
  workflow_run?: { conclusion?: string | null }
  repository?: { default_branch: string }
}

export type FixedInContext = AppIdentity & {
  payload: ReleasePayload
  github: GitHub
  // The release tag. Empty takes the release with the highest version.
  tag?: string
}

export type Release = {
  tag: string
  version: string
  previous: string | null
}

/** Gives the version after the last `@` of a tag, or null. */
export function tagVersion(tag: string): string | null {
  const at = tag.lastIndexOf('@')
  if (at <= 0) return null
  const version = tag.slice(at + 1)
  return parseVersion(version) ? version : null
}

/**
 * Finds the release of a tag, or of the highest version, and the release
 * with the next lower version.
 */
export function findRelease(tags: string[], wanted?: string): Release | null {
  const releases = tags
    .map((tag) => ({ tag, version: tagVersion(tag) }))
    .filter((release): release is { tag: string; version: string } => {
      return release.version !== null
    })
    .sort((a, b) =>
      compareVersions(parseVersion(b.version)!, parseVersion(a.version)!),
    )
  const index = wanted
    ? releases.findIndex((release) => release.tag === wanted)
    : 0
  const release = releases[index]
  if (index < 0 || !release) return null
  return { ...release, previous: releases[index + 1]?.tag ?? null }
}

export async function fixedIn(context: FixedInContext): Promise<Outcome> {
  const { github, payload } = context
  const done = (summary: string, failed = false) => ({ summary, failed })
  const repository = payload.repository
  if (!repository) return done('The event has no repository. No comments.')
  const run = payload.workflow_run
  if (run && run.conclusion !== 'success') {
    return done(`The release run ended with ${run.conclusion}. No comments.`)
  }
  const config = loadConfig(
    await github.getText(CONFIG_PATH, repository.default_branch),
  )
  if (!config.issue.fixedIn) {
    return done('The repo turns the fixed-in comment off.')
  }
  const release = findRelease(await github.listTags(), context.tag || undefined)
  if (!release) {
    return context.tag
      ? done(`No release tag is named ${context.tag}.`, true)
      : done('The repo has no release tag. No comments.')
  }
  if (!release.previous) {
    return done(`${release.tag} is the first release. No comments.`)
  }

  const range = await github.compareCommits(release.previous, release.tag)
  const inRange = new Set(range.commits)
  // A closed issue that changed later comes back from `since` too.
  const closed = (await github.listClosedIssues(range.baseDate))
    .filter((issue) => issue.stateReason === 'completed')
    .filter((issue) => issue.closedAt >= range.baseDate)
    .sort((a, b) => a.number - b.number)

  const packageName = config.issue.version
    ? config.issue.version.package
    : undefined
  const marker = fixedInMarker(release.version)
  const results: string[] = []
  for (const issue of closed) {
    const closer = await github.findCloser(issue.number)
    if (!closer.commits.some((commit) => inRange.has(commit))) continue
    const comments = await github.listComments(issue.number)
    if (comments.some((c) => c.body.includes(marker) && isOwn(c, context))) {
      results.push(`- #${issue.number}: has the comment already.`)
      continue
    }
    await github.createComment(
      issue.number,
      renderFixedIn(release.version, release.tag, packageName),
    )
    results.push(`- #${issue.number}: comment.`)
  }

  return done(
    [
      `### ${release.tag}`,
      '',
      `${release.previous}...${release.tag}: ${range.commits.length} commits.`,
      results.length > 0
        ? `Fixed issues:\n${results.join('\n')}`
        : 'No issue that this release fixed.',
    ].join('\n'),
  )
}
