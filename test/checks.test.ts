import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../bot/config.ts'
import type {
  ReactNativeCheck,
  ReproCheck,
  SdkCheck,
  VersionCheck,
} from '../bot/config.ts'
import { parseForm } from '../bot/form.ts'
import {
  checkReactNative,
  checkRepro,
  checkSdk,
  checkVersion,
  findPackageVersions,
  formLabels,
  parseReactNative,
  parseSdk,
} from '../bot/issue.ts'
import {
  checkPrivateFiles,
  checkTitle,
  pullLabels,
  titleType,
} from '../bot/pull.ts'
import { lintWorkflow } from '../bot/workflow.ts'

const repro = DEFAULT_CONFIG.issue.repro as ReproCheck
const version = DEFAULT_CONFIG.issue.version as VersionCheck
const sdk = DEFAULT_CONFIG.issue.sdk as SdkCheck
const reactNative = DEFAULT_CONFIG.issue.reactNative as ReactNativeCheck
const latest = { scope: '@rootnative', latestVersion: async () => '0.0.6' }

describe('checkRepro', () => {
  const run = (answer: string) =>
    checkRepro(parseForm(`### Snack\n\n${answer}`), repro)?.problems.length

  it('passes a Snack or a GitHub link', () => {
    expect(run('https://snack.expo.dev/@someone/button-crash')).toBe(0)
    expect(run('See https://github.com/someone/repro.')).toBe(0)
    expect(run('https://gist.github.com/someone/abc')).toBe(0)
  })

  it('fails no link, another site, or a link to the home page', () => {
    expect(run('I can share it later')).toBe(1)
    expect(run('https://example.com/snack.expo.dev')).toBe(1)
    expect(run('https://snack.expo.dev/')).toBe(1)
  })

  it('names the hosts as choices', () => {
    const check = checkRepro(parseForm('### Snack\n\nlater'), repro)
    expect(check?.problems[0]).toContain('on `snack.expo.dev` or `github.com`.')
  })

  it('skips an issue with no repro field', () => {
    expect(checkRepro(parseForm('### Idea\n\nMore buttons'), repro)).toBeNull()
  })
})

describe('checkVersion', () => {
  it('finds each package and version pair', () => {
    expect(
      findPackageVersions(
        '@rootnative/web 0.0.12, @rootnative/web-expo@0.0.14, Expo SDK 58',
        '@rootnative',
      ),
    ).toEqual(
      new Map([
        ['@rootnative/web', '0.0.12'],
        ['@rootnative/web-expo', '0.0.14'],
      ]),
    )
    expect(
      findPackageVersions('@rootnative/devhub 0.0.1-alpha.1.', '@rootnative'),
    ).toEqual(new Map([['@rootnative/devhub', '0.0.1-alpha.1']]))
  })

  it('fails an old version, and names the latest one', async () => {
    const form = parseForm('### Versions\n\n@rootnative/web 0.0.5')
    const check = await checkVersion(form, version, latest)
    expect(check?.problems).toEqual([
      'You use `@rootnative/web` 0.0.5, and the latest version is 0.0.6. Update it, and check if the bug is still there.',
    ])
  })

  it('reads a bare version as the configured package', async () => {
    const form = parseForm('### Package version\n\n0.0.6')
    const config = { ...version, package: '@rootnative/components' }
    expect((await checkVersion(form, config, latest))?.problems).toEqual([])
  })

  it('skips a bare version with no configured package, or an unknown package', async () => {
    const bare = parseForm('### Package version\n\n0.0.1')
    expect(await checkVersion(bare, version, latest)).toBeNull()
    const unknown = parseForm('### Versions\n\n@rootnative/nope 0.0.1')
    const none = { ...latest, latestVersion: async () => null }
    expect((await checkVersion(unknown, version, none))?.problems).toEqual([])
  })
})

describe('checkSdk', () => {
  it('reads the SDK in each common shape', () => {
    expect(parseSdk('58')).toBe(58)
    expect(parseSdk('Expo SDK 57')).toBe(57)
    expect(parseSdk('expo 58.0.3')).toBe(58)
    expect(parseSdk('~58.0.0')).toBe(58)
    expect(parseSdk('0.88.0')).toBeNull()
    expect(parseSdk('bare React Native')).toBeNull()
  })

  it('fails an SDK outside the supported list', () => {
    const old = parseForm('### Expo SDK version\n\n54')
    expect(checkSdk(old, sdk)?.problems).toEqual([
      'You use Expo SDK 54. We support Expo SDK `58` and `59` only. Check if the bug is still there on a supported SDK.',
    ])
    for (const version of ['58', '59']) {
      const current = parseForm(`### Expo SDK version\n\n${version}`)
      expect(checkSdk(current, sdk)?.problems).toEqual([])
    }
  })
})

