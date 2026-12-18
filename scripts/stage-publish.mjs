import { execFileSync } from 'node:child_process'
import fs from 'node:fs'

const { name, version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const cli = process.env.npm_execpath
const npm = (args, stdio) =>
  cli
    ? execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8', stdio })
    : execFileSync('npm', args, { encoding: 'utf8', stdio })

let published = false
try {
  published = npm(['view', `${name}@${version}`, 'version'], ['ignore', 'pipe', 'pipe']).trim() === version
} catch {}

if (published) {
  console.log(`${name}@${version} is already on npm, nothing to stage.`)
} else {
  npm(['stage', 'publish'], 'inherit')
  console.log(`Staged ${name}@${version}. Approve it on npmjs.com (Staged Packages) or with npm stage approve.`)
}
