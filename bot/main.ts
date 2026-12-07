import { appendFile, readFile } from 'node:fs/promises'
import { createGitHub } from './github.ts'
import { latestVersion } from './npm.ts'
import { triage } from './triage.ts'

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Set the ${name} environment variable.`)
  return value
}

const payload = JSON.parse(
  await readFile(required('GITHUB_EVENT_PATH'), 'utf8'),
)

const github = createGitHub({
  token: required('GITHUB_TOKEN'),
  repository: required('GITHUB_REPOSITORY'),
  apiUrl: process.env.GITHUB_API_URL ?? 'https://api.github.com',
  dryRun: process.env.BOT_DRY_RUN === '1',
  log: console.log,
})

const outcome = await triage({
  eventName: required('GITHUB_EVENT_NAME'),
  payload,
  github,
  latestVersion,
  clientId: process.env.BOT_CLIENT_ID,
  appSlug: process.env.BOT_APP_SLUG,
})

console.log(outcome.summary)
const summaryPath = process.env.GITHUB_STEP_SUMMARY
if (summaryPath) await appendFile(summaryPath, `${outcome.summary}\n`)
if (outcome.failed) process.exitCode = 1
