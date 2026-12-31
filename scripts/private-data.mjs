// Rules that keep personal data out of this public repository.
// Pure functions only: the command line is in check-private-data.mjs.

const FORBIDDEN_FILES = /\.(pdf|ods|xlsx?|csv|db|sqlite3?|eml)$/i
const GENERATED_FILES = /(^|\/)package-lock\.json$/

// Made-up codes for tests must use these prefixes, so real ones stand out.
const FAKE_POD = /^IT999E/i
const FAKE_PDR = /^99/
const ALLOWED_EMAIL = /@(example\.(com|org|net)|users\.noreply\.github\.com|anthropic\.com)$/i

const PATTERNS = [
  { rule: 'POD code', regex: /\bIT\d{3}E\d{8,9}\b/gi, allowed: (v) => FAKE_POD.test(v) },
  { rule: 'PDR code', regex: /\b\d{14}\b/g, allowed: (v) => FAKE_PDR.test(v) },
  { rule: 'IBAN', regex: /\bIT\d{2}[A-Z]\d{10}[0-9A-Z]{12}\b/gi, allowed: () => false },
  { rule: 'tax code', regex: /\b[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]\b/gi, allowed: () => false },
  {
    rule: 'e-mail address',
    regex: /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi,
    allowed: (v) => ALLOWED_EMAIL.test(v),
  },
]

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Parses the local denylist: one term per line, # starts a comment. */
export function parseTerms(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
}

export function isForbiddenFile(path) {
  return FORBIDDEN_FILES.test(path)
}

/** Returns the problems found. The matched value is never included in full. */
export function findPrivateData(path, content, terms = []) {
  if (isForbiddenFile(path)) return [{ path, line: 0, rule: 'forbidden file type' }]
  if (GENERATED_FILES.test(path)) return []

  const termPatterns = terms.map((term) => ({
    rule: 'private term',
    regex: new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(term)}(?![\\p{L}\\p{N}])`, 'giu'),
    allowed: () => false,
  }))

  const problems = []
  content.split('\n').forEach((text, index) => {
    for (const { rule, regex, allowed } of [...PATTERNS, ...termPatterns]) {
      for (const [value] of text.matchAll(regex)) {
        if (!allowed(value)) {
          problems.push({ path, line: index + 1, rule, hint: `${value.slice(0, 3)}…` })
        }
      }
    }
  })
  return problems
}
