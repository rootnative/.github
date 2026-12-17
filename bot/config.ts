// The Expo SDKs that the libraries of the org support. A new SDK adds an
// entry. A repo that supports fewer sets its own list in `.github/bot.json`.
export const SUPPORTED_SDKS = [58, 59]
// The React Native versions of those SDKs. Change them with the SDK list.
export const SUPPORTED_REACT_NATIVE = ['0.88', '0.89']

export type ReproCheck = { fields: string[]; hosts: string[] }
export type VersionCheck = { fields: string[]; package?: string }
export type SdkCheck = { fields: string[]; supported: number[] }
export type ReactNativeCheck = { fields: string[]; supported: string[] }
export type TitleCheck = { types: string[] }

export type IssueConfig = {
  repro: ReproCheck | false
  version: VersionCheck | false
  sdk: SdkCheck | false
  reactNative: ReactNativeCheck | false
  // Field label -> dropdown option -> label to add.
  labels: Record<string, Record<string, string>>
  // The comment to an outside reporter when a merged PR closes the issue.
  thanks: boolean
  // The comment on each fixed issue when a release run ends.
  fixedIn: boolean
  // Path globs of the files that no package publishes. A fix that changes
  // only such files gets a fixed-in comment with no package update. A path
  // that is not in the list counts as published, so a missing glob only
  // gives the package text.
  unpublished: string[] | false
}

export type PullConfig = {
  title: TitleCheck | false
  workflows: boolean
  privateFiles: string[] | false
  labels: {
    // Path glob -> label to add.
    paths: Record<string, string>
    // Title type -> label to add.
    titleTypes: Record<string, string>
  }
}

export type Config = { issue: IssueConfig; pr: PullConfig }

export const CONFIG_PATH = '.github/bot.json'

// The field labels cover the default forms of the org and the forms of `ui`
// and `web`. A repo with other labels sets them in `.github/bot.json`.
export const DEFAULT_CONFIG: Config = {
  issue: {
    repro: {
      fields: ['Repro link', 'Snack'],
      hosts: ['snack.expo.dev', 'github.com'],
    },
    version: {
      fields: ['Package and version', 'Package version', 'Versions'],
    },
    sdk: {
      fields: ['Expo SDK', 'Expo SDK version'],
      supported: SUPPORTED_SDKS,
    },
    reactNative: {
      fields: ['React Native version'],
      supported: SUPPORTED_REACT_NATIVE,
    },
    labels: {
      Platform: { iOS: 'ios', Android: 'android', Web: 'web' },
    },
    thanks: true,
    fixedIn: true,
    unpublished: [
      'example/**',
      'examples/**',
      'docs/**',
      'e2e/**',
      '.github/**',
    ],
  },
  pr: {
    title: {
      types: [
        'feat',
        'fix',
        'docs',
        'chore',
        'test',
        'release',
        'refactor',
        'perf',
        'ci',
        'build',
        'revert',
      ],
    },
    workflows: true,
    privateFiles: ['**/CLAUDE.md', '**/.claude/**', '**/RELEASING.md'],
    labels: {
      paths: {},
      titleTypes: { fix: 'bug', feat: 'enhancement', docs: 'documentation' },
    },
  },
}

type Section = 'issue' | 'pr'

/**
 * Puts `.github/bot.json` over the defaults. Each key of `issue` and `pr`
 * takes `false` to turn a check off, or an object that replaces only the keys
 * it names.
 */
export function loadConfig(text: string | null): Config {
  if (text === null) return DEFAULT_CONFIG
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw new Error(`${CONFIG_PATH} isn't valid JSON: ${String(error)}`)
  }
  const root = expectObject(raw, CONFIG_PATH)
  for (const key of Object.keys(root)) {
    if (key !== 'issue' && key !== 'pr') {
      throw new Error(`${CONFIG_PATH} has an unknown key "${key}".`)
    }
  }
  return {
    issue: mergeSection('issue', root.issue) as IssueConfig,
    pr: mergeSection('pr', root.pr) as PullConfig,
  }
}

function mergeSection(section: Section, raw: unknown) {
  const defaults: Record<string, unknown> = DEFAULT_CONFIG[section]
  if (raw === undefined) return defaults
  const overrides = expectObject(raw, `${CONFIG_PATH} "${section}"`)
  const merged: Record<string, unknown> = { ...defaults }
  for (const [key, value] of Object.entries(overrides)) {
    const where = `${CONFIG_PATH} "${section}.${key}"`
    if (!(key in defaults)) {
      throw new Error(`${CONFIG_PATH} has an unknown key "${section}.${key}".`)
    }
    merged[key] =
      key === 'labels'
        ? mergeObject(defaults[key], value, where)
        : mergeCheck(defaults[key], value, where)
  }
  return merged
}

function mergeCheck(fallback: unknown, value: unknown, where: string) {
  if (typeof value === 'boolean') return value ? fallback : false
  if (typeof fallback === 'boolean') {
    throw new Error(`${where} must be true or false.`)
  }
  if (Array.isArray(fallback)) {
    if (!Array.isArray(value)) throw new Error(`${where} must be a list.`)
    return value
  }
  return mergeObject(fallback, value, where)
}

// Checks each key that the defaults have against the type of its default.
function mergeObject(fallback: unknown, value: unknown, where: string) {
  const defaults = fallback as Record<string, unknown>
  const overrides = expectObject(value, where)
  for (const [key, override] of Object.entries(overrides)) {
    const expected = defaults[key]
    if (expected === undefined) continue
    const wrongList = Array.isArray(expected) !== Array.isArray(override)
    if (wrongList || override === null || typeof expected !== typeof override) {
      throw new Error(`${where.slice(0, -1)}.${key}" has the wrong type.`)
    }
  }
  return { ...defaults, ...overrides }
}

function expectObject(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${where} must be an object.`)
  }
  return value as Record<string, unknown>
}
