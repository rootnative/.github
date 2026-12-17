import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, loadConfig } from '../bot/config.ts'
import { parseForm, readField } from '../bot/form.ts'
import { matchesGlob } from '../bot/glob.ts'
import { compareVersions, parseVersion } from '../bot/semver.ts'

describe('parseForm', () => {
  it('reads each field, and an empty answer for "No response"', () => {
    const form = parseForm(
      '### Snack\r\n\r\nhttps://snack.expo.dev/@a/b\r\n\r\n### Expo SDK version\r\n\r\n_No response_\r\n',
    )
    expect(form.get('Snack')).toBe('https://snack.expo.dev/@a/b')
    expect(form.get('Expo SDK version')).toBe('')
  })

  it('gives no fields for a body with no form', () => {
    expect(parseForm('It crashes.').size).toBe(0)
    expect(parseForm(null).size).toBe(0)
  })

  it('reads the first label that the form has', () => {
    const form = parseForm('### Versions\n\n@rootnative/web 0.0.12')
    expect(readField(form, ['Package version', 'Versions'])).toBe(
      '@rootnative/web 0.0.12',
    )
    expect(readField(form, ['Snack'])).toBeUndefined()
  })
})

describe('compareVersions', () => {
  const order = (a: string, b: string) =>
    compareVersions(parseVersion(a)!, parseVersion(b)!)

  it('orders the core numbers', () => {
    expect(order('0.0.5', '0.0.6')).toBe(-1)
    expect(order('0.1.0', '0.0.30')).toBe(1)
    expect(order('v1.2.3', '1.2.3')).toBe(0)
  })

  it('puts a prerelease before its release', () => {
    expect(order('0.0.1-alpha.9', '0.0.1')).toBe(-1)
    expect(order('0.0.1-alpha.9', '0.0.1-alpha.10')).toBe(-1)
    expect(order('0.0.1-alpha.1', '0.0.1-beta')).toBe(-1)
  })

  it('gives null for text that is no version', () => {
    expect(parseVersion('latest')).toBeNull()
    expect(parseVersion('0.88')).toBeNull()
  })
})

describe('matchesGlob', () => {
  it('matches a file at any depth with **/', () => {
    expect(matchesGlob('CLAUDE.md', '**/CLAUDE.md')).toBe(true)
    expect(matchesGlob('packages/ui/CLAUDE.md', '**/CLAUDE.md')).toBe(true)
    expect(matchesGlob('NOT-CLAUDE.md', '**/CLAUDE.md')).toBe(false)
  })

  it('stops * at a folder', () => {
    expect(matchesGlob('packages/core/src/a.ts', 'packages/*/src/*.ts')).toBe(
      true,
    )
    expect(matchesGlob('packages/core/src/x/a.ts', 'packages/*/src/*.ts')).toBe(
      false,
    )
    expect(matchesGlob('.claude/notes/a.md', '**/.claude/**')).toBe(true)
  })
})

describe('loadConfig', () => {
  it('gives the defaults with no file', () => {
    expect(loadConfig(null)).toBe(DEFAULT_CONFIG)
  })

  it('turns a check off, and replaces only the keys that it names', () => {
    const config = loadConfig(
      JSON.stringify({
        issue: { sdk: false, version: { package: '@rootnative/components' } },
        pr: { labels: { paths: { 'packages/core/**': 'core' } } },
      }),
    )
    expect(config.issue.sdk).toBe(false)
    expect(config.issue.version).toEqual({
      fields: ['Package and version', 'Package version', 'Versions'],
      package: '@rootnative/components',
    })
    expect(config.pr.labels.paths).toEqual({ 'packages/core/**': 'core' })
    expect(config.pr.labels.titleTypes).toEqual(
      DEFAULT_CONFIG.pr.labels.titleTypes,
    )
  })

  it('stops on a typo or a wrong type', () => {
    expect(() => loadConfig('{"isue": {}}')).toThrow('unknown key "isue"')
    expect(() => loadConfig('{"issue": {"snack": false}}')).toThrow(
      'unknown key "issue.snack"',
    )
    expect(() =>
      loadConfig('{"issue": {"repro": {"fields": "Snack"}}}'),
    ).toThrow('"issue.repro.fields" has the wrong type')
    expect(() => loadConfig('{"pr": {"workflows": {}}}')).toThrow(
      'must be true or false',
    )
    expect(() =>
      loadConfig('{"issue": {"unpublished": "example/**"}}'),
    ).toThrow('"issue.unpublished" must be a list')
    expect(() => loadConfig('{')).toThrow("isn't valid JSON")
  })
})
