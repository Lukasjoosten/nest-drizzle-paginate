import { and, asc, count, desc, or, sql, type Column, type SQL, type SQLWrapper } from 'drizzle-orm'
import { checkFilterable, parseFilters, type Filterable } from './filters'
import { parseParams, type PaginateFilterParams, type PaginateParams, type SortOrder } from './params'

export interface Paginated<T> {
  data: T[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export interface PaginateConfig<TSort extends string = string> {
  sortable: Readonly<Record<TSort, SQLWrapper>>
  defaultSort: readonly [NoInfer<TSort>, SortOrder]
  tieBreakers?: readonly SQL[]
  searchable?: readonly (Column | SQL)[]
  filterable?: Filterable
  defaultLimit?: number
  maxLimit?: number
  maxSearchLength?: number
}

export function definePagination<const TSort extends string>(config: PaginateConfig<TSort>): PaginateConfig<TSort> {
  if (config.filterable) checkFilterable(config.filterable)
  return config
}

/** What paginate uses of a dynamic select. PgSelect, MySqlSelect and SQLiteSelect all have it. */
interface DynamicSelect {
  orderBy(...columns: any[]): { limit(n: number): { offset(n: number): PromiseLike<unknown[]> } }
  as(alias: string): any
}

type SelectQuery = PromiseLike<unknown[]> & { $dynamic(): DynamicSelect }

/** Any Drizzle database (Postgres, MySQL, SQLite). Only `select` is used. */
export interface DrizzleDatabase {
  select(fields: { total: SQL<number> }): { from(source: any): PromiseLike<Record<string, unknown>[]> }
}

export interface PaginateOptions<TSort extends string, TQuery extends SelectQuery, TOut>
  extends PaginateConfig<TSort> {
  query: (where: SQL | undefined) => TQuery
  where?: SQL | undefined
  map?: (row: Row<TQuery>) => TOut
}

type Row<TQuery> = TQuery extends PromiseLike<(infer R)[]> ? R : never

export const DEFAULT_LIMIT = 20
export const DEFAULT_MAX_LIMIT = 100

// `!` instead of `\`: a backslash in a SQL string literal means something else in MySQL
// than in Postgres and SQLite, and SQLite's LIKE has no escape character by default.
// `!` with an explicit `escape '!'` means the same in all three.
const LIKE_ESCAPE = '!'

function escapeLike(value: string): string {
  return value.replace(/[!%_]/g, (c) => `${LIKE_ESCAPE}${c}`)
}

/** Case-insensitive "contains" that works the same in Postgres, MySQL and SQLite. */
function containsIgnoreCase(column: Column | SQL, search: string): SQL {
  const pattern = `%${escapeLike(search.toLowerCase())}%`
  return sql`lower(${column}) like ${pattern} escape ${sql.raw(`'${LIKE_ESCAPE}'`)}`
}

export async function paginate<TSort extends string, TQuery extends SelectQuery, TOut = Row<TQuery>>(
  db: DrizzleDatabase,
  params: PaginateParams | PaginateFilterParams,
  options: PaginateOptions<TSort, TQuery, TOut>,
): Promise<Paginated<TOut>> {
  const sortable = options.sortable as Record<string, SQLWrapper>
  const parsed = parseParams(params, {
    sortable: Object.keys(sortable) as TSort[],
    defaultSort: options.defaultSort,
    defaultLimit: options.defaultLimit ?? DEFAULT_LIMIT,
    maxLimit: options.maxLimit ?? DEFAULT_MAX_LIMIT,
    maxSearchLength: options.maxSearchLength ?? 200,
  })

  const searchable = options.searchable ?? []
  const search =
    parsed.search && searchable.length > 0
      ? or(...searchable.map((column) => containsIgnoreCase(column, parsed.search!)))
      : undefined
  // Without `filterable`, filter.* params are left alone: the app may handle them itself.
  const filters = options.filterable ? parseFilters(params, options.filterable) : []
  const where = and(options.where, search, ...filters)

  const direction = parsed.sortOrder === 'desc' ? desc : asc
  const sortExpression = sortable[parsed.sortBy]!
  const orderBy = [direction(sql`${sortExpression}`), ...(options.tieBreakers ?? [])]

  const [counted, rows] = await Promise.all([
    db.select({ total: count() }).from(options.query(where).$dynamic().as('paginate_count')),
    options
      .query(where)
      .$dynamic()
      .orderBy(...orderBy)
      .limit(parsed.limit)
      .offset((parsed.page - 1) * parsed.limit),
  ])

  const total = Number(counted[0]?.total ?? 0)
  const items = rows as Row<TQuery>[]

  return {
    data: options.map ? items.map(options.map) : (items as unknown as TOut[]),
    total,
    page: parsed.page,
    limit: parsed.limit,
    totalPages: Math.ceil(total / parsed.limit),
  }
}
