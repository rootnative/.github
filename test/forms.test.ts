import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../bot/config.ts'

function fieldLabels(name: string): string[] {
  const path = new URL(`../.github/ISSUE_TEMPLATE/${name}`, import.meta.url)
  const text = readFileSync(path, 'utf8')
  return [...text.matchAll(/^\s+label: (.+)$/gm)].map((match) => match[1]!)
}

const { repro, version, sdk, reactNative, labels } = DEFAULT_CONFIG.issue
const checkFields = [repro, version, sdk].map((check) =>
  check ? check.fields : [],
)
// The React Native check reads a field that only the `ui` form has.
const allCheckFields = [...checkFields, reactNative ? reactNative.fields : []]

// The defaults of the bot must keep their fields in the default forms, or
// the checks stop in each repo that uses those forms.
describe('the default issue forms', () => {
  it('give the bug form a field for each issue check', () => {
    const bug = fieldLabels('bug.yml')
    for (const fields of checkFields) {
      expect(fields.filter((field) => bug.includes(field))).toHaveLength(1)
    }
    for (const field of Object.keys(labels)) expect(bug).toContain(field)
  })

  it('give the feature form no field of an issue check', () => {
    const feature = fieldLabels('feature.yml')
    for (const fields of allCheckFields) {
      expect(fields.filter((field) => feature.includes(field))).toEqual([])
    }
  })
})
