import type { LabelSpec } from './check.ts'
import type { PullFile } from './pull.ts'

export type Ticket = {
  title: string
  body: string | null
  state: string
  labels: string[]
}

export type TicketComment = {
  id: number
  body: string
  login: string | undefined
  clientId: string | undefined
}

export interface GitHub {
  getTicket(number: number): Promise<Ticket>
  getText(path: string, ref: string): Promise<string | null>
  listPullFiles(number: number): Promise<PullFile[]>
  listComments(number: number): Promise<TicketComment[]>
  createComment(number: number, body: string): Promise<void>
  updateComment(id: number, body: string): Promise<void>
  listLabels(): Promise<string[]>
  createLabel(name: string, spec: LabelSpec): Promise<void>
  addLabels(number: number, labels: string[]): Promise<void>
  removeLabel(number: number, label: string): Promise<void>
  // The merged PR that closed the issue, or null.
  findFixingPull(number: number): Promise<number | null>
}

type PullNode = { number?: number; merged?: boolean }

type CloserData = {
  repository: {
    issue: {
      timelineItems: {
        nodes: {
          closer?:
            | (PullNode & { associatedPullRequests?: { nodes: PullNode[] } })
            | null
        }[]
      }
    } | null
  }
}

// A merge can close the issue as the PR or as its merge commit. A commit
// that a person pushed with no PR has no merged PR.
const CLOSER_QUERY = `query ($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      timelineItems(last: 1, itemTypes: [CLOSED_EVENT]) {
        nodes {
          ... on ClosedEvent {
            closer {
              ... on PullRequest { number merged }
              ... on Commit {
                associatedPullRequests(first: 5) { nodes { number merged } }
              }
            }
          }
        }
      }
    }
  }
}`

export type GitHubOptions = {
  token: string
  // `owner/name`
  repository: string
  apiUrl: string
  // Logs each write in place of the call.
  dryRun: boolean
  log: (message: string) => void
}

// The REST API gives at most 3000 files for a PR, at 100 a page.
const MAX_PAGES = 30

export function createGitHub(options: GitHubOptions): GitHub {
  const repo = `/repos/${options.repository}`

  async function request(
    method: string,
    path: string,
    init: { body?: unknown; accept?: string } = {},
  ): Promise<Response> {
    return fetch(`${options.apiUrl}${path}`, {
      method,
      headers: {
        accept: init.accept ?? 'application/vnd.github+json',
        authorization: `Bearer ${options.token}`,
        'user-agent': 'rootnative-triage',
        'x-github-api-version': '2022-11-28',
        ...(init.body === undefined
          ? {}
          : { 'content-type': 'application/json' }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  }

  async function call<T>(
    method: string,
    path: string,
    body?: unknown,
    allowed: number[] = [],
  ): Promise<T | undefined> {
    const response = await request(method, path, { body })
    if (allowed.includes(response.status)) return undefined
    if (!response.ok) {
      throw new Error(
        `${method} ${path} failed with ${response.status}: ${await response.text()}`,
      )
    }
    return response.status === 204 ? undefined : ((await response.json()) as T)
  }

  async function write(
    method: string,
    path: string,
    body?: unknown,
    allowed: number[] = [],
  ): Promise<void> {
    if (options.dryRun) {
      options.log(`[dry run] ${method} ${path} ${JSON.stringify(body ?? '')}`)
      return
    }
    await call(method, path, body, allowed)
  }

  async function paginate<T>(path: string): Promise<T[]> {
    const items: T[] = []
    const join = path.includes('?') ? '&' : '?'
    for (let page = 1; page <= MAX_PAGES; page++) {
      const batch = await call<T[]>(
        'GET',
        `${path}${join}per_page=100&page=${page}`,
      )
      items.push(...(batch ?? []))
      if (!batch || batch.length < 100) break
    }
    return items
  }

  return {
    async getTicket(number) {
      const issue = await call<{
        title: string
        body: string | null
        state: string
        labels: { name: string }[]
      }>('GET', `${repo}/issues/${number}`)
      if (!issue) throw new Error(`Issue ${number} has no data.`)
      return {
        title: issue.title,
        body: issue.body,
        state: issue.state,
        labels: issue.labels.map((label) => label.name),
      }
    },

    async getText(path, ref) {
      const encoded = path.split('/').map(encodeURIComponent).join('/')
      const response = await request(
        'GET',
        `${repo}/contents/${encoded}?ref=${encodeURIComponent(ref)}`,
        { accept: 'application/vnd.github.raw+json' },
      )
      if (response.status === 404) return null
      if (!response.ok) {
        throw new Error(`GET ${path} at ${ref} failed with ${response.status}`)
      }
      return response.text()
    },

    async listPullFiles(number) {
      const files = await paginate<PullFile>(`${repo}/pulls/${number}/files`)
      return files.map(({ filename, status }) => ({ filename, status }))
    },

    async listComments(number) {
      const comments = await paginate<{
        id: number
        body?: string
        user: { login: string } | null
        performed_via_github_app?: { client_id?: string } | null
      }>(`${repo}/issues/${number}/comments`)
      return comments.map((comment) => ({
        id: comment.id,
        body: comment.body ?? '',
        login: comment.user?.login,
        clientId: comment.performed_via_github_app?.client_id,
      }))
    },

    async createComment(number, body) {
      await write('POST', `${repo}/issues/${number}/comments`, { body })
    },

    async updateComment(id, body) {
      await write('PATCH', `${repo}/issues/comments/${id}`, { body })
    },

    async listLabels() {
      const labels = await paginate<{ name: string }>(`${repo}/labels`)
      return labels.map((label) => label.name)
    },

    async createLabel(name, spec) {
      // 422: another run created the label first.
      await write('POST', `${repo}/labels`, { name, ...spec }, [422])
    },

    async addLabels(number, labels) {
      await write('POST', `${repo}/issues/${number}/labels`, { labels })
    },

    async removeLabel(number, label) {
      // 404: a person removed the label first.
      await write(
        'DELETE',
        `${repo}/issues/${number}/labels/${encodeURIComponent(label)}`,
        undefined,
        [404],
      )
    },

    async findFixingPull(number) {
      const [owner, name] = options.repository.split('/')
      const response = await call<{ data?: CloserData; errors?: unknown[] }>(
        'POST',
        '/graphql',
        { query: CLOSER_QUERY, variables: { owner, name, number } },
      )
      if (!response?.data || response.errors?.length) {
        throw new Error(
          `The closer query failed: ${JSON.stringify(response?.errors)}`,
        )
      }
      const closer =
        response.data.repository.issue?.timelineItems.nodes[0]?.closer
      if (!closer) return null
      const pulls = closer.associatedPullRequests?.nodes ?? [closer]
      return pulls.find((pull) => pull.merged)?.number ?? null
    },
  }
}
