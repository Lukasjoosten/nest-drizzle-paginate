import { BadRequestException } from '@nestjs/common'
import { Column, eq, inArray, is, sql, type SQL } from 'drizzle-orm'

/** A column, or a SQL expression that gives text. */
export type FilterField = Column | SQL

export type Filterable = Readonly<Record<string, FilterField>>

const PREFIX = 'filter.'

type Parse = (value: string) => unknown

interface Filter {
  /** Returns the value to compare with, or undefined when the value isn't valid. */
  parse: Parse
  expected: string
  schema: { type: 'string' | 'number' | 'integer' | 'boolean'; format?: string; enum?: string[] }
  /** Bind the value as it is, without the column's own conversion. */
  raw?: boolean
}

// Postgres answers an integer outside the column's range with an error, not with "no rows".
const PG_INTEGER_BITS: Record<string, number> = {
  PgSmallInt: 16,
  PgSmallSerial: 16,
  PgInteger: 32,
  PgSerial: 32,
  PgBigInt64: 64,
  PgBigSerial64: 64,
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
// 30 digits is far more than a double holds, and still fits every numeric column type.
const WHOLE = /^-?\d{1,30}$/
const DECIMAL = /^-?\d{1,30}(\.\d{1,30})?$/

function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}

// Postgres can't store a NUL character in text and rejects it with an error.
const text: Filter = {
  parse: (value) => (value.includes('\0') ? undefined : value),
  expected: 'text',
  schema: { type: 'string' },
}

function wholeNumber(columnType: string, convert: (value: bigint) => unknown): Filter {
  const bits = PG_INTEGER_BITS[columnType]
  return {
    parse: (value) => {
      if (!WHOLE.test(value)) return undefined
      const n = BigInt(value)
      return bits !== undefined && BigInt.asIntN(bits, n) !== n ? undefined : convert(n)
    },
    expected: 'a whole number in range',
    schema: { type: 'integer' },
  }
}

function filterFor(key: string, field: FilterField): Filter {
  if (!is(field, Column)) return text

  const { columnType, dataType, enumValues } = field
  if (enumValues && enumValues.length > 0) {
    return {
      parse: (value) => (enumValues.includes(value) ? value : undefined),
      expected: `one of: ${enumValues.join(', ')}`,
      schema: { type: 'string', enum: [...enumValues] },
    }
  }

  const sqlType = field.getSQLType().toLowerCase()
  if (dataType === 'boolean') {
    return {
      parse: (value) => (value === 'true' ? true : value === 'false' ? false : undefined),
      expected: 'true or false',
      schema: { type: 'boolean' },
    }
  }
  if (dataType === 'bigint') return wholeNumber(columnType, (n) => n)
  if (dataType === 'number' && /int|serial|year/.test(sqlType)) {
    return wholeNumber(columnType, (n) => (Number.isSafeInteger(Number(n)) ? Number(n) : undefined))
  }
  if (dataType === 'number' || (dataType === 'string' && /^(numeric|decimal)/.test(sqlType))) {
    return {
      parse: (value) => (!DECIMAL.test(value) ? undefined : dataType === 'number' ? Number(value) : value),
      expected: 'a number',
      schema: { type: 'number' },
    }
  }
  if (sqlType === 'date') {
    return {
      parse: (value) => (isDate(value) ? value : undefined),
      expected: 'a date like 2026-12-31',
      schema: { type: 'string', format: 'date' },
      // As text: a Date object could move to another day in the driver's time zone.
      raw: true,
    }
  }
  if (dataType === 'string' && sqlType === 'uuid') {
    return {
      parse: (value) => (UUID.test(value) ? value : undefined),
      expected: 'a UUID',
      schema: { type: 'string', format: 'uuid' },
    }
  }
  if (dataType === 'string' && /^((tiny|medium|long)?text|(var)?char)\b/.test(sqlType)) return text

  throw new Error(
    `filterable.${key}: can't filter on a ${sqlType} column. Pass a SQL expression that gives text instead.`,
  )
}

/** Throws when a field can't be filtered on, so a mistake in the config shows at startup. */
export function checkFilterable(filterable: Filterable): void {
  for (const [key, field] of Object.entries(filterable)) filterFor(key, field)
}

export function parseFilters(params: object, filterable: Filterable): SQL[] {
  const conditions: SQL[] = []
  for (const [param, given] of Object.entries(params)) {
    if (!param.startsWith(PREFIX)) continue
    const key = param.slice(PREFIX.length)
    if (!Object.hasOwn(filterable, key)) {
      const allowed = Object.keys(filterable).map((name) => PREFIX + name)
      throw new BadRequestException(`unknown filter, use one of: ${allowed.join(', ')}`)
    }

    const field = filterable[key]!
    const filter = filterFor(key, field)
    const values = (Array.isArray(given) ? given : [given])
      .filter((value) => value !== undefined && value !== '')
      .map((value) => {
        const parsed = typeof value === 'object' ? undefined : filter.parse(String(value))
        if (parsed === undefined) throw new BadRequestException(`${param} must be ${filter.expected}`)
        return parsed
      })
    if (values.length === 0) continue

    // eq and inArray take a Column or a SQL, but have no overload for the union of both.
    const target = (filter.raw ? sql`${field}` : field) as SQL
    conditions.push(values.length === 1 ? eq(target, values[0]) : inArray(target, values))
  }
  return conditions
}

/** One entry per filter, for the OpenAPI document. */
export function describeFilters(filterable: Filterable) {
  return Object.entries(filterable).map(([key, field]) => ({
    name: PREFIX + key,
    items: filterFor(key, field).schema,
  }))
}
