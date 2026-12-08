import { afterEach, describe, expect, it, vi } from 'vitest'
import { createGitHub } from '../bot/github.ts'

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

describe('findFixingPull', () => {
  it('reads a merged PR that closed the issue', async () => {
    const requests = stubGraphQL(closedBy({ number: 8, merged: true }))
    expect(await github.findFixingPull(7)).toBe(8)
    expect(requests).toHaveLength(1)
    expect(requests[0]!.url).toBe('https://api.github.com/graphql')
    expect(requests[0]!.body).toMatchObject({
      variables: { owner: 'rootnative', name: 'ui', number: 7 },
    })
  })

  it('reads the merged PR of the merge commit that closed the issue', async () => {
    stubGraphQL(
      closedBy({
        associatedPullRequests: {
          nodes: [
            { number: 11, merged: false },
            { number: 12, merged: true },
          ],
        },
      }),
    )
    expect(await github.findFixingPull(7)).toBe(12)
  })

  it('gives null for a close by hand or by a commit with no merged PR', async () => {
    stubGraphQL(closedBy(null))
    expect(await github.findFixingPull(7)).toBeNull()
    stubGraphQL(closedBy({ associatedPullRequests: { nodes: [] } }))
    expect(await github.findFixingPull(7)).toBeNull()
    stubGraphQL(closedBy({ number: 9, merged: false }))
    expect(await github.findFixingPull(7)).toBeNull()
  })

  it('stops on a GraphQL error', async () => {
    stubGraphQL({ errors: [{ message: 'Bad query' }] })
    await expect(github.findFixingPull(7)).rejects.toThrow('Bad query')
  })
})
