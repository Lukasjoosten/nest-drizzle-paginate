---
'nest-drizzle-paginate': minor
---

Ranges: number, date and timestamp columns in `filterable` also take `.gte`, `.gt`, `.lte` and `.lt`, as in `?filter.price.gte=10&filter.createdAt.lte=2026-01-31`. On a timestamp, a date is that whole day in UTC, and a time needs its offset. `ApiPaginationQuery` documents each one.

Columns that are already in `filterable` get this too. Timestamp columns used to be refused, and only take ranges.
