---
'nest-drizzle-paginate': minor
---

Filters: list the columns people can filter on in `filterable`, and `?filter.status=yes` keeps the rows that match. Repeat it (`?filter.status=yes&filter.status=no`) to match any of several values. Works on text, enum, number, boolean, UUID and date columns, and on SQL expressions that give text. A wrong value or an unknown filter is a 400, and `ApiPaginationQuery` documents each filter.

Without `filterable`, nothing changes.
