# nest-drizzle-paginate

## 0.4.0

### Minor Changes

- e9c2cac: Ranges: number, date and timestamp columns in `filterable` also take `.gte`, `.gt`, `.lte` and `.lt`, as in `?filter.price.gte=10&filter.createdAt.lte=2026-01-31`. On a timestamp, a date is that whole day in UTC, and a time needs its offset. `ApiPaginationQuery` documents each one.
  
  Columns that are already in `filterable` get this too. Timestamp columns used to be refused, and only take ranges.

## 0.3.0

### Minor Changes

- 7496066: Filters: list the columns people can filter on in `filterable`, and `?filter.status=yes` keeps the rows that match. Repeat it (`?filter.status=yes&filter.status=no`) to match any of several values. Works on text, enum, number, boolean, UUID and date columns, and on SQL expressions that give text. A wrong value or an unknown filter is a 400, and `ApiPaginationQuery` documents each filter.
  
  Without `filterable`, nothing changes.

### Patch Changes

- cbd0865: Repeating `page`, `limit`, `sortOrder` or `search` (`?page=1&page=2`) is now a 400 that says so. It was a TypeError, so a 500.
- 5dd05df: A search with a NUL character (`?search=%00`) is now a 400. On Postgres it was a database error, so a 500.

## 0.2.0

### Minor Changes

- 6d53d29: Works with every Drizzle dialect now: Postgres, MySQL and SQLite (including libSQL/Turso), not just Postgres. `paginate()` takes any Drizzle database, and `searchable` takes any column. The new `DrizzleDatabase` type describes what `db` must be. No change to the API.
  
  Search is now `lower(col) like '%…%' escape '!'` instead of `ilike`, because `ilike` only exists in Postgres. On Postgres the results are the same. On SQLite, `lower()` only folds ASCII letters, so `ZOË` doesn't find `Zoë` there.

## 0.1.1

### Patch Changes

- b5ad7bc: The package now includes its TypeScript sources, so the source maps resolve and "go to definition" in an editor opens the real code. The README shows how to install it.

## 0.1.0

First release. `paginate(db, params, options)` runs one Drizzle query as a page plus a count of the same query, with validated `page`, `limit`, `sortBy`, `sortOrder` and `search`, a capped `limit`, and a typed `{ data, total, page, limit, totalPages }` response. `definePagination()` shares one config between `paginate()` and the Swagger decorators in `nest-drizzle-paginate/swagger`.
