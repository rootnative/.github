export async function latestVersion(name: string): Promise<string | null> {
  const response = await fetch(
    `https://registry.npmjs.org/${name.replace('/', '%2F')}/latest`,
  )
  if (!response.ok) return null
  const data = (await response.json()) as { version?: unknown }
  return typeof data.version === 'string' ? data.version : null
}
