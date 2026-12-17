import { describe, expect, it } from 'vitest'
import { fixedInMarker } from '../bot/comment.ts'
import type { ReleasePayload } from '../bot/fixed-in.ts'
import {
  findRelease,
  fixedIn,
  onlyUnpublished,
  releaseLine,
  tagVersion,
} from '../bot/fixed-in.ts'
import type {
  ClosedIssue,
  Closer,
  GitHub,
  Pick,
  TicketComment,
} from '../bot/github.ts'

const app = { clientId: 'Iv23-bot', appSlug: 'rootnative-bot' }
const repository = { default_branch: 'main' }
const released: ReleasePayload = {
  workflow_run: { conclusion: 'success' },
  repository,
}

const BASE_DATE = '2026-12-01T10:00:00Z'

type State = {
  tags: string[]
  config?: string
  commits: string[]
  picked?: Pick[]
  issues: ClosedIssue[]
  closers: Record<number, Closer>
  comments?: Record<number, TicketComment[]>
  pullFiles?: Record<number, string[]>
  commitFiles?: Record<string, string[]>
}

function fakeGitHub(state: State) {
  const calls: string[] = []
  const reads: string[] = []
  const sinces: string[] = []
  const bodies: Record<number, string> = {}
  const unused = async () => {
    throw new Error('The fixed-in flow must not call this.')
  }
  const github: GitHub = {
    getTicket: unused,
    getText: async (path, ref) =>
      ref === 'main' && path === '.github/bot.json'
        ? (state.config ?? null)
        : null,
    async listPullFiles(number) {
      reads.push(`files #${number}`)
      return (state.pullFiles?.[number] ?? []).map((filename) => ({
        filename,
        status: 'modified',
      }))
    },
    listComments: async (number) => state.comments?.[number] ?? [],
    async createComment(number, body) {
      calls.push(`comment #${number}`)
      bodies[number] = body
      state.comments = {
        ...state.comments,
        [number]: [
          ...(state.comments?.[number] ?? []),
          { id: 1, body, login: 'rootnative-bot[bot]', clientId: app.clientId },
        ],
      }
    },
    updateComment: unused,
    listLabels: unused,
    createLabel: unused,
    addLabels: unused,
    removeLabel: unused,
    findCloser: async (number) =>
      state.closers[number] ?? { pull: null, commits: [] },
    async listCommitFiles(sha) {
      reads.push(`files ${sha}`)
      return state.commitFiles?.[sha] ?? []
    },
    listTags: async () => state.tags,
    async compareCommits(base, head) {
      calls.push(`compare ${base}...${head}`)
      return {
        commits: state.commits,
        picked: state.picked ?? [],
        baseDate: BASE_DATE,
      }
    },
    async listClosedIssues(since) {
      sinces.push(since)
      return state.issues
    },
  }
  return { github, calls, reads, sinces, bodies }
}

const closedAt = '2026-12-05T00:00:00Z'

function release(): State {
  return {
    tags: ['loupe@0.0.8', 'loupe@0.0.9', 'loupe@0.0.10', 'v0.0.9'],
    commits: ['a1', 'm8', 'a2'],
    issues: [
      { number: 7, stateReason: 'completed', closedAt },
      { number: 9, stateReason: 'not_planned', closedAt },
      { number: 10, stateReason: 'completed', closedAt },
      {
        number: 11,
        stateReason: 'completed',
        closedAt: '2026-11-20T00:00:00Z',
      },
      { number: 12, stateReason: 'completed', closedAt },
    ],
    closers: {
      // Fixed in this release: a merged PR, and a commit with no PR.
      7: { pull: 8, commits: ['m8'] },
      12: { pull: null, commits: ['a2'] },
      // Fixed by a commit that is not in the release.
      10: { pull: 3, commits: ['old'] },
      9: { pull: 4, commits: ['a1'] },
      11: { pull: 5, commits: ['a1'] },
    },
  }
}

// A backport release of the 0.1.x line, after main released 0.2.1.
function backport(): State {
  return {
    tags: ['loupe@0.1.3', 'loupe@0.1.4', 'loupe@0.2.0', 'loupe@0.2.1'],
    commits: ['b1', 'b2'],
    picked: [{ sha: 'f20', authorDate: '2026-11-02T09:00:00Z' }],
    issues: [
      // Closed on main before the previous release of the line.
      {
        number: 20,
        stateReason: 'completed',
        closedAt: '2026-11-03T00:00:00Z',
      },
      // Fixed on main, and not backported.
      {
        number: 21,
        stateReason: 'completed',
        closedAt: '2026-11-04T00:00:00Z',
      },
    ],
    closers: {
      20: { pull: 30, commits: ['m30', 'f20'] },
      21: { pull: 31, commits: ['m31'] },
    },
  }
}

