import { BadRequestException } from '@nestjs/common'
import { Column, eq, gt, gte, inArray, is, lt, lte, sql, type SQL } from 'drizzle-orm'

/** A column, or a SQL expression that gives text. */
export type FilterField = Column | SQL

export type Filterable = Readonly<Record<string, FilterField>>

const PREFIX = 'filter.'

const COMPARE = { gte, gt, lte, lt }
type Operator = keyof typeof COMPARE
const OPERATORS = Object.keys(COMPARE) as Operator[]

interface Filter {
  /** Returns the value to compare with, or undefined when the value isn't valid. */
  parse: (value: string) => unknown
  /** What `.gte` and the others compare with, or undefined when the value isn't valid. Missing: no ranges. */
  range?: (operator: Operator, value: string) => readonly [Operator, unknown] | undefined
  /** Only `.gte` and the others, not `filter.<key>=`. */
  rangeOnly?: boolean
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

const DAY = 24 * 60 * 60 * 1000
const MIN_TIME = Date.parse('0001-01-01T00:00:00Z')
const MAX_TIME = Date.parse('9999-12-31T23:59:59.999Z')
// The offset is required: without one it would mean the server's own time zone.
const TIME = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,3})?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/

/** A date stands for that whole day in UTC, so up to and including the 31st includes the evening of the 31st. */
function timeBound(operator: Operator, value: string): readonly [Operator, number] | undefined {
  if (isDate(value)) {
    const start = Date.parse(`${value}T00:00:00Z`)
    if (operator === 'gte' || operator === 'lt') return [operator, start]
    return [operator === 'lte' ? 'lt' : 'gte', Math.min(start + DAY, MAX_TIME)]
  }
  const day = TIME.exec(value)?.[1]
  if (day === undefined || !isDate(day)) return undefined
  const time = Date.parse(value)
  return time >= MIN_TIME && time <= MAX_TIME ? [operator, time] : undefined
}

/** Writes a time the way Drizzle stores it in this column. */
function timeWriter(column: Column): (time: number) => unknown {
  if (column.columnType === 'SQLiteTimestamp') {
    // Not Drizzle's own conversion for seconds: that rounds down, which moves the bound.
    return (column as Column & { mode?: string }).mode === 'timestamp_ms' ? (time) => time : (time) => time / 1000
  }
  if (column.columnType.startsWith('Pg')) return (time) => new Date(time).toISOString()
  return (time) => new Date(time).toISOString().replace('T', ' ').replace('Z', '')
}

/** Adds ranges to a filter whose values have an order. */
function ordered(filter: Filter): Filter {
  return {
    ...filter,
    range: (operator, value) => {
      const parsed = filter.parse(value)
      return parsed === undefined ? undefined : [operator, parsed]
    },
  }
}

// Postgres can't store a NUL character in text and rejects it with an error.
const text: Filter = {
  parse: (value) => (value.includes('\0') ? undefined : value),
  expected: 'text',
  schema: { type: 'string' },
}

