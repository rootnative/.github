export type Check = {
  // The bold name in front of each problem in the comment.
  title: string
  // A label that is on the ticket while the check fails.
  label?: string
  // Empty when the check passes.
  problems: string[]
}

export type LabelSpec = { color: string; description: string }

// The bot creates these labels with a colour and a description. Other labels
// that it adds come from the repo config, and GitHub creates them in grey.
export const CHECK_LABELS: Record<string, LabelSpec> = {
  'needs-repro': {
    color: 'fbca04',
    description: 'The issue needs a link that shows the bug',
  },
  'outdated-version': {
    color: 'c5def5',
    description: 'The issue reports an old version of the package',
  },
  'unsupported-sdk': {
    color: 'e99695',
    description: 'The issue uses an Expo SDK outside the supported band',
  },
  'unsupported-react-native': {
    color: 'e99695',
    description:
      'The issue uses a React Native version outside the supported band',
  },
}

export function listInCode(
  items: readonly (string | number)[],
  word: 'and' | 'or' = 'and',
): string {
  const quoted = items.map((item) => `\`${item}\``)
  if (quoted.length < 2) return quoted.join('')
  return `${quoted.slice(0, -1).join(', ')} ${word} ${quoted.at(-1)}`
}
