---
'nest-drizzle-paginate': patch
---

Repeating `page`, `limit`, `sortOrder` or `search` (`?page=1&page=2`) is now a 400 that says so. It was a TypeError, so a 500.