function wholeNumber(columnType: string, convert: (value: bigint) => unknown): Filter {
  const bits = PG_INTEGER_BITS[columnType]
  return ordered({
    parse: (value) => {
      if (!WHOLE.test(value)) return undefined
      const n = BigInt(value)
      return bits !== undefined && BigInt.asIntN(bits, n) !== n ? undefined : convert(n)
    },
    expected: 'a whole number in range',
    schema: { type: 'integer' },
  })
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
    return ordered({
      parse: (value) => (!DECIMAL.test(value) ? undefined : dataType === 'number' ? Number(value) : value),
      expected: 'a number',
      schema: { type: 'number' },
    })
  }
  if (sqlType === 'date') {
    return ordered({
      parse: (value) => (isDate(value) ? value : undefined),
      expected: 'a date like 2026-12-31',
      schema: { type: 'string', format: 'date' },
      // As text: a Date object could move to another day in the driver's time zone.
      raw: true,
    })
  }
  if (
    columnType === 'SQLiteTimestamp' ||
    ((dataType === 'date' || dataType === 'string') && /^(timestamp|datetime)\b/.test(sqlType))
  ) {
    const write = timeWriter(field)
    return {
      parse: () => undefined,
      range: (operator, value) => {
        const bound = timeBound(operator, value)
        return bound && [bound[0], write(bound[1])]
      },
      rangeOnly: true,
      expected: 'a date like 2026-12-31 or a time like 2026-12-31T18:30:00Z',
      schema: { type: 'string' },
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

/** Splits `price.gte` into its key and operator. A key that has a dot of its own goes first. */
function splitParam(name: string, filterable: Filterable): { key: string; operator?: Operator } | undefined {
  if (Object.hasOwn(filterable, name)) return { key: name }
  const dot = name.lastIndexOf('.')
  const key = name.slice(0, Math.max(dot, 0))
  const operator = OPERATORS.find((known) => known === name.slice(dot + 1))
  return operator && Object.hasOwn(filterable, key) ? { key, operator } : undefined
}

export function parseFilters(params: object, filterable: Filterable): SQL[] {
  const conditions: SQL[] = []
  for (const [param, given] of Object.entries(params)) {
    if (!param.startsWith(PREFIX)) continue
    const found = splitParam(param.slice(PREFIX.length), filterable)
    if (!found) {
      const allowed = Object.keys(filterable).map((name) => PREFIX + name)
      throw new BadRequestException(`unknown filter, use one of: ${allowed.join(', ')}`)
    }

    const { key, operator } = found
    const field = filterable[key]!
    const filter = filterFor(key, field)
    const values = (Array.isArray(given) ? given : [given]).filter((value) => value !== undefined && value !== '')
    if (values.length === 0) continue

    // The operators take a Column or a SQL, but have no overload for the union of both.
    const target = (filter.raw ? sql`${field}` : field) as SQL
    const check = <T>(value: unknown, parse: (value: string) => T | undefined): T => {
      const parsed = typeof value === 'object' ? undefined : parse(String(value))
      if (parsed === undefined) throw new BadRequestException(`${param} must be ${filter.expected}`)
      return parsed
    }

    if (operator) {
      const { range } = filter
      if (!range) throw new BadRequestException(`${PREFIX}${key} can't be used with .${operator}`)
      if (values.length > 1) throw new BadRequestException(`${param} can only be given once`)
      const [compare, bound] = check(values[0], (value) => range(operator, value))
      conditions.push(COMPARE[compare](target, bound))
      continue
    }

    if (filter.rangeOnly) {
      throw new BadRequestException(`${param} needs one of: ${OPERATORS.map((name) => `${param}.${name}`).join(', ')}`)
    }
    const parsed = values.map((value) => check(value, filter.parse))
    conditions.push(parsed.length === 1 ? eq(target, parsed[0]) : inArray(target, parsed))
  }
  return conditions
}

const MEANING: Record<Operator, string> = { gte: 'From', gt: 'More than', lte: 'Up to and including', lt: 'Less than' }

/** One entry per query parameter, for the OpenAPI document. */
export function describeFilters(filterable: Filterable) {
  return Object.entries(filterable).flatMap(([key, field]) => {
    const { schema, range, rangeOnly, expected } = filterFor(key, field)
    const equals = { name: PREFIX + key, schema, repeat: true, description: 'Repeat it to match any of several values.' }
    const ranges = OPERATORS.filter((operator) => !Object.hasOwn(filterable, `${key}.${operator}`)).map((operator) => ({
      name: `${PREFIX}${key}.${operator}`,
      schema,
      repeat: false,
      description: `${MEANING[operator]} this value: ${expected}.`,
    }))
    return [...(rangeOnly ? [] : [equals]), ...(range ? ranges : [])]
  })
}
