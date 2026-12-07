// Runs the workflow rules of the bot on local files:
// node scripts/lint-workflows.ts [--owner <org>] <file>...
import { readFile } from 'node:fs/promises'
import { lintWorkflow } from '../bot/workflow.ts'

const args = process.argv.slice(2)
const ownerFlag = args.indexOf('--owner')
const owner = ownerFlag === -1 ? 'rootnative' : args[ownerFlag + 1]
const files =
  ownerFlag === -1
    ? args
    : args.filter((_, index) => index !== ownerFlag && index !== ownerFlag + 1)

if (!owner || files.length === 0) {
  console.error(
    'Usage: node scripts/lint-workflows.ts [--owner <org>] <file>...',
  )
  process.exit(2)
}

let problems = 0
for (const file of files) {
  const text = await readFile(file, 'utf8')
  for (const problem of lintWorkflow(file, text, owner)) {
    console.log(problem)
    problems++
  }
}
console.log(`${files.length} files, ${problems} problems.`)
if (problems > 0) process.exitCode = 1
