# nest-drizzle-paginate

Pagination, sorting and search for NestJS with Drizzle ORM. One call per list endpoint.

Works with every Drizzle dialect: Postgres, MySQL and SQLite (including libSQL/Turso).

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
  filterable: { group: guests.group },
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
- **Searches safely.** `search` matches each `searchable` column case-insensitively (`lower(col) like …`), with `%` and `_` treated as plain text. The same on Postgres, MySQL and SQLite.
- **Filters on what you allow.** `?filter.group=Family` matches a `filterable` key exactly. Values are checked against the column's type, so a wrong one is a 400 and not a database error.

`query` is a function, not a query, because Drizzle changes a query in place when you add `limit` or `orderBy`. The package calls it twice: once for the page, once for the count.

## Filters

```ts
filterable: {
  group: guests.group,
  vip: guests.vip,
  rsvpStatus: sql`coalesce(${rsvps.status}, 'pending')`,
}
```

- `?filter.group=Family` keeps the rows where `group` is `Family`.
- `?filter.group=Family&filter.group=Work` keeps the rows where it's either one. Commas are part of the value.
- Different filters are combined with "and", also with `search` and your own `where`.
- An empty value (`?filter.group=`) is ignored. A key that isn't in `filterable` is a 400.

It works on text, enum, number, boolean, UUID and date columns. For anything else, such as a timestamp or JSON column, `definePagination` throws when your app starts. Pass a SQL expression instead. An expression is compared as text, so it has to give text: on Postgres, cast an enum or a number with `::text`.

If you validate the query with a DTO class and `whitelist: true`, declare the filters on it too (`@IsOptional() 'filter.group'?: string | string[]`), or Nest removes them before `paginate` sees them.

## Swagger

```ts
import { ApiPaginatedResponse, ApiPaginationQuery } from 'nest-drizzle-paginate/swagger'

@Get()
@ApiPaginationQuery(guestPagination)
@ApiPaginatedResponse(GuestDto)
list(...) {}
```

`ApiPaginationQuery` documents `page`, `limit` (with its maximum), `sortBy` (with the allowed values), `sortOrder`, `search` and each filter. `@nestjs/swagger` is only needed if you use these.

## Options

| | |
|---|---|
| `query(where)` | Builds your select. Put `where` on it; leave out `orderBy`, `limit` and `offset`. |
| `where` | Your own filters. Combined with the search. |
| `sortable` | Keys you can sort on, each a column or SQL expression. |
| `defaultSort` | `[key, 'asc' \| 'desc']`, used when there's no `sortBy`. |
| `tieBreakers` | Extra `orderBy` after the main sort. |
| `searchable` | Columns matched case-insensitively when there's a `search`. |
| `filterable` | Keys you can filter on with `?filter.<key>=`, each a column or a SQL expression that gives text. |
| `map(row)` | Turns each row into what you return. |
| `defaultLimit`, `maxLimit` | Default 20 and 100. |

Needs `drizzle-orm` 0.44 or newer and NestJS 11 or 12.

## Known limitations

- **SQLite's `lower()` only folds ASCII.** On SQLite, searching `ZOË` doesn't find `Zoë` (on Postgres and MySQL it does). If you need that, pass your own `SQL` expression in `searchable`.
- **Text filters follow the database's own `=`.** On Postgres and SQLite, `?filter.group=family` doesn't match `Family`. On MySQL it does, with the default collation.
- **Search doesn't use an index.** `lower(col) like '%…%'` can't use a plain index, just like `ilike` couldn't. For large tables, use a functional index or full-text search.

## License

MIT
