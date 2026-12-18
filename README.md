# nest-drizzle-paginate

Pagination, sorting and search for NestJS with Drizzle ORM. One call per list endpoint.

Without it, every list endpoint does the same thing by hand: parse `page` and `limit`, work out the offset, write the same `where` and joins twice (once for the data, once for the count), map which columns you can sort on, and build the response. And it's easy to forget a maximum on `limit`, or to turn `?page=abc` into a 500.

```sh
npm install nest-drizzle-paginate
```

```ts
import { definePagination, paginate, type PaginateParams } from 'nest-drizzle-paginate'

const guestPagination = definePagination({
  sortable: {
    lastName: guests.lastName,
    createdAt: guests.createdAt,
    rsvpStatus: sql`coalesce(${rsvps.status}, 'pending')`,
  },
  defaultSort: ['lastName', 'asc'],
  tieBreakers: [asc(guests.lastName), asc(guests.firstName)],
  searchable: [guests.firstName, guests.lastName],
  maxLimit: 100,
})

@Get(':eventId/guests')
list(@Param('eventId') eventId: number, @Query() query: PaginateParams) {
  return paginate(this.db, query, {
    ...guestPagination,
    where: eq(guests.eventId, eventId),
    query: (where) =>
      this.db
        .select({ id: guests.id, firstName: guests.firstName, lastName: guests.lastName, rsvpStatus: rsvps.status })
        .from(guests)
        .leftJoin(rsvps, eq(rsvps.guestId, guests.id))
        .where(where),
  })
}
```

`GET /events/1/guests?page=2&limit=20&sortBy=rsvpStatus&sortOrder=desc&search=an` returns:

```json
{ "data": [...], "total": 87, "page": 2, "limit": 20, "totalPages": 5 }
```

`data` is typed from your `select`, or from `map` if you pass one.

## What it does

- **Checks the query.** `page` and `limit` must be whole numbers of 1 or more, `limit` is capped at `maxLimit`, and `sortBy` must be one of your `sortable` keys. Anything else is a 400 that says what's wrong.
- **Counts the same query.** The count wraps your own query as a subquery, joins and all, so `total` always matches the rows you get back.
- **Sorts on anything.** A column or a SQL expression, plus tie-breakers so rows with the same value keep a stable order across pages.
- **Searches safely.** `search` becomes `ilike` on each `searchable` column, with `%` and `_` treated as plain text.

`query` is a function, not a query, because Drizzle changes a query in place when you add `limit` or `orderBy`. The package calls it twice: once for the page, once for the count.

## Swagger

```ts
import { ApiPaginatedResponse, ApiPaginationQuery } from 'nest-drizzle-paginate/swagger'

@Get()
@ApiPaginationQuery(guestPagination)
@ApiPaginatedResponse(GuestDto)
list(...) {}
```

`ApiPaginationQuery` documents `page`, `limit` (with its maximum), `sortBy` (with the allowed values), `sortOrder` and `search`. `@nestjs/swagger` is only needed if you use these.

## Options

| | |
|---|---|
| `query(where)` | Builds your select. Put `where` on it; leave out `orderBy`, `limit` and `offset`. |
| `where` | Your own filters. Combined with the search. |
| `sortable` | Keys you can sort on, each a column or SQL expression. |
| `defaultSort` | `[key, 'asc' \| 'desc']`, used when there's no `sortBy`. |
| `tieBreakers` | Extra `orderBy` after the main sort. |
| `searchable` | Columns matched with `ilike` when there's a `search`. |
| `map(row)` | Turns each row into what you return. |
| `defaultLimit`, `maxLimit` | Default 20 and 100. |

Postgres only for now. Needs `drizzle-orm` 0.44 or newer and NestJS 11 or 12.

## License

MIT
