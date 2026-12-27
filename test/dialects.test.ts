import { PGlite } from '@electric-sql/pglite'
import { createClient } from '@libsql/client'
import Database from 'better-sqlite3'
import { asc, eq, sql } from 'drizzle-orm'
import { drizzle as drizzleSqlite } from 'drizzle-orm/better-sqlite3'
import { drizzle as drizzleLibsql } from 'drizzle-orm/libsql'
import { drizzle as drizzleMysql } from 'drizzle-orm/mysql2'
import { boolean as myBool, date as myDate, datetime, decimal, int as myInt, mysqlEnum, mysqlTable, timestamp as myTimestamp, varchar } from 'drizzle-orm/mysql-core'
import { boolean as pgBool, date as pgDate, integer as pgInt, numeric as pgNumeric, pgEnum, pgTable, text as pgText, timestamp as pgTimestamp } from 'drizzle-orm/pg-core'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { integer as sqInt, numeric as sqNumeric, sqliteTable, text as sqText } from 'drizzle-orm/sqlite-core'
import mysql from 'mysql2/promise'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { definePagination, paginate } from '../src'

const NAMES = ['Anna', 'anneke', 'Bram', 'Daan', '50%_off', 'Ann!e', 'Zoë']
const STATUSES = ['yes', 'no', 'maybe'] as const
const rows = NAMES.map((name, i) => ({
  id: i + 1,
  name,
  eventId: 1,
  status: i === 6 ? null : STATUSES[i % 3]!,
  vip: i < 2,
  price: i === 0 ? '12.50' : '10.00',
}))
const bornText = (id: number) => `2000-01-0${id}`
// Around the edges of 31 January, by id.
const SEEN = ['2026-01-30T23:59:59Z', '2026-01-31T00:00:00Z', '2026-01-31T12:00:00Z', '2026-01-31T23:59:59Z', '2026-02-01T00:00:00Z', '2026-02-10T08:00:00Z', '2026-03-01T08:00:00Z']
const seen = (id: number) => new Date(SEEN[id - 1]!)

const pgStatus = pgEnum('guest_status', STATUSES)
const pgGuests = pgTable('guests', {
  id: pgInt('id').primaryKey(),
  name: pgText('name').notNull(),
  eventId: pgInt('event_id').notNull(),
  status: pgStatus('status'),
  vip: pgBool('vip').notNull(),
  price: pgNumeric('price').notNull(),
  born: pgDate('born', { mode: 'date' }).notNull(),
  seen: pgTimestamp('seen').notNull(),
  seen2: pgTimestamp('seen2', { withTimezone: true, mode: 'string' }).notNull(),
})
const sqGuests = sqliteTable('guests', {
  id: sqInt('id').primaryKey(),
  name: sqText('name').notNull(),
  eventId: sqInt('event_id').notNull(),
  status: sqText('status', { enum: STATUSES }),
  vip: sqInt('vip', { mode: 'boolean' }).notNull(),
  price: sqNumeric('price').notNull(),
  born: sqText('born').notNull(),
  seen: sqInt('seen', { mode: 'timestamp' }).notNull(),
  seen2: sqInt('seen2', { mode: 'timestamp_ms' }).notNull(),
})
const myGuests = mysqlTable('guests', {
  id: myInt('id').primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  eventId: myInt('event_id').notNull(),
  status: mysqlEnum('status', STATUSES),
  vip: myBool('vip').notNull(),
  price: decimal('price', { precision: 10, scale: 2 }).notNull(),
  born: myDate('born').notNull(),
  seen: datetime('seen').notNull(),
  seen2: myTimestamp('seen2', { mode: 'string' }).notNull(),
})

const SQLITE_SCHEMA = `create table guests (id integer primary key, name text not null, event_id integer not null,
  status text, vip integer not null, price numeric not null, born text not null, seen integer not null, seen2 integer not null)`
