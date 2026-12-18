import { and, asc, count, desc, ilike, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm'
import type { PgColumn, PgDatabase, PgSelect } from 'drizzle-orm/pg-core'
import { parseParams, type PaginateParams, type SortOrder } from './params'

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
  searchable?: readonly (PgColumn | SQL)[]
  defaultLimit?: number
  maxLimit?: number
  maxSearchLength?: number
}

export function definePagination<const TSort extends string>(config: PaginateConfig<TSort>): PaginateConfig<TSort> {
  return config
}

type SelectQuery = PromiseLike<unknown[]> & { $dynamic(): PgSelect }

export interface PaginateOptions<TSort extends string, TQuery extends SelectQuery, TOut>
  extends PaginateConfig<TSort> {
  query: (where: SQL | undefined) => TQuery
  where?: SQL | undefined
  map?: (row: Row<TQuery>) => TOut
}

type Row<TQuery> = TQuery extends PromiseLike<(infer R)[]> ? R : never

export const DEFAULT_LIMIT = 20
export const DEFAULT_MAX_LIMIT = 100

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`)
}

export async function paginate<TSort extends string, TQuery extends SelectQuery, TOut = Row<TQuery>>(
  db: PgDatabase<any, any, any>,
  params: PaginateParams,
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
      ? or(...searchable.map((column) => ilike(column, `%${escapeLike(parsed.search!)}%`)))
      : undefined
  const where = and(options.where, search)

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
