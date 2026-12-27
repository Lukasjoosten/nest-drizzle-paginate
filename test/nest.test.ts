import 'reflect-metadata'
import { Controller, Get, Query, type INestApplication } from '@nestjs/common'
import { ApiProperty, DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { Test } from '@nestjs/testing'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { definePagination, paginate, type PaginateParams } from '../src'
import { ApiPaginatedResponse, ApiPaginationQuery } from '../src/swagger'
import { createDb, guests, type Db } from './db'

class GuestDto {
  @ApiProperty() id!: number
  @ApiProperty() firstName!: string
  @ApiProperty() lastName!: string
}

const guestPagination = definePagination({
  sortable: { lastName: guests.lastName, firstName: guests.firstName },
  defaultSort: ['lastName', 'asc'],
  searchable: [guests.firstName, guests.lastName],
  filterable: { group: guests.group, id: guests.id, invitedAt: guests.invitedAt },
  maxLimit: 50,
})

let db: Db

@Controller('events/1/guests')
class GuestsController {
  @Get()
  @ApiPaginationQuery(guestPagination)
  @ApiPaginatedResponse(GuestDto)
  list(@Query() query: PaginateParams) {
    return paginate(db, query, {
      ...guestPagination,
      where: eq(guests.eventId, 1),
      query: (where) =>
        db
          .select({ id: guests.id, firstName: guests.firstName, lastName: guests.lastName })
          .from(guests)
          .where(where),
    })
  }
}

let app: INestApplication
let base: string

beforeAll(async () => {
  db = await createDb()
  const moduleRef = await Test.createTestingModule({ controllers: [GuestsController] }).compile()
  app = moduleRef.createNestApplication({ logger: false })
  await app.listen(0)
  base = await app.getUrl()
})

afterAll(async () => {
  await app.close()
})

const get = async (path: string) => {
  const res = await fetch(`${base.replace('[::1]', 'localhost')}${path}`)
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

describe('through a Nest controller', () => {
  it('pages, sorts and searches from the query string', async () => {
    const { status, body } = await get('/events/1/guests?page=1&limit=2&sortBy=firstName&sortOrder=desc&search=a')
    expect(status).toBe(200)
    expect(body).toEqual({
      data: [
        { id: 11, firstName: 'Kato', lastName: '100% Vlaams' },
        { id: 10, firstName: 'Jonas', lastName: 'De Smet' },
      ],
      total: 9,
      page: 1,
      limit: 2,
      totalPages: 5,
    })
  })

  it('filters from the query string, repeated for any of several values', async () => {
    const one = await get('/events/1/guests?filter.group=Work')
    expect(one.body).toMatchObject({ total: 3 })
    const two = await get('/events/1/guests?filter.group=Work&filter.group=Family')
    expect(two.body).toMatchObject({ total: 6 })
    const bad = await get('/events/1/guests?filter.id=abc')
    expect(bad).toMatchObject({ status: 400, body: { message: 'filter.id must be a whole number in range' } })
  })

  it('filters on a range from the query string', async () => {
    const days = await get('/events/1/guests?filter.invitedAt.gte=2026-06-02&filter.invitedAt.lte=2026-06-05')
    expect(days.body).toMatchObject({ total: 3 })
    const time = await get(`/events/1/guests?filter.invitedAt.lt=${encodeURIComponent('2026-06-03T02:00:00+02:00')}`)
    expect(time.body).toMatchObject({ total: 1 })
    const twice = await get('/events/1/guests?filter.id.gte=1&filter.id.gte=2')
    expect(twice).toMatchObject({ status: 400, body: { message: 'filter.id.gte can only be given once' } })
  })

  it('answers a bad parameter with a 400 that says what is wrong', async () => {
    const { status, body } = await get('/events/1/guests?page=abc')
    expect(status).toBe(400)
    expect(body).toMatchObject({ statusCode: 400, message: 'page must be a whole number of 1 or more' })
  })

  it.each(['page=1&page=2', 'limit=5&limit=6', 'sortBy=lastName&sortBy=firstName', 'sortOrder=asc&sortOrder=desc', 'search=a&search=b'])(
    'answers a repeated parameter with a 400: ?%s',
    async (query) => {
      const { status, body } = await get(`/events/1/guests?${query}`)
      expect(status).toBe(400)
      expect(body).toMatchObject({ message: `${query.split('=')[0]} can only be given once` })
    },
  )

  it('documents the query and the response in OpenAPI', () => {
    const document = SwaggerModule.createDocument(app, new DocumentBuilder().build())
    const operation = document.paths['/events/1/guests']!.get!

    const params = Object.fromEntries((operation.parameters as { name: string; schema: object }[]).map((p) => [p.name, p.schema]))
    const ranges = (key: string) => ['gt', 'gte', 'lt', 'lte'].map((operator) => `filter.${key}.${operator}`)
    expect(Object.keys(params).sort()).toEqual(
      ['filter.group', 'filter.id', ...ranges('id'), ...ranges('invitedAt'), 'limit', 'page', 'search', 'sortBy', 'sortOrder'],
    )
    expect(params['filter.id.gte']).toEqual({ type: 'integer' })
    expect(params['filter.id']).toEqual({ type: 'array', items: { type: 'integer' } })
    expect(params.limit).toMatchObject({ maximum: 50, default: 20 })
    expect(params.sortBy).toMatchObject({ enum: ['lastName', 'firstName'] })

    const schema = (operation.responses['200'] as { content: Record<string, { schema: any }> }).content['application/json']!.schema
    expect(schema.properties.data).toEqual({ type: 'array', items: { $ref: '#/components/schemas/GuestDto' } })
    expect(schema.required).toEqual(['data', 'total', 'page', 'limit', 'totalPages'])
    expect(document.components?.schemas?.GuestDto).toBeDefined()
  })
})
