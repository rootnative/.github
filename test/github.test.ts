import { afterEach, describe, expect, it, vi } from 'vitest'
import { cherryPickSources, createGitHub } from '../bot/github.ts'

function stubGraphQL(body: unknown) {
  const requests: { url: string; body: unknown }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    requests.push({ url, body: JSON.parse(String(init.body)) })
    return new Response(JSON.stringify(body), { status: 200 })
  })
  return requests
}

function closedBy(closer: unknown) {
  return {
    data: {
      repository: {
        issue: { timelineItems: { nodes: [{ closer }] } },
      },
    },
  }
}

const github = createGitHub({
  token: 'token',
  repository: 'rootnative/ui',
  apiUrl: 'https://api.github.com',
  dryRun: false,
  log: () => {},
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('findCloser', () => {
  it('reads a merged PR that closed the issue, and its merge commit', async () => {
    const requests = stubGraphQL(
      closedBy({ number: 8, merged: true, mergeCommit: { oid: 'm8' } }),
    )
    expect(await github.findCloser(7)).toEqual({ pull: 8, commits: ['m8'] })
    expect(requests).toHaveLength(1)
    expect(requests[0]!.url).toBe('https://api.github.com/graphql')
    expect(requests[0]!.body).toMatchObject({
      variables: { owner: 'rootnative', name: 'ui', number: 7 },
    })
  })

  it('reads the commit that closed the issue, and the merged PR of that commit', async () => {
    stubGraphQL(
      closedBy({
        oid: 'c1',
        associatedPullRequests: {
          nodes: [
            { number: 11, merged: false, mergeCommit: null },
            { number: 12, merged: true, mergeCommit: { oid: 'm12' } },
          ],
        },
      }),
    )
    expect(await github.findCloser(7)).toEqual({
      pull: 12,
      commits: ['c1', 'm12'],
    })
  })

  it('reads the commits of the merged PR too', async () => {
    stubGraphQL(
      closedBy({
        number: 8,
        merged: true,
        mergeCommit: { oid: 'm8' },
        commits: {
          nodes: [{ commit: { oid: 'p1' } }, { commit: { oid: 'p2' } }],
        },
      }),
    )
    expect(await github.findCloser(7)).toEqual({
      pull: 8,
      commits: ['m8', 'p1', 'p2'],
    })
  })

  it('gives no PR for a close by hand or by a commit with no merged PR', async () => {
    stubGraphQL(closedBy(null))
    expect(await github.findCloser(7)).toEqual({ pull: null, commits: [] })
    stubGraphQL(closedBy({ oid: 'c2', associatedPullRequests: { nodes: [] } }))
    expect(await github.findCloser(7)).toEqual({ pull: null, commits: ['c2'] })
    stubGraphQL(closedBy({ number: 9, merged: false, mergeCommit: null }))
    expect(await github.findCloser(7)).toEqual({ pull: null, commits: [] })
  })

  it('stops on a GraphQL error', async () => {
    stubGraphQL({ errors: [{ message: 'Bad query' }] })
    await expect(github.findCloser(7)).rejects.toThrow('Bad query')
  })
})

function stubRest(pages: unknown[]) {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    urls.push(url)
    const body = pages[urls.length - 1] ?? []
    return new Response(JSON.stringify(body), { status: 200 })
  })
  return urls
}

const FIX = 'a'.repeat(40)
const OTHER_FIX = 'b'.repeat(40)

describe('cherryPickSources', () => {
  it('reads each line that `git cherry-pick -x` writes', () => {
    expect(
      cherryPickSources(
        `fix: keep the label\n\n(cherry picked from commit ${FIX})\n(cherry picked from commit ${OTHER_FIX})`,
      ),
    ).toEqual([FIX, OTHER_FIX])
    expect(cherryPickSources('fix: keep the label')).toEqual([])
    expect(cherryPickSources(`see (cherry picked from commit ${FIX})`)).toEqual(
      [],
    )
  })
})

describe('compareCommits', () => {
  it('encodes a tag with + and @, reads each page, and gives the base date', async () => {
    const page = (count: number, start: number) => ({
      commits: Array.from({ length: count }, (_, i) => ({
        sha: `s${start + i}`,
        commit: {
          message: 'fix: keep the label',
          author: { date: '2026-12-02T10:00:00Z' },
        },
      })),
      base_commit: { commit: { committer: { date: '2026-12-01T10:00:00Z' } } },
    })
    const urls = stubRest([page(100, 0), page(2, 100)])
    const range = await github.compareCommits(
      'core+cli@0.0.6',
      'core+cli@0.0.7',
    )
    expect(urls[0]).toBe(
      'https://api.github.com/repos/rootnative/ui/compare/core%2Bcli%400.0.6...core%2Bcli%400.0.7?per_page=100&page=1',
    )
    expect(urls).toHaveLength(2)
    expect(range.commits).toHaveLength(102)
    expect(range.picked).toEqual([])
    expect(range.baseDate).toBe('2026-12-01T10:00:00Z')
  })

  it('gives the source and the author date of each cherry-pick with -x', async () => {
    stubRest([
      {
        commits: [
          {
            sha: 'b1',
            commit: {
              message: `fix: keep the label\n\n(cherry picked from commit ${FIX})`,
              author: { date: '2026-11-02T09:00:00Z' },
            },
          },
          {
            sha: 'b2',
            commit: {
              message: 'release: web@0.1.4',
              author: { date: '2026-12-03T10:00:00Z' },
            },
          },
        ],
        base_commit: {
          commit: { committer: { date: '2026-12-01T10:00:00Z' } },
        },
      },
    ])
    const range = await github.compareCommits('web@0.1.3', 'web@0.1.4')
    expect(range.commits).toEqual(['b1', 'b2'])
    expect(range.picked).toEqual([
      { sha: FIX, authorDate: '2026-11-02T09:00:00Z' },
    ])
  })
})

describe('listCommitFiles', () => {
  it('reads the files of each page', async () => {
    const page = (count: number, start: number) => ({
      files: Array.from({ length: count }, (_, i) => ({
        filename: `example/f${start + i}.ts`,
      })),
    })
    const urls = stubRest([page(100, 0), page(1, 100)])
    const files = await github.listCommitFiles('10b05a3')
    expect(urls[0]).toBe(
      'https://api.github.com/repos/rootnative/ui/commits/10b05a3?per_page=100&page=1',
    )
    expect(urls).toHaveLength(2)
    expect(files).toHaveLength(101)
    expect(files[100]).toBe('example/f100.ts')
  })
})

describe('listClosedIssues', () => {
  it('leaves out the PRs', async () => {
    const urls = stubRest([
      [
        {
          number: 7,
          state_reason: 'completed',
          closed_at: '2026-12-02T00:00:00Z',
        },
        { number: 8, closed_at: '2026-12-02T00:00:00Z', pull_request: {} },
      ],
    ])
    expect(await github.listClosedIssues('2026-12-01T10:00:00Z')).toEqual([
      { number: 7, stateReason: 'completed', closedAt: '2026-12-02T00:00:00Z' },
    ])
    expect(urls[0]).toContain(
      '/issues?state=closed&since=2026-12-01T10%3A00%3A00Z&',
    )
  })
})
