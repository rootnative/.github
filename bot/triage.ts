import type { Check } from './check.ts'
import { CHECK_LABELS } from './check.ts'
import type { TicketKind } from './comment.ts'
import {
  MARKER,
  PASS_COMMENT,
  THANKS_MARKER,
  renderComment,
  renderThanks,
} from './comment.ts'
import type { Config } from './config.ts'
import { CONFIG_PATH, loadConfig } from './config.ts'
import { parseForm } from './form.ts'
import type { GitHub, Ticket, TicketComment } from './github.ts'
import type { LatestVersion } from './issue.ts'
import { checkIssue, formLabels } from './issue.ts'
import type { PullFile } from './pull.ts'
import { checkPrivateFiles, checkTitle, pullLabels } from './pull.ts'
import { WORKFLOW_PATH, lintWorkflow } from './workflow.ts'

export type EventPayload = {
  action?: string
  issue?: {
    number: number
    state_reason?: string | null
    author_association?: string
    user?: { type?: string } | null
  }
  pull_request?: { number: number; head: { sha: string } }
  repository?: { default_branch: string; owner: { login: string } }
}

export type TriageContext = {
  eventName: string
  payload: EventPayload
  github: GitHub
  latestVersion: LatestVersion
  // The bot edits only a comment that has the marker and that its App wrote.
  clientId?: string
  appSlug?: string
}

export type Outcome = {
  summary: string
  // True when a PR check fails. The job then fails, so the PR shows a red check.
  failed: boolean
}

type Target = { kind: TicketKind; number: number; headSha: string }

type Result = { checks: Check[]; labels: string[] }

export async function triage(context: TriageContext): Promise<Outcome> {
  const { github, payload } = context
  const target = findTarget(context.eventName, payload)
  const repository = payload.repository
  if (!target || !repository) {
    return {
      summary: `Nothing to do for a ${context.eventName} event.`,
      failed: false,
    }
  }
  const name = `${target.kind === 'issue' ? 'Issue' : 'PR'} #${target.number}`
  const config = loadConfig(
    await github.getText(CONFIG_PATH, repository.default_branch),
  )
  if (target.kind === 'issue' && payload.action === 'closed') {
    return { summary: await thank(context, name, config), failed: false }
  }
  const ticket = await github.getTicket(target.number)
  if (ticket.state !== 'open') {
    return { summary: `${name} is closed. Nothing to do.`, failed: false }
  }

  const owner = repository.owner.login
  const result =
    target.kind === 'issue'
      ? await issueResult(ticket, config, owner, context.latestVersion)
      : await pullResult(github, target, ticket, config, owner)
  const labels = await applyLabels(github, target.number, ticket.labels, result)
  const comment = await applyComment(context, target, result.checks)

  const failing = result.checks.some((check) => check.problems.length > 0)
  return {
    summary: summarize(name, result.checks, labels, comment),
    failed: target.kind === 'pr' && failing,
  }
}

function findTarget(eventName: string, payload: EventPayload): Target | null {
  if (eventName === 'issues' && payload.issue) {
    return { kind: 'issue', number: payload.issue.number, headSha: '' }
  }
  const pull = payload.pull_request
  const pullEvent =
    eventName === 'pull_request_target' || eventName === 'pull_request'
  if (pullEvent && pull) {
    return { kind: 'pr', number: pull.number, headSha: pull.head.sha }
  }
  return null
}

async function issueResult(
  ticket: Ticket,
  config: Config,
  owner: string,
  latestVersion: LatestVersion,
): Promise<Result> {
  const form = parseForm(ticket.body)
  const scope = `@${owner.toLowerCase()}`
  return {
    checks: await checkIssue(form, config.issue, { scope, latestVersion }),
    labels: formLabels(form, config.issue.labels),
  }
}

async function pullResult(
  github: GitHub,
  target: Target,
  ticket: Ticket,
  config: Config,
  owner: string,
): Promise<Result> {
  const files = await github.listPullFiles(target.number)
  const checks: Check[] = []
  if (config.pr.title) checks.push(checkTitle(ticket.title, config.pr.title))
  if (config.pr.privateFiles) {
    checks.push(checkPrivateFiles(files, config.pr.privateFiles))
  }
  if (config.pr.workflows) {
    const workflows = await checkWorkflows(github, files, target.headSha, owner)
    if (workflows) checks.push(workflows)
  }
  return { checks, labels: pullLabels(ticket.title, files, config.pr) }
}

