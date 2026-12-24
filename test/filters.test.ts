import { BadRequestException } from '@nestjs/common'
import { PGlite } from '@electric-sql/pglite'
import { sql } from 'drizzle-orm'
import { bigint, boolean, date, integer, jsonb, numeric, pgEnum, pgTable, real, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { definePagination, paginate, type PaginateParams } from '../src'

const kind = pgEnum('kind', ['a', 'b'])
const items = pgTable('items', {
  id: integer('id').primaryKey(),
  small: smallint('small'),
  big: bigint('big', { mode: 'bigint' }),
  big53: bigint('big53', { mode: 'number' }),
  price: numeric('price'),
  ratio: real('ratio'),
  active: boolean('active'),
  day: date('day'),
  key: uuid('key'),
  kind: kind('kind'),
  name: text('name'),
  meta: jsonb('meta'),
  createdAt: timestamp('created_at'),
})

const KEY = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const client = new PGlite()
const db = drizzle(client)

beforeAll(async () => {
  await client.exec(`create type kind as enum ('a', 'b');
    create table items (id int primary key, small smallint, big bigint, big53 bigint, price numeric, ratio real, active boolean,
      day date, key uuid, kind kind, name text, meta jsonb, created_at timestamp)`)
  await db.insert(items).values([
    { id: 1, small: -5, big: 9007199254740993n, big53: 7, price: '1.10', ratio: 0.5, active: true, day: '2026-02-28', key: KEY, kind: 'a', name: 'De Smet, Jan' },
    { id: 2, kind: 'b', name: 'x' },
  ])
})
afterAll(() => client.close())

const { id, small, big, big53, price, ratio, active, day, key, kind: kindColumn, name } = items
const config = definePagination({
  sortable: { id },
  defaultSort: ['id', 'asc'],
  filterable: { id, small, big, big53, price, ratio, active, day, key, kind: kindColumn, name },
})
const list = (params: Parameters<typeof paginate>[1]) =>
  paginate(db, params, { ...config, query: (where) => db.select({ id }).from(items).where(where) })
const ids = async (params: Parameters<typeof paginate>[1]) => (await list(params)).data.map((row) => row.id)

describe('filter values', () => {
  it.each([
    ['small', '-5'],
    ['big', '9007199254740993'],
    ['big53', '7'],
    ['price', '1.1'],
    ['ratio', '0.5'],
    ['active', 'true'],
    ['day', '2026-02-28'],
    ['key', KEY.toUpperCase()],
    ['kind', 'a'],
    ['name', 'De Smet, Jan'],
  ])('matches %s=%s', async (field, value) => {
    expect(await ids({ [`filter.${field}`]: value })).toEqual([1])
  })

  it('ignores an empty value', async () => {
    expect(await ids({ 'filter.kind': '' })).toEqual([1, 2])
    expect(await ids({ 'filter.kind': ['', 'b'] })).toEqual([2])
  })
})

// Each of these is an error in Postgres, so without a check it would be a 500.
describe('rejected filters', () => {
  it.each([
    ['id', 'abc', 'a whole number in range'],
    ['id', '1.5', 'a whole number in range'],
    ['id', '2147483648', 'a whole number in range'],
    ['small', '32768', 'a whole number in range'],
    ['big', '9223372036854775808', 'a whole number in range'],
    ['big53', '9007199254740993', 'a whole number in range'],
    ['price', '1,5', 'a number'],
    ['ratio', 'Infinity', 'a number'],
    ['active', 'yes', 'true or false'],
    ['day', '2026-02-30', 'a date like 2026-12-31'],
    ['day', '0000-01-01', 'a date like 2026-12-31'],
    ['key', '123', 'a UUID'],
    ['kind', 'c', 'one of: a, b'],
    ['name', 'a\0b', 'text'],
    ['id', ['1', 'abc'], 'a whole number in range'],
    ['name', { nested: 'x' }, 'text'],
  ])('%s=%j', async (field, value, expected) => {
    const result = list({ [`filter.${field}`]: value })
    await expect(result).rejects.toBeInstanceOf(BadRequestException)
    await expect(result).rejects.toThrow(`filter.${field} must be ${expected}`)
  })

  it.each(['filter.meta', 'filter.', 'filter.__proto__', 'filter.constructor'])('unknown filter %s', async (param) => {
    const result = list(JSON.parse(`{ "${param}": "x" }`))
    await expect(result).rejects.toBeInstanceOf(BadRequestException)
    await expect(result).rejects.toThrow('unknown filter, use one of: filter.id, filter.small')
  })
})

describe('config', () => {
  it('leaves filter.* params alone without filterable', async () => {
    const page = await paginate(db, { 'filter.anything': 'x' }, {
      sortable: { id },
      defaultSort: ['id', 'asc'],
      query: (where) => db.select({ id }).from(items).where(where),
    })
    expect(page.total).toBe(2)
  })

  it('refuses a column it cannot compare, when the config is defined', () => {
    const define = (field: typeof items.meta | typeof items.createdAt) =>
      definePagination({ sortable: { id }, defaultSort: ['id', 'asc'], filterable: { field } })
    expect(() => define(items.meta)).toThrow("filterable.field: can't filter on a jsonb column")
    expect(() => define(items.createdAt)).toThrow("filterable.field: can't filter on a timestamp column")
  })

  it('filters on an enum as text through an expression', async () => {
    const page = await paginate(db, { 'filter.kind': 'none' }, {
      sortable: { id },
      defaultSort: ['id', 'asc'],
      filterable: { kind: sql`coalesce(${kindColumn}::text, 'none')` },
      query: (where) => db.select({ id }).from(items).where(where),
    })
    expect(page.total).toBe(0)
  })

  it('still accepts params typed as a class', () => {
    class ListQuery implements PaginateParams {
      page?: string
    }
    return expect(ids(new ListQuery())).resolves.toEqual([1, 2])
  })
})
