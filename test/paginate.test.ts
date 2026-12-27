import { BadRequestException } from '@nestjs/common'
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { beforeAll, describe, expect, expectTypeOf, it } from 'vitest'
import { definePagination, paginate, type Paginated } from '../src'
import { createDb, guests, rsvps, tokens, type Db } from './db'

let db: Db
beforeAll(async () => {
  db = await createDb()
})

const guestPagination = definePagination({
  sortable: {
    lastName: guests.lastName,
    firstName: guests.firstName,
    group: guests.group,
    rsvpStatus: sql`coalesce(${rsvps.status}, 'zzz')`,
    invited: sql`(${guests.invitedAt} is not null)`,
  },
  defaultSort: ['lastName', 'asc'],
  tieBreakers: [asc(guests.lastName), asc(guests.firstName)],
  searchable: [guests.firstName, guests.lastName],
  defaultLimit: 5,
  maxLimit: 8,
})

function guestList(params: Parameters<typeof paginate>[1], eventId = 1) {
  return paginate(db, params, {
    ...guestPagination,
    where: eq(guests.eventId, eventId),
    query: (where) =>
      db
        .select({
          id: guests.id,
          firstName: guests.firstName,
          lastName: guests.lastName,
          group: guests.group,
          rsvpStatus: rsvps.status,
        })
        .from(guests)
        .leftJoin(rsvps, eq(rsvps.guestId, guests.id))
        .where(where),
  })
}

describe('pages', () => {
  it('returns the first page with the default limit and sort', async () => {
    const page = await guestList({})
    expect(page).toMatchObject({ total: 11, page: 1, limit: 5, totalPages: 3 })
    expect(page.data.map((g) => g.lastName)).toEqual(['100% Vlaams', 'Claes', 'De Smet', 'Goossens', 'Jacobs'])
  })

  it('reads page and limit from query strings', async () => {
    const page = await guestList({ page: '3', limit: '5' })
    expect(page.page).toBe(3)
    expect(page.data.map((g) => g.lastName)).toEqual(['Wouters'])
  })

  it('caps the limit at maxLimit', async () => {
    const page = await guestList({ limit: '1000000' })
    expect(page.limit).toBe(8)
    expect(page.data).toHaveLength(8)
    expect(page.totalPages).toBe(2)
  })

  it('returns an empty page past the end', async () => {
    const page = await guestList({ page: 9 })
    expect(page.data).toEqual([])
    expect(page.total).toBe(11)
  })

  it('reports zero pages for an empty result', async () => {
    const page = await guestList({}, 99)
    expect(page).toEqual({ data: [], total: 0, page: 1, limit: 5, totalPages: 0 })
  })
})

describe('rejected params', () => {
  it.each([
    [{ page: 'abc' }, 'page must be a whole number of 1 or more'],
    [{ page: '0' }, 'page must be a whole number of 1 or more'],
    [{ page: '1.5' }, 'page must be a whole number of 1 or more'],
    [{ limit: '-3' }, 'limit must be a whole number of 1 or more'],
    [{ sortBy: 'password' }, 'sortBy must be one of: lastName, firstName, group, rsvpStatus, invited'],
    [{ sortOrder: 'sideways' }, 'sortOrder must be asc or desc'],
    [{ search: 'x'.repeat(201) }, 'search can be at most 200 characters'],
    [{ search: 'a\0b' }, "search can't contain a NUL character"],
  ])('%j', async (params, message) => {
    const result = guestList(params)
    await expect(result).rejects.toBeInstanceOf(BadRequestException)
    await expect(result).rejects.toThrow(message)
  })

  // Query parsers give an array for ?page=1&page=2 and can give an object for ?page[a]=1.
  it.each(['page', 'limit', 'sortBy', 'sortOrder', 'search'])('%s given twice or as an object', async (name) => {
    const twice = guestList({ [name]: ['1', '2'] })
    await expect(twice).rejects.toBeInstanceOf(BadRequestException)
    await expect(twice).rejects.toThrow(`${name} can only be given once`)
    const nested = guestList({ [name]: { a: '1' } })
    await expect(nested).rejects.toBeInstanceOf(BadRequestException)
    await expect(nested).rejects.toThrow(`${name} must be a single value`)
  })
})

