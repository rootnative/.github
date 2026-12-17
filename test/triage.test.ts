import { describe, expect, it } from 'vitest'
import { MARKER, PASS_COMMENT } from '../bot/comment.ts'
import type { GitHub, Ticket, TicketComment } from '../bot/github.ts'
import type { PullFile } from '../bot/pull.ts'
import type { EventPayload } from '../bot/triage.ts'
import { triage } from '../bot/triage.ts'

const repository = { default_branch: 'main', owner: { login: 'rootnative' } }
const app = { clientId: 'Iv23-bot', appSlug: 'rootnative-bot' }

type State = {
  ticket: Ticket
  files?: PullFile[]
  texts?: Record<string, string>
  comments?: TicketComment[]
  labels?: string[]
  fixingPull?: number
}

function fakeGitHub(state: State) {
  const calls: string[] = []
  let nextId = 100
  const github: GitHub = {
    getTicket: async () => state.ticket,
    getText: async (path, ref) => state.texts?.[`${ref}:${path}`] ?? null,
    listPullFiles: async () => state.files ?? [],
    listComments: async () => state.comments ?? [],
    async createComment(number, body) {
      calls.push(`comment #${number}`)
      state.comments = [
        ...(state.comments ?? []),
        {
          id: nextId++,
          body,
          login: 'rootnative-bot[bot]',
          clientId: app.clientId,
        },
      ]
    },
    async updateComment(id, body) {
      calls.push(`edit comment ${id}`)
      const comment = state.comments?.find((item) => item.id === id)
      if (comment) comment.body = body
    },
    listLabels: async () => state.labels ?? [],
    async createLabel(name) {
      calls.push(`create label ${name}`)
      state.labels = [...(state.labels ?? []), name]
    },
    async addLabels(_number, labels) {
      calls.push(`add ${labels.join(', ')}`)
      state.ticket.labels.push(...labels)
    },
    async removeLabel(_number, label) {
      calls.push(`remove ${label}`)
      state.ticket.labels = state.ticket.labels.filter((item) => item !== label)
    },
    findCloser: async () => ({ pull: state.fixingPull ?? null, commits: [] }),
    listCommitFiles: async () => [],
    listTags: async () => [],
    compareCommits: async () => ({ commits: [], picked: [], baseDate: '' }),
    listClosedIssues: async () => [],
  }
  return { github, calls, state }
}

const issueEvent: EventPayload = { issue: { number: 7 }, repository }

function uiBugBody(answers: {
  snack: string
  version: string
  sdk: string
  reactNative?: string
}) {
  return [
    '### Description\n\nThe sheet hides the input.',
    `### Snack\n\n${answers.snack}`,
    '### Package\n\n@rootnative/components',
    '### Platform\n\niOS',
    `### Package version\n\n${answers.version}`,
    `### React Native version\n\n${answers.reactNative ?? '_No response_'}`,
    `### Expo SDK version\n\n${answers.sdk}`,
  ].join('\n\n')
}

const uiConfig = {
  'main:.github/bot.json': JSON.stringify({
    issue: { version: { package: '@rootnative/components' } },
  }),
}

async function run(github: GitHub, eventName: string, payload: EventPayload) {
  return triage({
    eventName,
    payload,
    github,
    latestVersion: async () => '0.0.6',
    ...app,
  })
}

