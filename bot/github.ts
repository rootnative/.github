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

export type ClosedIssue = {
  number: number
  stateReason: string | null
  closedAt: string
}

export type Closer = {
  // The merged PR that closed the issue, or null.
  pull: number | null
  // The commits that can bring the fix to the default branch: the closing
  // commit, and the merge commit and the commits of each merged PR. A
  // backport names one of them in the line of `git cherry-pick -x`.
  commits: string[]
}

export type Pick = {
  // The commit that a `git cherry-pick -x` line names.
  sha: string
  // The author date of the cherry-pick, which is that of the named commit.
  authorDate: string
}

export type Comparison = {
  commits: string[]
  // The source commits of each cherry-pick in the range that used `-x`.
  picked: Pick[]
  // The commit date of the base, as an ISO date.
  baseDate: string
}

/** Gives each commit that a `git cherry-pick -x` line of a message names. */
export function cherryPickSources(message: string): string[] {
  return [
    ...message.matchAll(/^\(cherry picked from commit ([0-9a-f]{40})\)$/gm),
  ].map((match) => match[1]!)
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
  findCloser(number: number): Promise<Closer>
  // The paths of the files that the commit changes.
  listCommitFiles(sha: string): Promise<string[]>
  listTags(): Promise<string[]>
  compareCommits(base: string, head: string): Promise<Comparison>
  // The issues, not the PRs, that are closed and changed since the date.
  listClosedIssues(since: string): Promise<ClosedIssue[]>
}

type PullNode = {
  number?: number
  merged?: boolean
  mergeCommit?: { oid: string } | null
  commits?: { nodes: { commit: { oid: string } }[] }
}

type CloserNode = PullNode & {
  oid?: string
  associatedPullRequests?: { nodes: PullNode[] }
}

type CloserData = {
  repository: {
    issue: {
      timelineItems: { nodes: { closer?: CloserNode | null }[] }
    } | null
  }
}

// A merge can close the issue as the PR or as its merge commit. A commit
// that a person pushed with no PR has no merged PR. A merge commit keeps the
// commits of the PR on the default branch, so a backport can pick those.
const CLOSER_QUERY = `fragment Pull on PullRequest {
  number
  merged
  mergeCommit { oid }
  commits(first: 100) { nodes { commit { oid } } }
}

query ($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      timelineItems(last: 1, itemTypes: [CLOSED_EVENT]) {
        nodes {
          ... on ClosedEvent {
            closer {
              ... on PullRequest { ...Pull }
              ... on Commit {
                oid
                associatedPullRequests(first: 5) { nodes { ...Pull } }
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

    async findCloser(number) {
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
      if (!closer) return { pull: null, commits: [] }
      const merged = (closer.associatedPullRequests?.nodes ?? [closer]).filter(
        (pull) => pull.merged,
      )
      const commits = [
        closer.oid,
        ...merged.flatMap((pull) => [
          pull.mergeCommit?.oid,
          ...(pull.commits?.nodes ?? []).map((node) => node.commit.oid),
        ]),
      ].filter((oid): oid is string => !!oid)
      return { pull: merged[0]?.number ?? null, commits }
    },

    async listCommitFiles(sha) {
      const files: string[] = []
      for (let page = 1; page <= MAX_PAGES; page++) {
        const data = await call<{ files?: { filename: string }[] }>(
          'GET',
          `${repo}/commits/${encodeURIComponent(sha)}?per_page=100&page=${page}`,
        )
        const batch = data?.files ?? []
        files.push(...batch.map((file) => file.filename))
        if (batch.length < 100) break
      }
      return files
    },

    async listTags() {
      const tags = await paginate<{ name: string }>(`${repo}/tags`)
      return tags.map((tag) => tag.name)
    },

    async compareCommits(base, head) {
      const range = `${encodeURIComponent(base)}...${encodeURIComponent(head)}`
      const commits: string[] = []
      const picked: Pick[] = []
      let baseDate = ''
      for (let page = 1; page <= MAX_PAGES; page++) {
        const data = await call<{
          commits: {
            sha: string
            commit: { message: string; author: { date: string } | null }
          }[]
          base_commit: { commit: { committer: { date: string } | null } }
        }>('GET', `${repo}/compare/${range}?per_page=100&page=${page}`)
        if (!data) break
        baseDate ||= data.base_commit.commit.committer?.date ?? ''
        for (const { sha, commit } of data.commits) {
          commits.push(sha)
          const authorDate = commit.author?.date ?? baseDate
          for (const source of cherryPickSources(commit.message)) {
            picked.push({ sha: source, authorDate })
          }
        }
        if (data.commits.length < 100) break
      }
      return { commits, picked, baseDate }
    },

    async listClosedIssues(since) {
      const items = await paginate<{
        number: number
        state_reason?: string | null
        closed_at: string | null
        pull_request?: unknown
      }>(`${repo}/issues?state=closed&since=${encodeURIComponent(since)}`)
      return items
        .filter((item) => !item.pull_request)
        .map((item) => ({
          number: item.number,
          stateReason: item.state_reason ?? null,
          closedAt: item.closed_at ?? '',
        }))
    },
  }
}