describe('sorting', () => {
  it('sorts on a computed expression, with tie-breakers for equal values', async () => {
    const page = await guestList({ sortBy: 'rsvpStatus', limit: 4 })
    expect(page.data.map((g) => [g.rsvpStatus, g.lastName])).toEqual([
      ['no', 'Janssens'],
      ['yes', 'Mertens'],
      ['yes', 'Peeters'],
      [null, '100% Vlaams'],
    ])
  })

  it('sorts descending, case-insensitive', async () => {
    const page = await guestList({ sortBy: 'firstName', sortOrder: 'DESC', limit: 2 })
    expect(page.data.map((g) => g.firstName)).toEqual(['Kato', 'Jonas'])
  })

  it('keeps nulls and groups in a stable order when sorting on a nullable column', async () => {
    const first = await guestList({ sortBy: 'group', limit: 8 })
    const again = await guestList({ sortBy: 'group', limit: 8 })
    expect(first.data).toEqual(again.data)
    expect(first.data.slice(0, 3).map((g) => g.lastName)).toEqual(['Maes', 'Peeters', 'Wouters'])
  })
})

describe('search', () => {
  it('matches any searchable column and combines with the base filter', async () => {
    const page = await guestList({ search: 'an' })
    expect(page.data.map((g) => g.firstName).sort()).toEqual(['Anna', 'Bram', 'Hanne'])
    expect(page.total).toBe(3)
  })

  it('treats % and _ in the search as plain text', async () => {
    const page = await guestList({ search: '%' })
    expect(page.data.map((g) => g.lastName)).toEqual(['100% Vlaams'])
  })

  it('ignores a blank search', async () => {
    const page = await guestList({ search: '   ' })
    expect(page.total).toBe(11)
  })
})

describe('count', () => {
  it('counts the rows the query returns, also when a join repeats a guest', async () => {
    const page = await paginate(db, { limit: 20 }, {
      sortable: { lastName: guests.lastName },
      defaultSort: ['lastName', 'asc'],
      tieBreakers: [asc(tokens.token)],
      where: and(eq(guests.eventId, 1), isNull(rsvps.id)),
      query: (where) =>
        db
          .select({ id: guests.id, lastName: guests.lastName, token: tokens.token })
          .from(guests)
          .leftJoin(rsvps, eq(rsvps.guestId, guests.id))
          .leftJoin(tokens, eq(tokens.guestId, guests.id))
          .where(where),
    })
    expect(page.total).toBe(page.data.length)
    expect(page.total).toBe(8)
  })
})

describe('types', () => {
  it('infers the row type from the query', async () => {
    const page = await guestList({})
    expectTypeOf(page).toEqualTypeOf<
      Paginated<{ id: number; firstName: string; lastName: string; group: string | null; rsvpStatus: string | null }>
    >()
  })

  it('uses the return type of map', async () => {
    const page = await paginate(db, {}, {
      ...guestPagination,
      query: (where) =>
        db.select({ firstName: guests.firstName, rsvpStatus: rsvps.status }).from(guests)
          .leftJoin(rsvps, eq(rsvps.guestId, guests.id)).where(where),
      map: (row) => ({ name: row.firstName, status: row.rsvpStatus ?? 'pending' }),
    })
    expectTypeOf(page.data).toEqualTypeOf<{ name: string; status: string }[]>()
    expect(page.data[0]).toEqual({ name: 'Kato', status: 'pending' })
  })

  it('only accepts a defaultSort that is sortable', () => {
    paginate(db, {}, {
      sortable: { lastName: guests.lastName },
      // @ts-expect-error firstName is not in sortable
      defaultSort: ['firstName', 'asc'],
      query: (where) => db.select().from(guests).where(where),
    }).catch(() => {})
  })
})
