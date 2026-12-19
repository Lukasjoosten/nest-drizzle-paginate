---
'nest-drizzle-paginate': minor
---

Works with every Drizzle dialect now: Postgres, MySQL and SQLite (including libSQL/Turso), not just Postgres. `paginate()` takes any Drizzle database, and `searchable` takes any column. The new `DrizzleDatabase` type describes what `db` must be. No change to the API.

Search is now `lower(col) like '%…%' escape '!'` instead of `ilike`, because `ilike` only exists in Postgres. On Postgres the results are the same. On SQLite, `lower()` only folds ASCII letters, so `ZOË` doesn't find `Zoë` there.