describe('checkReactNative', () => {
  it('reads the minor line in each common shape', () => {
    expect(parseReactNative('0.88.1')).toBe('0.88')
    expect(parseReactNative('react-native@0.81.5')).toBe('0.81')
    expect(parseReactNative('RN 0.88.')).toBe('0.88')
    expect(parseReactNative('0.89.0-rc.1')).toBe('0.89')
    expect(parseReactNative('Expo SDK 58, React Native 0.88.1')).toBe('0.88')
  })

  it('reads no Expo SDK or other number as a React Native version', () => {
    expect(parseReactNative('58.0.3')).toBeNull()
    expect(parseReactNative('10.0.1')).toBeNull()
    expect(parseReactNative('58')).toBeNull()
    expect(parseReactNative('the latest')).toBeNull()
  })

  it('fails a version outside the supported list', () => {
    const old = parseForm('### React Native version\n\n0.81.5')
    expect(checkReactNative(old, reactNative)?.problems).toEqual([
      'You use React Native 0.81. We support React Native `0.88` and `0.89` only. Check if the bug is still there on a supported version.',
    ])
    for (const version of ['0.88.1', '0.89.1']) {
      const current = parseForm(`### React Native version\n\n${version}`)
      expect(checkReactNative(current, reactNative)?.problems).toEqual([])
    }
  })

  it('skips a form with no React Native field, or no version in it', () => {
    const none = parseForm('### Expo SDK version\n\n58')
    expect(checkReactNative(none, reactNative)).toBeNull()
    const empty = parseForm('### React Native version\n\n_No response_')
    expect(checkReactNative(empty, reactNative)).toBeNull()
  })
})

describe('formLabels', () => {
  it('gives a label for each picked option', () => {
    const form = parseForm('### Platform\n\niOS, Android')
    expect(formLabels(form, DEFAULT_CONFIG.issue.labels)).toEqual([
      'ios',
      'android',
    ])
  })
})

describe('checkTitle', () => {
  const types = DEFAULT_CONFIG.pr.title as { types: string[] }

  it('passes a Conventional Commit', () => {
    for (const title of [
      'fix: scroll to the left edge',
      'fix(cli): serve the schema',
      'feat!: make text follow the font size',
      'release: core+gestures@0.0.30',
    ]) {
      expect(checkTitle(title, types).problems).toEqual([])
    }
  })

  it('fails another shape or an unknown type', () => {
    expect(checkTitle('Fix the button', types).problems).toHaveLength(1)
    expect(checkTitle('fix:no space', types).problems).toHaveLength(1)
    expect(checkTitle('wip: try a thing', types).problems).toHaveLength(1)
    expect(titleType('Feat: x', types.types)).toBeNull()
  })
})

describe('checkPrivateFiles', () => {
  const patterns = DEFAULT_CONFIG.pr.privateFiles as string[]

  it('fails a private file that the PR adds or changes', () => {
    const check = checkPrivateFiles(
      [
        { filename: 'CLAUDE.md', status: 'added' },
        { filename: 'packages/ui/.claude/notes/a.md', status: 'modified' },
        { filename: 'RELEASING.md', status: 'removed' },
        { filename: 'README.md', status: 'modified' },
      ],
      patterns,
    )
    expect(check.problems).toEqual([
      'Remove `CLAUDE.md` and `packages/ui/.claude/notes/a.md` from this PR. These are local notes, and they stay out of the repository.',
    ])
  })
})

describe('pullLabels', () => {
  it('adds labels from the paths and from the title type', () => {
    const config = {
      ...DEFAULT_CONFIG.pr,
      labels: {
        ...DEFAULT_CONFIG.pr.labels,
        paths: { 'packages/components/**': 'components' },
      },
    }
    const files = [
      { filename: 'packages/components/src/a.ts', status: 'modified' },
    ]
    expect(pullLabels('fix(button): keep focus', files, config)).toEqual([
      'components',
      'bug',
    ])
    expect(pullLabels('chore: bump', files, config)).toEqual(['components'])
  })
})

describe('lintWorkflow', () => {
  const sha = 'a'.repeat(40)

  it('passes the shape that the org uses', () => {
    const text = `name: CI
on: push
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${sha} # v7.0.1
      - uses: ./.github/actions/setup
      - run: |
          echo "uses: not-a-step"
  compat:
    uses: rootnative/sdk-compat/.github/workflows/compat.yml@main
`
    expect(
      lintWorkflow('.github/workflows/ci.yml', text, 'rootnative'),
    ).toEqual([])
  })

  it('fails a tag ref, a SHA with no tag, and a job with no permissions', () => {
    const text = `on: push
jobs:
  build:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7
      - uses: 'actions/setup-node@${sha}'
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: someone/action@main # main
`
    expect(
      lintWorkflow('.github/workflows/ci.yml', text, 'rootnative'),
    ).toEqual([
      '`.github/workflows/ci.yml` line 8: pin `actions/checkout@v7` to a full commit SHA, with the tag in a comment: `uses: actions/checkout@<sha> # v7`.',
      '`.github/workflows/ci.yml` line 9: add the tag in a comment after the SHA of `actions/setup-node`, for example `# v1.2.3`.',
      '`.github/workflows/ci.yml` line 13: pin `someone/action@main` to a full commit SHA, with the tag in a comment: `uses: someone/action@<sha> # main`.',
      '`.github/workflows/ci.yml`: set `permissions` at the top level, or in each job. These jobs have none: `release`.',
    ])
  })
})
