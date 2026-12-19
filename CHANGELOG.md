# nest-drizzle-paginate

## 0.2.0

### Minor Changes

- 6d53d29: Works with every Drizzle dialect now: Postgres, MySQL and SQLite (including libSQL/Turso), not just Postgres. `paginate()` takes any Drizzle database, and `searchable` takes any column. The new `DrizzleDatabase` type describes what `db` must be. No change to the API.
  
  Search is now `lower(col) like '%…%' escape '!'` instead of `ilike`, because `ilike` only exists in Postgres. On Postgres the results are the same. On SQLite, `lower()` only folds ASCII letters, so `ZOË` doesn't find `Zoë` there.

## 0.1.1

### Patch Changes

- b5ad7bc: The package now includes its TypeScript sources, so the source maps resolve and "go to definition" in an editor opens the real code. The README shows how to install it.

## 0.1.0

First release. `paginate(db, params, options)` runs one Drizzle query as a page plus a count of the same query, with validated `page`, `limit`, `sortBy`, `sortOrder` and `search`, a capped `limit`, and a typed `{ data, total, page, limit, totalPages }` response. `definePagination()` shares one config between `paginate()` and the Swagger decorators in `nest-drizzle-paginate/swagger`.