const sqliteRows = rows.map((row) => ({ ...row, born: bornText(row.id), seen: seen(row.id), seen2: seen(row.id) }))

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
      await client.exec(`create type guest_status as enum ('yes', 'no', 'maybe');
        create table guests (id int primary key, name text not null, event_id int not null,
          status guest_status, vip boolean not null, price numeric not null, born date not null,
          seen timestamp not null, seen2 timestamptz not null)`)
      const db = drizzlePglite(client)
      await db.insert(pgGuests).values(rows.map((row) => ({ ...row, born: new Date(bornText(row.id)), seen: seen(row.id), seen2: SEEN[row.id - 1]! })))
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
      db.insert(sqGuests).values(sqliteRows).run()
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
      await db.insert(sqGuests).values(sqliteRows)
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
      await pool.query(`create table guests (id int primary key, name varchar(100) not null, event_id int not null,
        status enum('yes', 'no', 'maybe'), vip boolean not null, price decimal(10, 2) not null, born date not null,
        seen datetime not null, seen2 timestamp not null)`)
      const db = drizzleMysql(pool)
      await db.insert(myGuests).values(
        rows.map((row) => ({
          ...row,
          born: sql`${bornText(row.id)}`,
          seen: seen(row.id),
          seen2: SEEN[row.id - 1]!.replace('T', ' ').replace('Z', ''),
        })),
      )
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

    const run = (params: Record<string, string | string[]>) => {
      const { db, t } = ctx!
      const config = definePagination({
        sortable: { name: t.name, id: t.id },
        defaultSort: ['id', 'asc'],
        tieBreakers: [asc(t.id)],
        searchable: [t.name],
        filterable: {
          id: t.id,
          name: t.name,
          status: t.status,
          statusText: sql`case when ${t.status} is null then 'pending' else 'answered' end`,
          vip: t.vip,
          price: t.price,
          born: t.born,
          seen: t.seen,
          seen2: t.seen2,
        },
      })
      return paginate(db, params, {
        ...config,
        where: eq(t.eventId, 1),
        query: (where) => db.select({ id: t.id, name: t.name }).from(t).where(where),
      }) as Promise<{ data: { id: number; name: string }[]; total: number; totalPages: number }>
    }
    const names = async (params: Record<string, string | string[]>) => (await run(params)).data.map((row) => row.name)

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

    it.each([
      ['a number', { 'filter.id': '3' }, ['Bram']],
      ['text', { 'filter.name': 'Ann!e' }, ['Ann!e']],
      ['text with % as plain text', { 'filter.name': '%' }, []],
      ['an enum', { 'filter.status': 'yes' }, ['Anna', 'Daan']],
      ['any of several values', { 'filter.status': ['yes', 'no'] }, ['Anna', 'anneke', 'Daan', '50%_off']],
      ['a boolean', { 'filter.vip': 'true' }, ['Anna', 'anneke']],
      ['a decimal', { 'filter.price': '12.5' }, ['Anna']],
      ['a date', { 'filter.born': '2000-01-04' }, ['Daan']],
      ['any of several dates', { 'filter.born': ['2000-01-04', '2000-01-05'] }, ['Daan', '50%_off']],
      ['an expression', { 'filter.statusText': 'pending' }, ['Zoë']],
      ['two filters and a search', { 'filter.status': ['yes', 'no'], 'filter.vip': 'false', search: 'a' }, ['Daan']],
    ])('filters on %s', async (_, params, expected) => {
      const page = await run(params)
      expect(page.data.map((row) => row.name)).toEqual(expected)
      expect(page.total).toBe(expected.length)
    })

    const ids = async (params: Record<string, string>) => (await run(params)).data.map((row) => row.id)

    it.each([
      ['whole numbers', { 'filter.id.gte': '3', 'filter.id.lt': '6' }, [3, 4, 5]],
      ['whole numbers, without the bound itself', { 'filter.id.gt': '3', 'filter.id.lte': '6' }, [4, 5, 6]],
      // As text, '9' would be more than '12.50'.
      ['decimals', { 'filter.price.gt': '9', 'filter.price.lt': '12.5' }, [2, 3, 4, 5, 6, 7]],
      ['a range and a value', { 'filter.id.lte': '4', 'filter.status': 'yes' }, [1, 4]],
      ['a range that is the wrong way around', { 'filter.id.gte': '5', 'filter.id.lte': '2' }, []],
    ])('filters on a range of %s', async (_, params, expected) => {
      expect(await ids(params)).toEqual(expected)
    })

    // SQLite has no date type: there born is a text column.
    it.skipIf(c.dialect.startsWith('sqlite'))('filters on a range of dates', async () => {
      expect(await ids({ 'filter.born.gte': '2000-01-02', 'filter.born.lte': '2000-01-04' })).toEqual([2, 3, 4])
      expect(await ids({ 'filter.born.gt': '2000-01-02', 'filter.born.lt': '2000-01-04' })).toEqual([3])
    })

    describe.each(['seen', 'seen2'])('a range of times in %s', (key) => {
      it.each([
        ['gte', '2026-01-31', [2, 3, 4, 5, 6, 7]],
        ['gt', '2026-01-31', [5, 6, 7]],
        ['lte', '2026-01-31', [1, 2, 3, 4]],
        ['lt', '2026-01-31', [1]],
        ['gte', '2026-01-31T12:00:00Z', [3, 4, 5, 6, 7]],
        ['gt', '2026-01-31T12:00:00Z', [4, 5, 6, 7]],
        ['lte', '2026-01-31T12:00Z', [1, 2, 3]],
        ['lt', '2026-01-31T12:00Z', [1, 2]],
        ['lte', '2026-01-31T14:00:00+02:00', [1, 2, 3]],
        // Between two whole seconds, for columns that store whole seconds.
        ['gte', '2026-01-31T12:00:00.500Z', [4, 5, 6, 7]],
        ['lt', '2026-01-31T12:00:00.500Z', [1, 2, 3]],
        ['lte', '9999-12-31', [1, 2, 3, 4, 5, 6, 7]],
        ['gt', '9999-12-31', []],
        ['gte', '0001-01-01', [1, 2, 3, 4, 5, 6, 7]],
      ])('%s %s', async (operator, value, expected) => {
        expect(await ids({ [`filter.${key}.${operator}`]: value })).toEqual(expected)
      })
    })

    it.skipIf(!c.unicodeLower)('folds non-ASCII letters', async () => {
      expect(await names({ search: 'ZOË' })).toEqual(['Zoë'])
    })
  })
}
