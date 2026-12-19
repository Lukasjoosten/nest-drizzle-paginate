import { asc } from 'drizzle-orm'
import { drizzle as drizzleSqlite } from 'drizzle-orm/better-sqlite3'
import { drizzle as drizzleLibsql } from 'drizzle-orm/libsql'
import { drizzle as drizzleMysql } from 'drizzle-orm/mysql2'
import { int, mysqlTable, varchar } from 'drizzle-orm/mysql-core'
import { integer as pgInt, pgTable, text as pgText } from 'drizzle-orm/pg-core'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { integer as sqInt, sqliteTable, text as sqText } from 'drizzle-orm/sqlite-core'
import { describe, expectTypeOf, it } from 'vitest'
import { definePagination, paginate, type Paginated } from '../src'

const pgItems = pgTable('items', { id: pgInt('id').primaryKey(), name: pgText('name').notNull() })
const myItems = mysqlTable('items', { id: int('id').primaryKey(), name: varchar('name', { length: 50 }).notNull() })
const sqItems = sqliteTable('items', { id: sqInt('id').primaryKey(), name: sqText('name').notNull() })

// Never called: this only has to compile. The runtime behaviour is in dialects.test.ts.
function typeChecks() {
  const pg = drizzlePglite.mock()
  expectTypeOf(
    paginate(pg, {}, {
      ...definePagination({ sortable: { name: pgItems.name }, defaultSort: ['name', 'asc'], searchable: [pgItems.name] }),
      query: (where) => pg.select({ id: pgItems.id, name: pgItems.name }).from(pgItems).where(where),
    }),
  ).resolves.toEqualTypeOf<Paginated<{ id: number; name: string }>>()

  const my = drizzleMysql.mock()
  expectTypeOf(
    paginate(my, {}, {
      ...definePagination({ sortable: { name: myItems.name }, defaultSort: ['name', 'asc'], searchable: [myItems.name] }),
      query: (where) => my.select({ id: myItems.id, name: myItems.name }).from(myItems).where(where),
    }),
  ).resolves.toEqualTypeOf<Paginated<{ id: number; name: string }>>()

  const sqConfig = definePagination({
    sortable: { name: sqItems.name },
    defaultSort: ['name', 'asc'],
    tieBreakers: [asc(sqItems.id)],
    searchable: [sqItems.name],
  })

  const sqlite = drizzleSqlite.mock()
  expectTypeOf(
    paginate(sqlite, {}, {
      ...sqConfig,
      query: (where) => sqlite.select({ id: sqItems.id, name: sqItems.name }).from(sqItems).where(where),
      map: (row) => row.name.toUpperCase(),
    }),
  ).resolves.toEqualTypeOf<Paginated<string>>()

  const libsql = drizzleLibsql.mock()
  expectTypeOf(
    paginate(libsql, {}, {
      ...sqConfig,
      query: (where) => libsql.select({ id: sqItems.id, name: sqItems.name }).from(sqItems).where(where),
    }),
  ).resolves.toEqualTypeOf<Paginated<{ id: number; name: string }>>()

  // @ts-expect-error defaultSort must be one of the sortable keys
  definePagination({ sortable: { name: myItems.name }, defaultSort: ['id', 'asc'] })
}

describe('types', () => {
  it('accepts a Postgres, MySQL, SQLite and libSQL database', () => {
    expectTypeOf(typeChecks).toBeFunction()
  })
})
