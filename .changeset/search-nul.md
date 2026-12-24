---
'nest-drizzle-paginate': patch
---

A search with a NUL character (`?search=%00`) is now a 400. On Postgres it was a database error, so a 500.
