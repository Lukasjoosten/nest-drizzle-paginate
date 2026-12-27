import { BadRequestException } from '@nestjs/common'

export type SortOrder = 'asc' | 'desc'

export interface PaginateParams {
  page?: number | string | undefined
  limit?: number | string | undefined
  sortBy?: string | undefined
  sortOrder?: string | undefined
  search?: string | undefined
}

/** PaginateParams with filters: `filter.<key>`, repeated for "one of these". */
export interface PaginateFilterParams extends PaginateParams {
  [filter: `filter.${string}`]: unknown
}

export interface ParsedParams<TSort extends string> {
  page: number
  limit: number
  sortBy: TSort
  sortOrder: SortOrder
  search: string | undefined
}

export interface ParseOptions<TSort extends string> {
  sortable: readonly TSort[]
  defaultSort: readonly [TSort, SortOrder]
  defaultLimit: number
  maxLimit: number
  maxSearchLength: number
}

const SINGLE_PARAMS = ['page', 'limit', 'sortBy', 'sortOrder', 'search'] as const

function positiveInt(name: string, value: number | string | undefined, fallback: number): number {
  if (value === undefined || value === '') return fallback
  const n = typeof value === 'number' ? value : /^\d+$/.test(value.trim()) ? Number(value) : NaN
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new BadRequestException(`${name} must be a whole number of 1 or more`)
  }
  return n
}

export function parseParams<TSort extends string>(
  params: PaginateParams,
  options: ParseOptions<TSort>,
): ParsedParams<TSort> {
  // The types say string, but a query string can hold anything: ?page=1&page=2 arrives as an array.
  for (const name of SINGLE_PARAMS) {
    const value: unknown = params[name]
    if (Array.isArray(value)) throw new BadRequestException(`${name} can only be given once`)
    if (typeof value === 'object' && value !== null) throw new BadRequestException(`${name} must be a single value`)
  }

  const page = positiveInt('page', params.page, 1)
  const limit = Math.min(positiveInt('limit', params.limit, options.defaultLimit), options.maxLimit)

  const sortBy = params.sortBy ?? options.defaultSort[0]
  if (!(options.sortable as readonly string[]).includes(sortBy)) {
    throw new BadRequestException(`sortBy must be one of: ${options.sortable.join(', ')}`)
  }

  const order = params.sortOrder?.toLowerCase()
  if (order !== undefined && order !== 'asc' && order !== 'desc') {
    throw new BadRequestException('sortOrder must be asc or desc')
  }
  const sortOrder: SortOrder =
    order ?? (sortBy === options.defaultSort[0] ? options.defaultSort[1] : 'asc')

  const search = params.search?.trim() || undefined
  if (search && search.length > options.maxSearchLength) {
    throw new BadRequestException(`search can be at most ${options.maxSearchLength} characters`)
  }

  // Postgres can't store a NUL character in text and rejects it with an error.
  if (search?.includes('\0')) {
    throw new BadRequestException("search can't contain a NUL character")
  }

  return { page, limit, sortBy: sortBy as TSort, sortOrder, search }
}
