import type { Check } from './check.ts'
import { listInCode } from './check.ts'
import type { PullConfig, TitleCheck } from './config.ts'
import { matchesGlob } from './glob.ts'

export type PullFile = { filename: string; status: string }

export function titleType(title: string, types: readonly string[]) {
  const match = /^([a-z]+)(?:\([^()]+\))?!?: \S/.exec(title)
  return match && types.includes(match[1]!) ? match[1]! : null
}

export function checkTitle(title: string, config: TitleCheck): Check {
  const valid = titleType(title, config.types) !== null
  return {
    title: 'Title',
    problems: valid
      ? []
      : [
          `Write the title as a Conventional Commit: \`type(scope): summary\`, for example \`fix(cli): read the config from the project root\`. The scope is optional. The types are ${listInCode(config.types)}.`,
        ],
  }
}

export function checkPrivateFiles(
  files: readonly PullFile[],
  patterns: readonly string[],
): Check {
  const found = files
    .filter((file) => file.status !== 'removed')
    .map((file) => file.filename)
    .filter((path) => patterns.some((glob) => matchesGlob(path, glob)))
  return {
    title: 'Private files',
    problems:
      found.length === 0
        ? []
        : [
            `Remove ${listInCode(found)} from this PR. These are local notes, and they stay out of the repository.`,
          ],
  }
}

export function pullLabels(
  title: string,
  files: readonly PullFile[],
  config: PullConfig,
): string[] {
  const labels: string[] = []
  for (const [glob, label] of Object.entries(config.labels.paths)) {
    if (files.some((file) => matchesGlob(file.filename, glob))) {
      labels.push(label)
    }
  }
  const types = Object.keys(config.labels.titleTypes)
  const type = titleType(title, types)
  const label = type && config.labels.titleTypes[type]
  if (label) labels.push(label)
  return labels
}
