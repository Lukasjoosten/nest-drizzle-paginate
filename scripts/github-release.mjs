import { execFileSync } from 'node:child_process'

// GitHub releases for the release workflow, through the gh CLI (on every GitHub runner).
// In CI, gh reads GITHUB_TOKEN and GITHUB_REPOSITORY; locally it uses your own login and
// the repository of the checkout.

const repo = process.env.GITHUB_REPOSITORY ? ['--repo', process.env.GITHUB_REPOSITORY] : []
const gh = (args, input) =>
  execFileSync('gh', [...args, ...repo], { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'inherit'] })

/** The body of the `## <version>` section of CHANGELOG.md. */
export function changelogSection(changelog, version) {
  const lines = changelog.split(/\r?\n/)
  const start = lines.indexOf(`## ${version}`)
  if (start === -1) throw new Error(`CHANGELOG.md has no "## ${version}" section`)
  const end = lines.findIndex((line, i) => i > start && line.startsWith('## '))
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n').trim()
}

/** The release for a tag, draft or not, or undefined. */
export function findRelease(tag) {
  const releases = JSON.parse(gh(['release', 'list', '--limit', '100', '--json', 'tagName,isDraft']))
  return releases.find((release) => release.tagName === tag)
}

/** A draft release: GitHub creates its tag, on `target`, only once the draft is published. */
export function createDraftRelease(tag, target, notes) {
  gh(['release', 'create', tag, '--draft', '--target', target, '--title', tag, '--notes-file', '-'], notes)
}

export function publishRelease(tag) {
  gh(['release', 'edit', tag, '--draft=false'])
}
