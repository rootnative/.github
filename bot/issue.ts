import type { Check } from './check.ts'
import { listInCode } from './check.ts'
import type {
  IssueConfig,
  ReactNativeCheck,
  ReproCheck,
  SdkCheck,
  VersionCheck,
} from './config.ts'
import type { Form } from './form.ts'
import { readField } from './form.ts'
import { compareVersions, parseVersion } from './semver.ts'

export type LatestVersion = (name: string) => Promise<string | null>

export type IssueContext = {
  // The npm scope of the org, for example `@rootnative`.
  scope: string
  latestVersion: LatestVersion
}

export async function checkIssue(
  form: Form,
  config: IssueConfig,
  context: IssueContext,
): Promise<Check[]> {
  const checks = [
    config.repro && checkRepro(form, config.repro),
    config.version && (await checkVersion(form, config.version, context)),
    config.sdk && checkSdk(form, config.sdk),
    config.reactNative && checkReactNative(form, config.reactNative),
  ]
  return checks.filter((check): check is Check => !!check)
}

export function checkRepro(form: Form, config: ReproCheck): Check | null {
  const answer = readField(form, config.fields)
  if (answer === undefined) return null
  const found = findLinks(answer).some((link) => isReproLink(link, config))
  return {
    title: 'Repro',
    label: 'needs-repro',
    problems: found
      ? []
      : [
          `Add a link to a small project that shows the bug, on ${listInCode(config.hosts, 'or')}. We use it to reproduce the bug.`,
        ],
  }
}

function findLinks(text: string): string[] {
  return text.match(/https?:\/\/[^\s<>()[\]"'`]+/g) ?? []
}

function isReproLink(link: string, config: ReproCheck): boolean {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return false
  }
  const host = url.hostname.toLowerCase()
  const allowed = config.hosts.some(
    (name) => host === name || host.endsWith(`.${name}`),
  )
  return allowed && url.pathname.replace(/\//g, '') !== ''
}

export async function checkVersion(
  form: Form,
  config: VersionCheck,
  context: IssueContext,
): Promise<Check | null> {
  const answer = readField(form, config.fields)
  if (!answer) return null
  const reported = findPackageVersions(answer, context.scope)
  if (reported.size === 0 && config.package) {
    const bare = /\bv?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(answer)
    if (bare) reported.set(config.package, trimVersion(bare[1]!))
  }
  if (reported.size === 0) return null

  const problems: string[] = []
  for (const [name, version] of reported) {
    const latest = await context.latestVersion(name)
    const used = parseVersion(version)
    const newest = latest === null ? null : parseVersion(latest)
    if (!used || !newest || compareVersions(used, newest) >= 0) continue
    problems.push(
      `You use \`${name}\` ${version}, and the latest version is ${latest}. Update it, and check if the bug is still there.`,
    )
  }
  return { title: 'Version', label: 'outdated-version', problems }
}

/** Finds pairs such as `@rootnative/web 0.0.12` or `@rootnative/web@0.0.12`. */
export function findPackageVersions(
  text: string,
  scope: string,
): Map<string, string> {
  const escaped = scope.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pair = new RegExp(
    `(${escaped}/[a-z0-9][a-z0-9._-]*)(?:@|:?\\s+)v?(\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?)`,
    'gi',
  )
  const found = new Map<string, string>()
  for (const match of text.matchAll(pair)) {
    const name = match[1]!.toLowerCase()
    if (!found.has(name)) found.set(name, trimVersion(match[2]!))
  }
  return found
}

// The pattern takes a full stop or a hyphen at the end of a sentence too.
function trimVersion(version: string): string {
  return version.replace(/[.-]+$/, '')
}

export function checkSdk(form: Form, config: SdkCheck): Check | null {
  const answer = readField(form, config.fields)
  if (!answer) return null
  const sdk = parseSdk(answer)
  if (sdk === null) return null
  const supported = config.supported.includes(sdk)
  return {
    title: 'Expo SDK',
    label: 'unsupported-sdk',
    problems: supported
      ? []
      : [
          `You use Expo SDK ${sdk}. We support Expo SDK ${listInCode(config.supported)} only. Check if the bug is still there on a supported SDK.`,
        ],
  }
}

/**
 * Reads `58`, `SDK 58`, `Expo SDK 58`, `expo 58.0.3` or `~58.0.0`. Gives null
 * for `0.88.0`, which is a React Native version in the wrong field.
 */
export function parseSdk(text: string): number | null {
  const match =
    /\bsdk\s*v?(\d+)/i.exec(text) ??
    /\bexpo\s*@?\s*[~^]?v?(\d+)(?:\.\d+){0,2}\b/i.exec(text) ??
    /^\s*[~^]?v?(\d+)(?:\.\d+){0,2}\s*$/.exec(text)
  const sdk = match ? Number(match[1]) : 0
  return sdk > 0 ? sdk : null
}

export function checkReactNative(
  form: Form,
  config: ReactNativeCheck,
): Check | null {
  const answer = readField(form, config.fields)
  if (!answer) return null
  const version = parseReactNative(answer)
  if (version === null) return null
  const supported = config.supported.includes(version)
  return {
    title: 'React Native',
    label: 'unsupported-react-native',
    problems: supported
      ? []
      : [
          `You use React Native ${version}. We support React Native ${listInCode(config.supported)} only. Check if the bug is still there on a supported version.`,
        ],
  }
}

/**
 * Reads `0.88.1`, `react-native@0.88.1`, `RN 0.88` or `0.89.0-rc.1`, and
 * gives the minor line, such as `0.88`. Gives null for `58.0.3`, which is an
 * Expo SDK in the wrong field.
 */
export function parseReactNative(text: string): string | null {
  const match = /(?<![\d.])0\.(\d+)(?:\.\d+)?(?![\d.]*\d)/.exec(text)
  return match ? `0.${Number(match[1])}` : null
}

/** Gives the labels of the dropdown options that the author picked. */
export function formLabels(
  form: Form,
  mapping: IssueConfig['labels'],
): string[] {
  const labels: string[] = []
  for (const [field, options] of Object.entries(mapping)) {
    const answer = form.get(field)
    if (!answer) continue
    const picked = answer.split(/,\s*/)
    for (const [option, label] of Object.entries(options)) {
      if (answer === option || picked.includes(option)) labels.push(label)
    }
  }
  return labels
}
