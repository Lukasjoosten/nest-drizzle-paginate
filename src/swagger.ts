import { applyDecorators, type Type } from '@nestjs/common'
import { ApiExtraModels, ApiOkResponse, ApiQuery, getSchemaPath } from '@nestjs/swagger'
import { describeFilters } from './filters'
import { DEFAULT_LIMIT, DEFAULT_MAX_LIMIT, type PaginateConfig } from './paginate'

export function ApiPaginatedResponse(model: Type<unknown>, description?: string) {
  return applyDecorators(
    ApiExtraModels(model),
    ApiOkResponse({
      ...(description ? { description } : {}),
      schema: {
        type: 'object',
        required: ['data', 'total', 'page', 'limit', 'totalPages'],
        properties: {
          data: { type: 'array', items: { $ref: getSchemaPath(model) } },
          total: { type: 'integer', example: 42 },
          page: { type: 'integer', example: 1 },
          limit: { type: 'integer', example: DEFAULT_LIMIT },
          totalPages: { type: 'integer', example: 3 },
        },
      },
    }),
  )
}

export function ApiPaginationQuery(config: PaginateConfig) {
  const maxLimit = config.maxLimit ?? DEFAULT_MAX_LIMIT
  const decorators = [
    ApiQuery({ name: 'page', required: false, type: Number, schema: { type: 'integer', minimum: 1, default: 1 } }),
    ApiQuery({
      name: 'limit',
      required: false,
      type: Number,
      description: `Capped at ${maxLimit}.`,
      schema: { type: 'integer', minimum: 1, maximum: maxLimit, default: config.defaultLimit ?? DEFAULT_LIMIT },
    }),
    ApiQuery({ name: 'sortBy', required: false, enum: Object.keys(config.sortable), schema: { default: config.defaultSort[0] } }),
    ApiQuery({ name: 'sortOrder', required: false, enum: ['asc', 'desc'] }),
  ]
  if (config.searchable && config.searchable.length > 0) {
    decorators.push(ApiQuery({ name: 'search', required: false, type: String }))
  }
  for (const { name, schema, repeat, description } of describeFilters(config.filterable ?? {})) {
    decorators.push(
      ApiQuery({
        name,
        required: false,
        description,
        ...(repeat ? { explode: true, schema: { type: 'array', items: schema } } : { schema }),
      }),
    )
  }
  return applyDecorators(...decorators)
}
