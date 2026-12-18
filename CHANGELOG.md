# nest-drizzle-paginate

## 0.1.0

First release. `paginate(db, params, options)` runs one Drizzle query as a page plus a count of the same query, with validated `page`, `limit`, `sortBy`, `sortOrder` and `search`, a capped `limit`, and a typed `{ data, total, page, limit, totalPages }` response. `definePagination()` shares one config between `paginate()` and the Swagger decorators in `nest-drizzle-paginate/swagger`.
