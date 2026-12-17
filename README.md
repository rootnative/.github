# rootnative/.github

The shared GitHub files of the Root Native org:

- the org bot, a GitHub Actions workflow that checks issues and pull
  requests in each repository;
- the default issue forms of the org;
- the default security policy, [SECURITY.md](SECURITY.md), for each
  repository that has none of its own;
- the org profile, [profile/README.md](profile/README.md), which GitHub
  shows on [github.com/rootnative](https://github.com/rootnative).

The profile is a copy of the README of
[rootnative.github.io](https://github.com/rootnative/rootnative.github.io).
Only the asset URLs differ: here they are absolute, because a README here
can't reach the assets of that repo. When you change one copy, change the
other.

## What the bot does

When an issue or a PR opens, changes, or reopens, the bot runs its checks.

Issue checks read the fields of an issue form. A check that finds no field
of its own does nothing.

| Check | Fails when | Label |
| --- | --- | --- |
| Repro | The repro field has no link to `snack.expo.dev` or `github.com` | `needs-repro` |
| Version | The reported version is older than `latest` on npm | `outdated-version` |
| Expo SDK | The reported Expo SDK isn't in the supported list | `unsupported-sdk` |
| React Native | The reported React Native version isn't in the supported list | `unsupported-react-native` |

PR checks:

| Check | Fails when |
| --- | --- |
| Title | The title isn't a Conventional Commit, for example `fix(cli): read the config` |
| Workflows | A changed workflow has a `uses:` without a full commit SHA and a tag comment, or a job with no `permissions` |
| Private files | The PR adds or changes a `CLAUDE.md`, a `.claude/` folder, or a `RELEASING.md` |

The workflow rules allow `./` actions, and `rootnative/*@main` for the
reusable workflows of the org. A job that calls an org workflow needs no
`permissions` of its own, because the called workflow sets them.

What the bot changes:

- **Labels.** It adds the label of each failed check, and removes it when the
  check passes. It also adds labels from issue form dropdowns, from changed
  paths, and from the PR title type. It never removes those.
- **One comment.** While all checks pass, it posts nothing. At the first
  failure, it posts one comment. Later runs edit that comment, and it says
  "All checks pass" after a fix.
- **A red check on PRs.** A failed PR check fails the job. An issue check
  never does.

When a merged PR closes an issue as completed, the bot thanks the reporter in
one new comment. The comment asks for a star, and links to the
[showcase](https://rootnative.org/showcase). The bot skips an issue that an
org member, a collaborator, or a bot opened. It also skips an issue that a
person closed by hand or with a commit and no PR.

When a release run ends, the bot posts one new comment on each issue that
the release fixed: "The fix for this issue ships in `<package>` `<version>`."
That is each issue closed as completed by a PR or a commit between the
previous release tag and the new one, whoever opened it. The comment can come
before npm shows the version, while a staged publish waits for its approval.

## Set up the org (one time)

1. Create a GitHub App in **Settings → Developer settings → GitHub Apps** of
   the org:
   - Name: Root Native. Comments show the slug, `root-native[bot]`.
   - Webhook: clear **Active**. The bot gets its events from Actions.
   - Repository permissions: **Contents** read-only, **Issues** read and
     write, **Pull requests** read and write. The bot reads
     `.github/bot.json` with **Contents**. Without it, each run fails at the
     token step.
   - Where it can be installed: only on this account.
2. On the App page, copy the **Client ID**, and generate a private key.
3. Install the App on the org, for all repositories.
4. In **Settings → Secrets and variables → Actions** of the org, add:
   - the variable `BOT_CLIENT_ID`, with the Client ID;
   - the secret `BOT_PRIVATE_KEY`, with the full text of the `.pem` file.
5. In **Settings → Actions → Policies** of the org, add a policy that allows
   `pull_request_target`. GitHub blocks that event on public repositories
   without one, and the run ends with a `startup_failure` and no jobs.
   - Enforcement: active.
   - Workflow path: `.github/workflows/triage.yml`, for all repositories.
   - Event rule: allow `issues` and `pull_request_target`.

On GitHub Free, a private repository can't read org secrets and variables.
Add `BOT_CLIENT_ID` and `BOT_PRIVATE_KEY` to that repository itself.

You can rename the App later. The bot finds its own comment by the Client ID
or the slug, not by the name.

## Add the bot to a repository

Add `.github/workflows/triage.yml`:

```yaml
name: Triage

on:
  issues:
    types: [opened, edited, reopened, closed]
  pull_request_target:
    types: [opened, edited, synchronize, reopened]

permissions:
  contents: read

jobs:
  triage:
    uses: rootnative/.github/.github/workflows/triage.yml@main
    with:
      client-id: ${{ vars.BOT_CLIENT_ID }}
    secrets:
      private-key: ${{ secrets.BOT_PRIVATE_KEY }}
```

Don't add `labeled` to the event types. Events from an App token start
workflows, so each label that the bot adds would start the bot again.

`pull_request_target` runs the workflow of the target repository, not the
one in the PR, and it gets secrets, also for a PR from a fork. That is safe here, because the bot never checks
out or runs PR code. It reads the title, the file list, and the workflow
text through the API.

### The fixed-in comment

Add `.github/workflows/fixed-in.yml`, and list the names of the release
workflows of the repository in `workflows`:

```yaml
name: Fixed in

on:
  workflow_run:
    workflows: [Release (manual)]
    types: [completed]
  workflow_dispatch:
    inputs:
      tag:
        description: The release tag. Empty takes the release with the highest version.
        type: string
      dry-run:
        description: Log each comment in place of a post.
        type: boolean
        default: false

permissions:
  contents: read

jobs:
  fixed-in:
    if: github.event_name == 'workflow_dispatch' || github.event.workflow_run.conclusion == 'success'
    uses: rootnative/.github/.github/workflows/fixed-in.yml@main
    with:
      client-id: ${{ vars.BOT_CLIENT_ID }}
      tag: ${{ inputs.tag }}
      dry-run: ${{ inputs.dry-run == true }}
    secrets:
      private-key: ${{ secrets.BOT_PRIVATE_KEY }}
```

A release run pushes its tag with its own token, and such a push starts no
workflow. `workflow_run` is the start that works. It starts only when the
caller is on the default branch.

The bot reads a release tag as a name, an `@`, and a version, such as
`loupe@0.0.1` or `core+cli@0.0.7`. A tag with no `@`, such as `v0.0.7`, is not
a release. The release is the tag of the run by hand. A release run on a
release branch, such as `release/0.1.x`, takes the highest version of that
line. Else the release is the highest version. The previous release is the
next lower version. A first release gets no comment. Run it by hand with
`dry-run` to see the issues first.

A backport on a release branch is a cherry-pick of the fix on the default
branch. Cherry-pick with `-x`: the closing commit, or the merge commit or a
commit of the PR that closed the issue. The line that `-x` writes names that
commit, so the bot finds the issue, also when the issue closed before the
previous release. A cherry-pick with no `-x` gets no comment.

The comment names the package and the version of `issue.version`, such as
`@rootnative/components@0.1.1`, or else the release tag. A fix that changes
only the files of `issue.unpublished`, such as the example app, doesn't come
with a package update. Its comment names the default branch, or the release
branch of a backport, in place of a package. The bot reads the files of the merged PR that closed the issue, or
else the files of the closing commit.

This is a workflow of its own, not a part of `triage.yml`, because the Actions
policy of the org allows only `issues` and `pull_request_target` for
`triage.yml`.

## The default issue forms

GitHub shows the forms in [.github/ISSUE_TEMPLATE/](.github/ISSUE_TEMPLATE/)
in each repository of the org that has no `.github/ISSUE_TEMPLATE/` folder of
its own. A repository with its own folder gets none of these files, not even
`config.yml`.

- **Bug report** has a field for each issue check: `Repro link`, `Package and
  version`, `Expo SDK` and `Platform`.
- **Feature request** has no field that the bot reads, so the bot leaves it
  alone.
- `config.yml` turns off blank issues and links to the docs.

If you rename a field of the bug form, change the defaults in
[bot/config.ts](bot/config.ts) too. A test fails when the two don't match.

## Configure a repository

The defaults fit the issue forms of the org. A repository with other forms
or other needs adds `.github/bot.json`. The bot reads it from the default
branch, so a PR can't change the rules for itself.

Each key turns a check off with `false`, or replaces only the keys that it
names:

```json
{
  "issue": {
    "repro": { "fields": ["Snack"] },
    "version": { "package": "@rootnative/components" },
    "sdk": false,
    "labels": {
      "Package": { "@rootnative/core": "core", "@rootnative/components": "components" }
    }
  },
  "pr": {
    "labels": {
      "paths": { "packages/components/**": "components" }
    }
  }
}
```

| Key | Default | What it sets |
| --- | --- | --- |
| `issue.repro` | fields `Repro link`, `Snack`; hosts `snack.expo.dev`, `github.com` | The fields that hold the repro link, and the sites it can point to. A subdomain counts. |
| `issue.version` | fields `Package and version`, `Package version`, `Versions` | The fields that hold the version. The bot finds pairs such as `@rootnative/web 0.0.12`. With `package`, a bare `0.0.12` counts as that package. |
| `issue.sdk` | fields `Expo SDK`, `Expo SDK version`; `supported` `[58, 59]` | The fields that hold the Expo SDK, and the supported SDKs. |
| `issue.reactNative` | fields `React Native version`; `supported` `["0.88", "0.89"]` | The fields that hold the React Native version, and the supported versions. The bot compares the minor line, such as `0.88`. |
| `issue.labels` | `Platform`: iOS → `ios`, Android → `android`, Web → `web` | Field label → dropdown option → label. |
| `issue.thanks` | `true` | The thanks comment after a merged PR closes an issue. |
| `issue.fixedIn` | `true` | The comment on each fixed issue after a release. |
| `issue.unpublished` | `example/**`, `examples/**`, `docs/**`, `e2e/**`, `.github/**` | The path globs of the files that no package publishes. A fix that changes only such files gets a fixed-in comment with the branch, not a package. |
| `pr.title` | types `feat`, `fix`, `docs`, `chore`, `test`, `release`, `refactor`, `perf`, `ci`, `build`, `revert` | The allowed title types. |
| `pr.workflows` | `true` | The workflow rules. |
| `pr.privateFiles` | `**/CLAUDE.md`, `**/.claude/**`, `**/RELEASING.md` | The path globs that a PR can't add or change. |
| `pr.labels.paths` | none | Path glob → label. |
| `pr.labels.titleTypes` | `fix` → `bug`, `feat` → `enhancement`, `docs` → `documentation` | Title type → label. |

A typo in a key or a wrong type stops the run with an error, so you see it.

## The supported Expo SDKs

`SUPPORTED_SDKS` in [bot/config.ts](bot/config.ts) holds the Expo SDKs that
the libraries of the org support, and `SUPPORTED_REACT_NATIVE` holds the
React Native versions of those SDKs. A new SDK adds an entry to both, in the
same pass as the release that adds it to the libraries.

Each repo decides which SDKs it supports. A repo that supports fewer than
the org list sets its own lists in `.github/bot.json`, and it keeps the
field names of the defaults:

```json
{
  "issue": {
    "sdk": { "supported": [58] },
    "reactNative": { "supported": ["0.88"] }
  }
}
```

## Work on the bot

The bot is TypeScript with no runtime dependencies. Node 24 runs the `.ts`
files directly, so there's no build step.

```sh
pnpm install
pnpm run typecheck
pnpm test
```

To check the workflow files of a local clone with the same rules:

```sh
node scripts/lint-workflows.ts ../ui/.github/workflows/*.yml
```

`BOT_DRY_RUN=1` logs each write in place of the call.

A merge to `main` changes the bot in all repositories at once, because each
caller uses `@main`. Test a change in a sandbox repository first. Point its
caller at your branch in two places:

```yaml
    uses: rootnative/.github/.github/workflows/triage.yml@my-branch
    with:
      client-id: ${{ vars.BOT_CLIENT_ID }}
      bot-ref: my-branch
```
