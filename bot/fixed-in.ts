import { fixedInMarker, renderFixedIn, renderFixedOnBranch } from './comment.ts'
import { CONFIG_PATH, loadConfig } from './config.ts'
import type { Closer, GitHub } from './github.ts'
import { matchesGlob } from './glob.ts'
import { compareVersions, parseVersion } from './semver.ts'
import type { AppIdentity, Outcome } from './triage.ts'
import { isOwn } from './triage.ts'

export type ReleasePayload = {
  workflow_run?: { conclusion?: string | null; head_branch?: string | null }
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
 * Gives the line of a release branch, such as `0.1` for `release/0.1.x`, or
 * null for another branch.
 */
export function releaseLine(branch?: string | null): string | null {
  const match = /^release\/(\d+)\.(\d+)\.x$/.exec(branch ?? '')
  return match ? `${match[1]}.${match[2]}` : null
}

/**
 * Finds the release of a tag, or of the highest version (in a line, when
 * given), and the release with the next lower version.
 */
export function findRelease(
  tags: string[],
  wanted?: string,
  line?: string,
): Release | null {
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
    : line
      ? releases.findIndex((release) => release.version.startsWith(`${line}.`))
      : 0
  const release = releases[index]
  if (index < 0 || !release) return null
  return { ...release, previous: releases[index + 1]?.tag ?? null }
}

/** Tells if each file matches a glob. An empty list gives false. */
export function onlyUnpublished(
  files: readonly string[],
  globs: readonly string[],
): boolean {
  return (
    files.length > 0 &&
    files.every((file) => globs.some((glob) => matchesGlob(file, glob)))
  )
}

// A commit closer with no merged PR gives only its own commit, so a fix in
// more commits shows only the files of the last one.
async function fixFiles(github: GitHub, closer: Closer): Promise<string[]> {
  if (closer.pull !== null) {
    const files = await github.listPullFiles(closer.pull)
    return files.map((file) => file.filename)
  }
  const lists = await Promise.all(
    closer.commits.map((sha) => github.listCommitFiles(sha)),
  )
  return lists.flat()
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
  // A release run on a release branch releases a backport of that line.
  const line = releaseLine(run?.head_branch)
  const release = findRelease(
    await github.listTags(),
    context.tag || undefined,
    line ?? undefined,
  )
  if (!release) {
    if (context.tag)
      return done(`No release tag is named ${context.tag}.`, true)
    return line
      ? done(`The ${line}.x line has no release tag. No comments.`)
      : done('The repo has no release tag. No comments.')
  }
  if (!release.previous) {
    return done(`${release.tag} is the first release. No comments.`)
  }

  const range = await github.compareCommits(release.previous, release.tag)
  // A backport is a `git cherry-pick -x` of the fix. The commit that `-x`
  // names is the one that closed the issue, often before the previous
  // release. The author date of a cherry-pick is the date of that commit.
  const inRange = new Set([
    ...range.commits,
    ...range.picked.map((pick) => pick.sha),
  ])
  const since = [range.baseDate, ...range.picked.map((pick) => pick.authorDate)]
    .sort()
    .at(0)!
  // A closed issue that changed later comes back from `since` too.
  const closed = (await github.listClosedIssues(since))
    .filter((issue) => issue.stateReason === 'completed')
    .filter((issue) => issue.closedAt >= since)
    .sort((a, b) => a.number - b.number)

  const packageName = config.issue.version
    ? config.issue.version.package
    : undefined
  const unpublished = config.issue.unpublished || []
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
    const onBranch =
      unpublished.length > 0 &&
      onlyUnpublished(await fixFiles(github, closer), unpublished)
    await github.createComment(
      issue.number,
      onBranch
        ? renderFixedOnBranch(
            release.version,
            line ? run!.head_branch! : repository.default_branch,
          )
        : renderFixedIn(release.version, release.tag, packageName),
    )
    results.push(
      `- #${issue.number}: ${onBranch ? 'comment, no package change' : 'comment'}.`,
    )
  }

  return done(
    [
      `### ${release.tag}`,
      '',
      `${release.previous}...${release.tag}: ${range.commits.length} commits` +
        (range.picked.length > 0
          ? `, and -x names ${range.picked.length} source ${range.picked.length === 1 ? 'commit' : 'commits'}.`
          : '.'),
      results.length > 0
        ? `Fixed issues:\n${results.join('\n')}`
        : 'No issue that this release fixed.',
    ].join('\n'),
  )
}
