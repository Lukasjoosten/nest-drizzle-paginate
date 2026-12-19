import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { changelogSection, createDraftRelease, findRelease, publishRelease } from './github-release.mjs'

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const { name, version } = JSON.parse(read('package.json'))
const tag = `v${version}`
const cli = process.env.npm_execpath
const npm = (args, stdio) =>
  cli
    ? execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8', stdio })
    : execFileSync('npm', args, { encoding: 'utf8', stdio })

let published = false
try {
  published = npm(['view', `${name}@${version}`, 'version'], ['ignore', 'pipe', 'pipe']).trim() === version
} catch {}

// Staging creates a draft GitHub release, so a draft means "staged, waiting for approval".
// npm can't tell us that itself here: `npm stage list` needs a login, and CI only has OIDC.
const release = findRelease(tag)

if (published) {
  if (release?.isDraft) {
    publishRelease(tag)
    console.log(`${name}@${version} is live on npm, so the draft GitHub release ${tag} is now published.`)
  } else {
    console.log(`${name}@${version} is already on npm, nothing to stage.`)
  }
} else if (release) {
  console.log(`${name}@${version} is already staged (GitHub release ${tag} exists). Approve it on npmjs.com.`)
} else {
  npm(['stage', 'publish'], 'inherit')
  const target = process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  createDraftRelease(tag, target, changelogSection(read('CHANGELOG.md'), version))
  console.log(`Staged ${name}@${version} and created the draft GitHub release ${tag}.`)
  console.log('Approve it on npmjs.com (Staged Packages) or with npm stage approve, then publish the draft release.')
}