async function checkWorkflows(
  github: GitHub,
  files: PullFile[],
  ref: string,
  owner: string,
): Promise<Check | null> {
  const workflows = files.filter(
    (file) => file.status !== 'removed' && WORKFLOW_PATH.test(file.filename),
  )
  if (workflows.length === 0) return null
  const problems: string[] = []
  for (const file of workflows) {
    // The PR code comes in as text through the API. It never runs here.
    const text = await github.getText(file.filename, ref)
    if (text !== null)
      problems.push(...lintWorkflow(file.filename, text, owner))
  }
  return { title: 'Workflows', problems }
}

type LabelChanges = { added: string[]; removed: string[] }

async function applyLabels(
  github: GitHub,
  number: number,
  current: string[],
  result: Result,
): Promise<LabelChanges> {
  // GitHub compares label names with no regard to case.
  const has = new Set(current.map((label) => label.toLowerCase()))
  const tracked = result.checks.filter((check) => check.label)
  const failing = tracked.filter((check) => check.problems.length > 0)
  const passing = tracked.filter((check) => check.problems.length === 0)

  const added = [
    ...new Set([...result.labels, ...failing.map((check) => check.label!)]),
  ].filter((label) => !has.has(label.toLowerCase()))
  const removed = passing
    .map((check) => check.label!)
    .filter((label) => has.has(label.toLowerCase()))

  if (added.length > 0) {
    await createMissingLabels(github, added)
    await github.addLabels(number, added)
  }
  for (const label of removed) await github.removeLabel(number, label)
  return { added, removed }
}

async function createMissingLabels(github: GitHub, labels: string[]) {
  const known = labels.filter((label) => Object.hasOwn(CHECK_LABELS, label))
  if (known.length === 0) return
  const existing = new Set(
    (await github.listLabels()).map((label) => label.toLowerCase()),
  )
  for (const label of known) {
    if (!existing.has(label))
      await github.createLabel(label, CHECK_LABELS[label]!)
  }
}

type CommentChange = 'created' | 'updated' | 'none'

async function applyComment(
  context: TriageContext,
  target: Target,
  checks: Check[],
): Promise<CommentChange> {
  const { github } = context
  const failing = checks.some((check) => check.problems.length > 0)
  const comments = await github.listComments(target.number)
  const own = comments.find(
    (comment) => comment.body.includes(MARKER) && isOwn(comment, context),
  )
  const body = failing ? renderComment(target.kind, checks) : PASS_COMMENT
  if (own) {
    if (normalize(own.body) === normalize(body)) return 'none'
    await github.updateComment(own.id, body)
    return 'updated'
  }
  if (!failing) return 'none'
  await github.createComment(target.number, body)
  return 'created'
}

const MAINTAINERS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])

async function thank(
  context: TriageContext,
  name: string,
  config: Config,
): Promise<string> {
  const { github } = context
  const issue = context.payload.issue!
  const skip = (reason: string) => `${name} is closed. ${reason} No thanks.`
  if (!config.issue.thanks) return skip('The repo turns the thanks off.')
  if (issue.state_reason !== 'completed') {
    return skip('It is not closed as completed.')
  }
  const maintainer = MAINTAINERS.has(issue.author_association ?? '')
  if (maintainer || issue.user?.type === 'Bot') {
    return skip('A maintainer or a bot opened it.')
  }
  const { pull } = await github.findCloser(issue.number)
  if (pull === null) return skip('No merged PR closed it.')
  const comments = await github.listComments(issue.number)
  const thanked = comments.some(
    (comment) =>
      comment.body.includes(THANKS_MARKER) && isOwn(comment, context),
  )
  if (thanked) return skip('It has the thanks comment already.')
  await github.createComment(issue.number, renderThanks(pull))
  return `${name} is closed by #${pull}. Comment: thanks.`
}

export type AppIdentity = { clientId?: string; appSlug?: string }

export function isOwn(comment: TicketComment, app: AppIdentity): boolean {
  if (app.clientId && comment.clientId === app.clientId) return true
  return !!app.appSlug && comment.login === `${app.appSlug}[bot]`
}

function normalize(body: string): string {
  return body.replace(/\r\n/g, '\n').trim()
}

function summarize(
  name: string,
  checks: Check[],
  labels: LabelChanges,
  comment: CommentChange,
): string {
  const lines = [`### ${name}`, '']
  if (checks.length === 0) lines.push('No check applies.')
  for (const check of checks) {
    const result = check.problems.length === 0 ? 'passes' : 'fails'
    lines.push(`- ${check.title} ${result}.`)
    for (const problem of check.problems) lines.push(`  - ${problem}`)
  }
  lines.push(
    '',
    `Labels added: ${labels.added.join(', ') || 'none'}.`,
    `Labels removed: ${labels.removed.join(', ') || 'none'}.`,
    `Comment: ${comment}.`,
  )
  return lines.join('\n')
}
