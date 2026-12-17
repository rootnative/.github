import type { Check } from './check.ts'

// The bot finds its own comment by this marker. Keep it the same, or the bot
// posts a second comment on each open ticket.
export const MARKER = '<!-- rootnative:triage -->'

export const PASS_COMMENT = `${MARKER}
All checks pass now. Thanks for the fix!`

// The bot posts the thanks comment one time for each issue. It finds an
// earlier one by this marker.
export const THANKS_MARKER = '<!-- rootnative:thanks -->'

export const SHOWCASE_URL = 'https://rootnative.org/showcase'

export function renderThanks(pull: number): string {
  return [
    THANKS_MARKER,
    `Thanks for the report! #${pull} fixes this, and the fix ships in the next release.`,
    '',
    `If Root Native helps you, a star on this repository helps other people find it. Does your app use Root Native? You can add it to the [showcase](${SHOWCASE_URL}).`,
  ].join('\n')
}

// The bot posts one fixed-in comment for each issue and version. It finds an
// earlier one by this marker.
export function fixedInMarker(version: string): string {
  return `<!-- rootnative:fixed-in ${version} -->`
}

export function renderFixedIn(
  version: string,
  tag: string,
  packageName?: string,
): string {
  // The version stays in the code span. After a bare version, the full stop
  // looks like a part of the number.
  const release = packageName
    ? `\`${packageName}@${version}\``
    : `the release \`${tag}\``
  return [
    fixedInMarker(version),
    `The fix for this issue ships in ${release}. Update to that version, and comment here if you still see the bug.`,
  ].join('\n')
}

// For a fix that changes only files that no package publishes, such as the
// example app. A package update doesn't bring that fix.
export function renderFixedOnBranch(version: string, branch: string): string {
  return [
    fixedInMarker(version),
    `The fix for this issue is on the \`${branch}\` branch. It doesn't change a published package, so you don't need to update a package. Comment here if you still see the bug.`,
  ].join('\n')
}

export type TicketKind = 'issue' | 'pr'

export function renderComment(kind: TicketKind, checks: Check[]): string {
  const problems = checks.flatMap((check) =>
    check.problems.map((problem) => `- **${check.title}:** ${problem}`),
  )
  const intro =
    kind === 'issue'
      ? 'Thanks for the issue! I found some things to fix:'
      : 'Thanks for the PR! I found some things to fix:'
  const outro =
    kind === 'issue'
      ? 'Edit the issue, and I check it again.'
      : 'Push a fix or edit the PR, and I check it again.'
  return [MARKER, intro, '', ...problems, '', outro].join('\n')
}