function runOn(branch: string): ReleasePayload {
  return {
    workflow_run: { conclusion: 'success', head_branch: branch },
    repository,
  }
}

describe('releaseLine', () => {
  it('reads the line of a release branch only', () => {
    expect(releaseLine('release/0.1.x')).toBe('0.1')
    expect(releaseLine('release/12.30.x')).toBe('12.30')
    expect(releaseLine('main')).toBeNull()
    expect(releaseLine('release/0.1')).toBeNull()
    expect(releaseLine(null)).toBeNull()
    expect(releaseLine(undefined)).toBeNull()
  })
})

describe('tagVersion', () => {
  it('reads the version after the last @', () => {
    expect(tagVersion('core+components+icons+cli+rootnative@0.0.7')).toBe(
      '0.0.7',
    )
    expect(tagVersion('loupe@0.0.0-alpha.10')).toBe('0.0.0-alpha.10')
    expect(tagVersion('v0.0.7')).toBeNull()
    expect(tagVersion('@rootnative/web')).toBeNull()
    expect(tagVersion('web@next')).toBeNull()
  })
})

describe('findRelease', () => {
  const tags = ['loupe@0.0.0-alpha.9', 'loupe@0.0.0-alpha.10', 'v1.0.0']

  it('takes the highest version, and the next lower one as the previous', () => {
    expect(findRelease(tags)).toEqual({
      tag: 'loupe@0.0.0-alpha.10',
      version: '0.0.0-alpha.10',
      previous: 'loupe@0.0.0-alpha.9',
    })
  })

  it('takes the tag that the run names', () => {
    expect(findRelease(tags, 'loupe@0.0.0-alpha.9')).toEqual({
      tag: 'loupe@0.0.0-alpha.9',
      version: '0.0.0-alpha.9',
      previous: null,
    })
    expect(findRelease(tags, 'loupe@0.0.0-alpha.11')).toBeNull()
    expect(findRelease(tags, 'v1.0.0')).toBeNull()
  })

  it('takes the highest version of a line', () => {
    const lines = ['web@0.1.3', 'web@0.1.4', 'web@0.10.0', 'web@0.2.1']
    expect(findRelease(lines, undefined, '0.1')).toEqual({
      tag: 'web@0.1.4',
      version: '0.1.4',
      previous: 'web@0.1.3',
    })
    expect(findRelease(lines, undefined, '0.3')).toBeNull()
  })
})

describe('onlyUnpublished', () => {
  const globs = ['example/**', 'docs/**']

  it('is true when each file matches a glob', () => {
    expect(
      onlyUnpublished(['example/app.json', 'docs/src/rtl.mdx'], globs),
    ).toBe(true)
  })

  it('is false for a published file, or for no files', () => {
    expect(
      onlyUnpublished(['example/app.json', 'packages/core/index.ts'], globs),
    ).toBe(false)
    expect(onlyUnpublished(['packages/example/index.ts'], globs)).toBe(false)
    expect(onlyUnpublished([], globs)).toBe(false)
  })
})