describe('triage of an issue', () => {
  it('labels and comments on each failed check, then clears them after a fix', async () => {
    const { github, calls, state } = fakeGitHub({
      ticket: {
        title: 'Sheet hides the input',
        body: uiBugBody({ snack: 'later', version: '0.0.4', sdk: '54' }),
        state: 'open',
        labels: ['bug'],
      },
      texts: uiConfig,
    })

    const first = await run(github, 'issues', issueEvent)
    expect(first.failed).toBe(false)
    expect(calls).toEqual([
      'create label needs-repro',
      'create label outdated-version',
      'create label unsupported-sdk',
      'add ios, needs-repro, outdated-version, unsupported-sdk',
      'comment #7',
    ])
    const comment = state.comments![0]!.body
    expect(comment.startsWith(MARKER)).toBe(true)
    expect(comment).toContain('- **Repro:** Add a link')
    expect(comment).toContain('`@rootnative/components` 0.0.4')
    expect(comment).toContain('You use Expo SDK 54.')

    calls.length = 0
    state.ticket.body = uiBugBody({
      snack: 'https://snack.expo.dev/@someone/sheet',
      version: '0.0.6',
      sdk: '58',
    })
    await run(github, 'issues', issueEvent)
    expect(calls).toEqual([
      'remove needs-repro',
      'remove outdated-version',
      'remove unsupported-sdk',
      'edit comment 100',
    ])
    expect(state.comments![0]!.body).toBe(PASS_COMMENT)
    expect(state.ticket.labels).toEqual(['bug', 'ios'])
  })

  it('fails an old React Native version on the ui form', async () => {
    const { github, calls, state } = fakeGitHub({
      ticket: {
        title: 'Sheet hides the input',
        body: uiBugBody({
          snack: 'https://snack.expo.dev/@someone/sheet',
          version: '0.0.6',
          sdk: '58',
          reactNative: '0.81.5',
        }),
        state: 'open',
        labels: ['bug'],
      },
      texts: uiConfig,
    })

    await run(github, 'issues', issueEvent)
    expect(calls).toEqual([
      'create label unsupported-react-native',
      'add ios, unsupported-react-native',
      'comment #7',
    ])
    expect(state.comments![0]!.body).toContain(
      '- **React Native:** You use React Native 0.81.',
    )
  })

  it('posts no comment when all checks pass', async () => {
    const { github, calls } = fakeGitHub({
      ticket: {
        title: 'Sheet hides the input',
        body: uiBugBody({
          snack: 'https://snack.expo.dev/@someone/sheet',
          version: '0.0.6',
          sdk: '58',
        }),
        state: 'open',
        labels: ['ios'],
      },
      texts: uiConfig,
    })
    await run(github, 'issues', issueEvent)
    expect(calls).toEqual([])
  })

  it('edits only its own comment', async () => {
    const { github, calls } = fakeGitHub({
      ticket: {
        title: 'Old SDK',
        body: '### Expo SDK version\n\n54',
        state: 'open',
        labels: ['unsupported-sdk'],
      },
      comments: [
        {
          id: 1,
          body: `${MARKER} copied`,
          login: 'someone',
          clientId: undefined,
        },
      ],
    })
    await run(github, 'issues', issueEvent)
    expect(calls).toEqual(['comment #7'])
  })

  it('reads the checks that the repo turns off', async () => {
    const { github, calls } = fakeGitHub({
      ticket: {
        title: 'Old SDK',
        body: '### Expo SDK version\n\n54',
        state: 'open',
        labels: [],
      },
      texts: { 'main:.github/bot.json': '{"issue": {"sdk": false}}' },
    })
    await run(github, 'issues', issueEvent)
    expect(calls).toEqual([])
  })

  it('skips a closed issue and an event it has no use for', async () => {
    const { github, calls } = fakeGitHub({
      ticket: {
        title: 'x',
        body: '### Snack\n\nlater',
        state: 'closed',
        labels: [],
      },
    })
    expect((await run(github, 'issues', issueEvent)).summary).toBe(
      'Issue #7 is closed. Nothing to do.',
    )
    expect((await run(github, 'push', { repository })).summary).toBe(
      'Nothing to do for a push event.',
    )
    expect(calls).toEqual([])
  })
})

