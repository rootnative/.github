import type { Check } from './check.ts'

// The bot finds its own comment by this marker. Keep it the same, or the bot
// posts a second comment on each open ticket.
export const MARKER = '<!-- rootnative:triage -->'

export const PASS_COMMENT = `${MARKER}
All checks pass now. Thanks for the fix!`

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