describe('fixedIn', () => {
  it('comments one time on each issue that the release fixed', async () => {
    const state = release()
    const { github, calls, bodies } = fakeGitHub(state)

    const first = await fixedIn({ payload: released, github, ...app })
    expect(calls).toEqual([
      'compare loupe@0.0.9...loupe@0.0.10',
      'comment #7',
      'comment #12',
    ])
    expect(bodies[7]).toBe(
      `${fixedInMarker('0.0.10')}\nThe fix for this issue ships in the release \`loupe@0.0.10\`. Update to that version, and comment here if you still see the bug.`,
    )
    expect(first).toEqual({
      summary:
        '### loupe@0.0.10\n\nloupe@0.0.9...loupe@0.0.10: 3 commits.\nFixed issues:\n- #7: comment.\n- #12: comment.',
      failed: false,
    })

    const second = await fixedIn({ payload: released, github, ...app })
    expect(calls).toHaveLength(4)
    expect(second.summary).toContain('- #7: has the comment already.')
  })

  it('names the package of the repo config', async () => {
    const state = release()
    state.config = JSON.stringify({
      issue: { version: { package: '@rootnative/loupe' } },
    })
    const { github, bodies } = fakeGitHub(state)
    await fixedIn({ payload: released, github, ...app })
    expect(bodies[7]).toContain('ships in `@rootnative/loupe@0.0.10`.')
  })

  it('names the branch, not a package, for a fix that changes only unpublished files', async () => {
    const state = release()
    state.config = JSON.stringify({
      issue: { version: { package: '@rootnative/loupe' } },
    })
    state.pullFiles = { 8: ['packages/core/src/index.ts', 'example/app.json'] }
    state.commitFiles = {
      a2: ['example/app.json', 'example/app/_layout.tsx'],
    }
    const { github, reads, bodies } = fakeGitHub(state)

    const outcome = await fixedIn({ payload: released, github, ...app })
    expect(reads).toEqual(['files #8', 'files a2'])
    expect(bodies[7]).toContain('ships in `@rootnative/loupe@0.0.10`.')
    expect(bodies[12]).toBe(
      `${fixedInMarker('0.0.10')}\nThe fix for this issue is on the \`main\` branch. It doesn't change a published package, so you don't need to update a package. Comment here if you still see the bug.`,
    )
    expect(outcome.summary).toContain(
      '- #7: comment.\n- #12: comment, no package change.',
    )
  })

  it('names the package with the unpublished list off', async () => {
    const state = release()
    state.config = JSON.stringify({ issue: { unpublished: false } })
    state.commitFiles = { a2: ['example/app.json'] }
    const { github, reads, bodies } = fakeGitHub(state)
    await fixedIn({ payload: released, github, ...app })
    expect(reads).toEqual([])
    expect(bodies[12]).toContain('ships in the release `loupe@0.0.10`.')
  })

  it('comments on an issue that a backport with -x fixed', async () => {
    const { github, calls, sinces, bodies } = fakeGitHub(backport())
    const outcome = await fixedIn({
      payload: runOn('release/0.1.x'),
      github,
      ...app,
    })
    expect(calls).toEqual(['compare loupe@0.1.3...loupe@0.1.4', 'comment #20'])
    // The author date of the cherry-pick, not the date of the previous tag.
    expect(sinces).toEqual(['2026-11-02T09:00:00Z'])
    expect(bodies[20]).toContain('ships in the release `loupe@0.1.4`.')
    expect(outcome.summary).toContain(
      'loupe@0.1.3...loupe@0.1.4: 2 commits, and -x names 1 source commit.',
    )
  })

  it('takes the highest version for a release run on main', async () => {
    const state = backport()
    state.picked = []
    const { github, calls, sinces } = fakeGitHub(state)
    await fixedIn({ payload: runOn('main'), github, ...app })
    expect(calls[0]).toBe('compare loupe@0.2.0...loupe@0.2.1')
    expect(sinces).toEqual([BASE_DATE])
  })

  it('names the release branch for a backport that changes only unpublished files', async () => {
    const state = backport()
    state.pullFiles = { 30: ['example/app.json'] }
    const { github, bodies } = fakeGitHub(state)
    await fixedIn({ payload: runOn('release/0.1.x'), github, ...app })
    expect(bodies[20]).toContain(
      'The fix for this issue is on the `release/0.1.x` branch.',
    )
  })

  it('comments on nothing for a line with no release tag', async () => {
    const { github, calls } = fakeGitHub(backport())
    expect(
      await fixedIn({ payload: runOn('release/0.3.x'), github, ...app }),
    ).toEqual({
      summary: 'The 0.3.x line has no release tag. No comments.',
      failed: false,
    })
    expect(calls).toEqual([])
  })

  it('takes the tag of a run by hand', async () => {
    const { github, calls } = fakeGitHub(release())
    const payload = { repository }
    await fixedIn({ payload, github, tag: 'loupe@0.0.9', ...app })
    expect(calls[0]).toBe('compare loupe@0.0.8...loupe@0.0.9')
  })

  it('fails the run for a tag that does not exist', async () => {
    const { github } = fakeGitHub(release())
    const outcome = await fixedIn({
      payload: { repository },
      github,
      tag: 'loupe@0.0.11',
      ...app,
    })
    expect(outcome).toEqual({
      summary: 'No release tag is named loupe@0.0.11.',
      failed: true,
    })
  })

  it('comments on nothing after a failed run, a first release, or with the repo switch off', async () => {
    const failed = { workflow_run: { conclusion: 'failure' }, repository }
    const off = release()
    off.config = JSON.stringify({ issue: { fixedIn: false } })
    const first = release()
    first.tags = ['loupe@0.0.1']
    const cases: [ReleasePayload, State, string][] = [
      [failed, release(), 'The release run ended with failure. No comments.'],
      [released, off, 'The repo turns the fixed-in comment off.'],
      [released, first, 'loupe@0.0.1 is the first release. No comments.'],
    ]
    for (const [payload, state, summary] of cases) {
      const { github, calls } = fakeGitHub(state)
      expect(await fixedIn({ payload, github, ...app })).toEqual({
        summary,
        failed: false,
      })
      expect(calls).toEqual([])
    }
  })
})
