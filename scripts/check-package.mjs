import { execSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc')
const installed = (name) => JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version
const run = (command, cwd) => execSync(command, { cwd, stdio: 'pipe', encoding: 'utf8' })

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nest-drizzle-paginate-package-'))
let failed = false
const check = (label, fn) => {
  try {
    fn()
    console.log(`ok    ${label}`)
  } catch (e) {
    failed = true
    console.log(`FAIL  ${label}\n${e.stdout ?? ''}${e.stderr ?? ''}${e.stdout || e.stderr ? '' : e.message}`)
  }
}

try {
  run('npm run build', root)
  const tarball = path.join(work, run(`npm pack --silent --pack-destination "${work}"`, root).trim().split('\n').pop())

  const consumer = (name, deps, files) => {
    const dir = path.join(work, name)
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, private: true }))
    for (const [file, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), content)
    run(`npm install --no-fund --no-audit --silent "${tarball}" ${deps.join(' ')}`, dir)
    return dir
  }

  const base = [
    `@nestjs/common@${installed('@nestjs/common')}`,
    `drizzle-orm@${installed('drizzle-orm')}`,
    'reflect-metadata@0.2.2',
    'rxjs@7.8.2',
  ]
  const usage = [
    "import { asc } from 'drizzle-orm'",
    "import { pgTable, serial, text } from 'drizzle-orm/pg-core'",
    "import { definePagination, paginate, type Paginated, type PaginateParams } from 'nest-drizzle-paginate'",
    "const items = pgTable('items', { id: serial('id').primaryKey(), name: text('name') })",
    "export const config = definePagination({ sortable: { name: items.name }, defaultSort: ['name', 'asc'], tieBreakers: [asc(items.id)] })",
    'export type Page = Paginated<{ id: number }>',
    'export const used = [paginate, config] as const',
    'export type Params = PaginateParams',
  ]

  const withSwagger = consumer('with-swagger', [...base, `@nestjs/core@${installed('@nestjs/core')}`, `@nestjs/swagger@${installed('@nestjs/swagger')}`], {
    'check.ts': [...usage, "import { ApiPaginatedResponse, ApiPaginationQuery } from 'nest-drizzle-paginate/swagger'", 'export const swagger = [ApiPaginatedResponse, ApiPaginationQuery]'].join('\n'),
    'run.cjs': [
      "require('reflect-metadata')",
      "const main = require('nest-drizzle-paginate')",
      "const swagger = require('nest-drizzle-paginate/swagger')",
      "if (typeof main.paginate !== 'function' || typeof swagger.ApiPaginatedResponse !== 'function') throw new Error('missing exports')",
    ].join('\n'),
  })

  const withoutSwagger = consumer('without-swagger', base, {
    'check.ts': usage.join('\n'),
    'run.cjs': [
      "require('reflect-metadata')",
      "const { paginate, definePagination } = require('nest-drizzle-paginate')",
      "if (typeof paginate !== 'function' || typeof definePagination !== 'function') throw new Error('missing exports')",
    ].join('\n'),
    'run.mjs': [
      "import { paginate } from 'nest-drizzle-paginate'",
      "if (typeof paginate !== 'function') throw new Error('missing export')",
    ].join('\n'),
  })

  const flags = '--noEmit --strict --skipLibCheck --experimentalDecorators --target ES2022'
  for (const [resolution, module] of [['node10', 'commonjs'], ['nodenext', 'nodenext'], ['bundler', 'esnext']]) {
    check(`types with moduleResolution ${resolution}, swagger entry included`, () =>
      run(`node "${tsc}" ${flags} --module ${module} --moduleResolution ${resolution} check.ts`, withSwagger),
    )
  }
  check('both entries load with require()', () => run('node run.cjs', withSwagger))
  check('an install without @nestjs/swagger stays without it', () => {
    if (fs.existsSync(path.join(withoutSwagger, 'node_modules', '@nestjs', 'swagger'))) throw new Error('@nestjs/swagger was installed')
  })
  check('main entry types without @nestjs/swagger installed', () =>
    run(`node "${tsc}" ${flags} --module nodenext --moduleResolution nodenext check.ts`, withoutSwagger),
  )
  check('main entry loads without @nestjs/swagger, with require() and import', () => {
    run('node run.cjs', withoutSwagger)
    run('node run.mjs', withoutSwagger)
  })
  check('package contains only dist, src, README, LICENSE and package.json', () => {
    const files = JSON.parse(run('npm pack --dry-run --json', root))[0].files.map((f) => f.path)
    const unexpected = files.filter((f) => !/^(dist\/|src\/|README\.md$|LICENSE$|package\.json$)/.test(f))
    if (unexpected.length > 0) throw new Error(`unexpected files: ${unexpected.join(', ')}`)
  })
} finally {
  fs.rmSync(work, { recursive: true, force: true })
  fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true })
}

process.exit(failed ? 1 : 0)