describe('thanks after a fix', () => {
  const closedTicket: Ticket = {
    title: 'Sheet hides the input',
    body: uiBugBody({ snack: 'later', version: '0.0.4', sdk: '54' }),
    state: 'closed',
    labels: ['bug'],
  }

  function closedEvent(
    issue: Partial<NonNullable<EventPayload['issue']>> = {},
  ): EventPayload {
    return {
      action: 'closed',
      issue: {
        number: 7,
        state_reason: 'completed',
        author_association: 'NONE',
        user: { type: 'User' },
        ...issue,
      },
      repository,
    }
  }

  it('thanks an outside reporter one time, and runs no checks', async () => {
    const { github, calls, state } = fakeGitHub({
      ticket: { ...closedTicket, labels: ['bug'] },
      fixingPull: 8,
    })

    const first = await run(github, 'issues', closedEvent())
    expect(first.summary).toBe('Issue #7 is closed by #8. Comment: thanks.')
    expect(calls).toEqual(['comment #7'])
    const comment = state.comments![0]!.body
    expect(comment).toContain('#8 fixes this')
    expect(comment).toContain('(https://rootnative.org/showcase)')
    expect(state.ticket.labels).toEqual(['bug'])

    calls.length = 0
    const second = await run(github, 'issues', closedEvent())
    expect(second.summary).toBe(
      'Issue #7 is closed. It has the thanks comment already. No thanks.',
    )
    expect(calls).toEqual([])
  })

  it('thanks no maintainer, no bot, and no issue that it did not fix', async () => {
    const cases: [EventPayload, number | undefined, string][] = [
      [
        closedEvent({ author_association: 'MEMBER' }),
        8,
        'A maintainer or a bot opened it.',
      ],
      [
        closedEvent({ author_association: 'OWNER' }),
        8,
        'A maintainer or a bot opened it.',
      ],
      [
        closedEvent({ user: { type: 'Bot' } }),
        8,
        'A maintainer or a bot opened it.',
      ],
      [
        closedEvent({ state_reason: 'not_planned' }),
        8,
        'It is not closed as completed.',
      ],
      [closedEvent(), undefined, 'No merged PR closed it.'],
    ]
    for (const [payload, fixingPull, reason] of cases) {
      const { github, calls } = fakeGitHub({
        ticket: { ...closedTicket },
        fixingPull,
      })
      expect((await run(github, 'issues', payload)).summary).toBe(
        `Issue #7 is closed. ${reason} No thanks.`,
      )
      expect(calls).toEqual([])
    }
  })

  it('thanks no one in a repo that turns it off', async () => {
    const { github, calls } = fakeGitHub({
      ticket: { ...closedTicket },
      fixingPull: 8,
      texts: {
        'main:.github/bot.json': JSON.stringify({ issue: { thanks: false } }),
      },
    })
    expect((await run(github, 'issues', closedEvent())).summary).toBe(
      'Issue #7 is closed. The repo turns the thanks off. No thanks.',
    )
    expect(calls).toEqual([])
  })
})

describe('triage of a PR', () => {
  const pullEvent: EventPayload = {
    pull_request: { number: 12, head: { sha: 'abc' } },
    repository,
  }

  it('fails the job, and reads the workflow at the head commit', async () => {
    const { github, calls, state } = fakeGitHub({
      ticket: { title: 'Update CI', body: null, state: 'open', labels: [] },
      files: [
        { filename: 'CLAUDE.md', status: 'added' },
        { filename: '.github/workflows/ci.yml', status: 'modified' },
      ],
      texts: {
        'abc:.github/workflows/ci.yml':
          'permissions: {}\njobs:\n  a:\n    steps:\n      - uses: actions/checkout@v7\n',
      },
    })
    const outcome = await run(github, 'pull_request_target', pullEvent)
    expect(outcome.failed).toBe(true)
    expect(calls).toEqual(['comment #12'])
    const comment = state.comments![0]!.body
    expect(comment).toContain('- **Title:** Write the title')
    expect(comment).toContain('- **Private files:** Remove `CLAUDE.md`')
    expect(comment).toContain(
      '- **Workflows:** `.github/workflows/ci.yml` line 5: pin `actions/checkout@v7`',
    )
    expect(outcome.summary).toContain('- Title fails.')
  })

  it('passes a clean PR and adds the label of its type', async () => {
    const { github, calls } = fakeGitHub({
      ticket: {
        title: 'fix(sheet): keep the input in view',
        body: null,
        state: 'open',
        labels: [],
      },
      files: [
        { filename: 'packages/components/src/Sheet.tsx', status: 'modified' },
      ],
    })
    const outcome = await run(github, 'pull_request_target', pullEvent)
    expect(outcome.failed).toBe(false)
    expect(calls).toEqual(['add bug'])
  })
})
