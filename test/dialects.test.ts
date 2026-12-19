import { PGlite } from '@electric-sql/pglite'
import { createClient } from '@libsql/client'
import Database from 'better-sqlite3'
import { asc, eq } from 'drizzle-orm'
import { drizzle as drizzleSqlite } from 'drizzle-orm/better-sqlite3'
import { drizzle as drizzleLibsql } from 'drizzle-orm/libsql'
import { drizzle as drizzleMysql } from 'drizzle-orm/mysql2'
import { int as myInt, mysqlTable, varchar } from 'drizzle-orm/mysql-core'
import { integer as pgInt, pgTable, text as pgText } from 'drizzle-orm/pg-core'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { integer as sqInt, sqliteTable, text as sqText } from 'drizzle-orm/sqlite-core'
import mysql from 'mysql2/promise'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { definePagination, paginate } from '../src'

const NAMES = ['Anna', 'anneke', 'Bram', 'Daan', '50%_off', 'Ann!e', 'Zoë']
const rows = NAMES.map((name, i) => ({ id: i + 1, name, eventId: 1 }))

const pgGuests = pgTable('guests', { id: pgInt('id').primaryKey(), name: pgText('name').notNull(), eventId: pgInt('event_id').notNull() })
const sqGuests = sqliteTable('guests', { id: sqInt('id').primaryKey(), name: sqText('name').notNull(), eventId: sqInt('event_id').notNull() })
const myGuests = mysqlTable('guests', { id: myInt('id').primaryKey(), name: varchar('name', { length: 100 }).notNull(), eventId: myInt('event_id').notNull() })

const SQLITE_SCHEMA = 'create table guests (id integer primary key, name text not null, event_id integer not null)'

interface Case {
  dialect: string
  skip?: boolean
  /** SQLite's lower() only folds ASCII, so 'ZOË' does not find 'Zoë' there. */
  unicodeLower: boolean
  setup: () => Promise<{ db: any; t: typeof pgGuests | typeof sqGuests | typeof myGuests; close: () => Promise<void> }>
}

const cases: Case[] = [
  {
    dialect: 'postgres (pglite)',
    unicodeLower: true,
    setup: async () => {
      const client = new PGlite()
      await client.exec('create table guests (id int primary key, name text not null, event_id int not null)')
      const db = drizzlePglite(client)
      await db.insert(pgGuests).values(rows)
      return { db, t: pgGuests, close: () => client.close() }
    },
  },
  {
    dialect: 'sqlite (better-sqlite3)',
    unicodeLower: false,
    setup: async () => {
      const client = new Database(':memory:')
      client.exec(SQLITE_SCHEMA)
      const db = drizzleSqlite(client)
      db.insert(sqGuests).values(rows).run()
      return { db, t: sqGuests, close: async () => void client.close() }
    },
  },
  {
    dialect: 'sqlite (libsql)',
    unicodeLower: false,
    setup: async () => {
      const client = createClient({ url: ':memory:' })
      await client.execute(SQLITE_SCHEMA)
      const db = drizzleLibsql(client)
      await db.insert(sqGuests).values(rows)
      return { db, t: sqGuests, close: async () => client.close() }
    },
  },
  {
    // Runs only when MYSQL_URL is set, as in CI, so `npm test` works without a MySQL server.
    dialect: 'mysql (mysql2)',
    skip: !process.env.MYSQL_URL,
    unicodeLower: true,
    setup: async () => {
      const pool = mysql.createPool(process.env.MYSQL_URL!)
      await pool.query('drop table if exists guests')
      await pool.query('create table guests (id int primary key, name varchar(100) not null, event_id int not null)')
      const db = drizzleMysql(pool)
      await db.insert(myGuests).values(rows)
      return {
        db,
        t: myGuests,
        close: async () => {
          await pool.query('drop table if exists guests')
          await pool.end()
        },
      }
    },
  },
]

for (const c of cases) {
  describe.skipIf(c.skip)(c.dialect, () => {
    let ctx: Awaited<ReturnType<Case['setup']>> | undefined
    beforeAll(async () => {
      ctx = await c.setup()
    })
    afterAll(async () => {
      await ctx?.close()
    })

    const run = (params: Record<string, string>) => {
      const { db, t } = ctx!
      const config = definePagination({
        sortable: { name: t.name, id: t.id },
        defaultSort: ['id', 'asc'],
        tieBreakers: [asc(t.id)],
        searchable: [t.name],
      })
      return paginate(db, params, {
        ...config,
        where: eq(t.eventId, 1),
        query: (where) => db.select({ id: t.id, name: t.name }).from(t).where(where),
      }) as Promise<{ data: { id: number; name: string }[]; total: number; totalPages: number }>
    }
    const names = async (params: Record<string, string>) => (await run(params)).data.map((row) => row.name)

    it('pages and counts', async () => {
      const page = await run({ page: '2', limit: '3' })
      expect(page.total).toBe(7)
      expect(page.totalPages).toBe(3)
      expect(page.data.map((row) => row.id)).toEqual([4, 5, 6])
    })

    it('searches case-insensitively and counts the matches', async () => {
      const page = await run({ search: 'ANN' })
      expect(page.data.map((row) => row.name).sort()).toEqual(['Ann!e', 'Anna', 'anneke'])
      expect(page.total).toBe(3)
    })

    it('treats % and _ as plain text', async () => {
      expect(await names({ search: '%' })).toEqual(['50%_off'])
      expect(await names({ search: '_' })).toEqual(['50%_off'])
    })

    it('treats the escape character as plain text', async () => {
      expect(await names({ search: 'n!e' })).toEqual(['Ann!e'])
      expect(await names({ search: '!' })).toEqual(['Ann!e'])
    })

    it('sorts desc', async () => {
      const page = await run({ sortBy: 'id', sortOrder: 'desc', limit: '2' })
      expect(page.data.map((row) => row.id)).toEqual([7, 6])
    })

    it.skipIf(!c.unicodeLower)('folds non-ASCII letters', async () => {
      expect(await names({ search: 'ZOË' })).toEqual(['Zoë'])
    })
  })
}
