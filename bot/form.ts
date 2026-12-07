export type Form = Map<string, string>

// GitHub writes this text for an optional field that the author left empty.
const NO_RESPONSE = '_No response_'

/**
 * Reads the answers of an issue form. GitHub writes each field as a
 * `### Label` heading, with the answer under it.
 */
export function parseForm(body: string | null | undefined): Form {
  const form: Form = new Map()
  if (!body) return form
  const sections = body.replace(/\r\n/g, '\n').split(/^### /m).slice(1)
  for (const section of sections) {
    const newline = section.indexOf('\n')
    const label = (newline === -1 ? section : section.slice(0, newline)).trim()
    const answer = newline === -1 ? '' : section.slice(newline + 1).trim()
    form.set(label, answer === NO_RESPONSE ? '' : answer)
  }
  return form
}

/** Gives the answer of the first label that the form has. */
export function readField(
  form: Form,
  labels: readonly string[],
): string | undefined {
  for (const label of labels) {
    const answer = form.get(label)
    if (answer !== undefined) return answer
  }
  return undefined
}
