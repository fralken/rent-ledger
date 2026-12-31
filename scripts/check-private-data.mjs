// Blocks personal data before it reaches the public repository.
//   (no option)       check the staged files, as the pre-commit hook does
//   --all             check every file that git tracks or could add
//   --message <file>  check a commit message, as the commit-msg hook does
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { findPrivateData, isForbiddenFile, parseTerms } from './private-data.mjs'

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const listFiles = (...args) => git(...args).split('\0').filter(Boolean)

const terms = existsSync('.private-terms')
  ? parseTerms(readFileSync('.private-terms', 'utf8'))
  : []

const [mode, messageFile] = process.argv.slice(2)
let problems = []

if (mode === '--message') {
  problems = findPrivateData('commit message', readFileSync(messageFile, 'utf8'), terms)
} else if (mode === '--all') {
  const paths = listFiles('ls-files', '-z', '--cached', '--others', '--exclude-standard')
  problems = paths
    .filter((path) => existsSync(path))
    .flatMap((path) =>
      findPrivateData(path, isForbiddenFile(path) ? '' : readFileSync(path, 'utf8'), terms),
    )
} else {
  // Read the staged version, which can differ from the one on disk.
  const paths = listFiles('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z')
  problems = paths.flatMap((path) =>
    findPrivateData(path, isForbiddenFile(path) ? '' : git('show', `:${path}`), terms),
  )
  const author = git('var', 'GIT_AUTHOR_IDENT')
  if (!/@users\.noreply\.github\.com>/.test(author)) {
    problems.push({ path: 'git user.email', line: 0, rule: 'use your GitHub noreply address' })
  }
}

if (problems.length > 0) {
  console.error('Private data check failed:')
  for (const { path, line, rule, hint } of problems) {
    console.error(`  ${path}${line ? `:${line}` : ''}  ${rule}${hint ? ` (${hint})` : ''}`)
  }
  process.exit(1)
}
console.log('Private data check passed.')
