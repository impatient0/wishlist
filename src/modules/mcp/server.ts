import {
  McpServer,
  fromJsonSchema,
  type CallToolResult,
  type JsonSchemaType,
} from '@modelcontextprotocol/server';
import { AppError } from '../../lib/errors.js';
import { adminCurrenciesResponseSchema } from '../fx/schemas.js';
import type { AdminCurrenciesResponse, FxService } from '../fx/service.js';
import {
  createGroupBodySchema,
  deleteGroupResponseSchema,
  groupIdParamsSchema,
  groupResponseSchema,
  listGroupsResponseSchema,
  updateGroupBodySchema,
  type AdminItemGroupDto,
  type CreateGroupBody,
  type DeleteGroupResponse,
  type UpdateGroupBody,
} from '../groups/schemas.js';
import type { GroupsService } from '../groups/service.js';
import {
  createItemBodySchema,
  deleteItemResponseSchema,
  itemIdParamsSchema,
  itemResponseSchema,
  listItemsQuerySchema,
  listItemsResponseSchema,
  updateItemBodySchema,
  type AdminItemDto,
  type CreateItemBody,
  type DeleteItemResponse,
  type ListItemsQuery,
  type UpdateItemBody,
} from '../items/schemas.js';
import type { ItemsService } from '../items/service.js';
import {
  createViewBodySchema,
  deleteViewResponseSchema,
  listViewsResponseSchema,
  updateViewBodySchema,
  viewCurrencyQuerySchema,
  viewIdParamsSchema,
  viewPreviewResponseSchema,
  viewResponseSchema,
  type CreateViewBody,
  type DeleteViewResponse,
  type ListViewsResponse,
  type UpdateViewBody,
  type ViewPreviewResponse,
  type ViewResponse,
} from '../views/schemas.js';
import type { ViewsService } from '../views/service.js';

export const MCP_SERVER_NAME = 'wishlist';
export const MCP_SERVER_VERSION = '0.1.0';

export interface McpErrorLogger {
  error(obj: Record<string, unknown>, msg: string): void;
}

export interface McpServerDependencies {
  itemsService: ItemsService;
  groupsService: GroupsService;
  viewsService: ViewsService;
  fxService: FxService;
  logger: McpErrorLogger;
}

const emptyObjectSchema = {
  type: 'object',
  additionalProperties: false,
} as const;

const updateItemToolInputSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    ...itemIdParamsSchema.properties,
    ...updateItemBodySchema.properties,
  },
} as const;

const updateGroupToolInputSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    ...groupIdParamsSchema.properties,
    ...updateGroupBodySchema.properties,
  },
} as const;

const getViewToolInputSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    ...viewIdParamsSchema.properties,
    ...viewCurrencyQuerySchema.properties,
  },
} as const;

const updateViewToolInputSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    ...viewIdParamsSchema.properties,
    ...updateViewBodySchema.properties,
  },
} as const;

type UpdateItemToolInput = UpdateItemBody & { id: string };
type UpdateGroupToolInput = UpdateGroupBody & { id: string };
type GetViewToolInput = { id: string; currency?: string };
type UpdateViewToolInput = UpdateViewBody & { id: string };

// Wrap shared Fastify JSON Schemas once so AJV compiles them at module load rather than per request (ADR 0005).
function toMcpSchema<T>(schema: Record<string, unknown>) {
  return fromJsonSchema<T>(schema as unknown as JsonSchemaType);
}

const schemas = {
  emptyObject: toMcpSchema<Record<string, never>>(emptyObjectSchema),
  itemId: toMcpSchema<{ id: string }>(itemIdParamsSchema),
  listItemsInput: toMcpSchema<ListItemsQuery>(listItemsQuerySchema),
  listItemsOutput: toMcpSchema<{ items: AdminItemDto[] }>(listItemsResponseSchema),
  itemOutput: toMcpSchema<{ item: AdminItemDto }>(itemResponseSchema),
  createItemInput: toMcpSchema<CreateItemBody>(createItemBodySchema),
  updateItemInput: toMcpSchema<UpdateItemToolInput>(updateItemToolInputSchema),
  deleteItemOutput: toMcpSchema<DeleteItemResponse>(deleteItemResponseSchema),
  groupId: toMcpSchema<{ id: string }>(groupIdParamsSchema),
  listGroupsOutput: toMcpSchema<{ groups: AdminItemGroupDto[] }>(listGroupsResponseSchema),
  groupOutput: toMcpSchema<{ group: AdminItemGroupDto }>(groupResponseSchema),
  createGroupInput: toMcpSchema<CreateGroupBody>(createGroupBodySchema),
  updateGroupInput: toMcpSchema<UpdateGroupToolInput>(updateGroupToolInputSchema),
  deleteGroupOutput: toMcpSchema<DeleteGroupResponse>(deleteGroupResponseSchema),
  listViewsOutput: toMcpSchema<ListViewsResponse>(listViewsResponseSchema),
  getViewInput: toMcpSchema<GetViewToolInput>(getViewToolInputSchema),
  viewPreviewOutput: toMcpSchema<ViewPreviewResponse>(viewPreviewResponseSchema),
  createViewInput: toMcpSchema<CreateViewBody>(createViewBodySchema),
  updateViewInput: toMcpSchema<UpdateViewToolInput>(updateViewToolInputSchema),
  viewOutput: toMcpSchema<ViewResponse>(viewResponseSchema),
  viewId: toMcpSchema<{ id: string }>(viewIdParamsSchema),
  deleteViewOutput: toMcpSchema<DeleteViewResponse>(deleteViewResponseSchema),
  adminCurrenciesOutput: toMcpSchema<AdminCurrenciesResponse>(adminCurrenciesResponseSchema),
};

// Map domain AppError instances to MCP isError results carrying the canonical ADR 0002 envelope (ADR 0005).
async function runTool<T extends object>(
  logger: McpErrorLogger,
  fn: () => T | Promise<T>,
): Promise<CallToolResult> {
  try {
    const output = await fn();
    return {
      content: [{ type: 'text', text: JSON.stringify(output) }],
      structuredContent: output as Record<string, unknown>,
    };
  } catch (err) {
    if (err instanceof AppError) {
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify(err.toResponseBody()) }],
      };
    }

    logger.error({ err }, 'Unhandled MCP tool error');
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            error: {
              code: 'INTERNAL_ERROR',
              message: 'Internal server error',
            },
          }),
        },
      ],
    };
  }
}

// Construct a fresh stateless McpServer registering only the 18 owner-facing tools authorized by ADRs 0005 and 0009.
export function createWishlistMcpServer(deps: McpServerDependencies): McpServer {
  const { itemsService, groupsService, viewsService, fxService, logger } = deps;

  const server = new McpServer(
    {
      name: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION,
    },
    {
      capabilities: {
        tools: {
          listChanged: false,
        },
      },
    },
  );

  server.registerTool(
    'list_items',
    {
      description: 'List wishlist items with optional includeArchived, tag, and search filters.',
      inputSchema: schemas.listItemsInput,
      outputSchema: schemas.listItemsOutput,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) => runTool(logger, () => ({ items: itemsService.listItems(args) })),
  );

  server.registerTool(
    'get_item',
    {
      description: 'Fetch a single wishlist item by ID.',
      inputSchema: schemas.itemId,
      outputSchema: schemas.itemOutput,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) => runTool(logger, () => ({ item: itemsService.getItem(args.id) })),
  );

  server.registerTool(
    'create_item',
    {
      description: 'Create a new wishlist item (optionally assigned to an item group via groupId).',
      inputSchema: schemas.createItemInput,
      outputSchema: schemas.itemOutput,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) => runTool(logger, () => ({ item: itemsService.createItem(args) })),
  );

  server.registerTool(
    'update_item',
    {
      description: 'Update fields of an existing wishlist item by ID (null clears nullable fields).',
      inputSchema: schemas.updateItemInput,
      outputSchema: schemas.itemOutput,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) =>
      runTool(logger, async () => {
        const { id, ...body } = args;
        return { item: await itemsService.updateItem(id, body) };
      }),
  );

  server.registerTool(
    'archive_item',
    {
      description: 'Archive a wishlist item by ID (idempotent).',
      inputSchema: schemas.itemId,
      outputSchema: schemas.itemOutput,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) => runTool(logger, () => ({ item: itemsService.archiveItem(args.id) })),
  );

  server.registerTool(
    'restore_item',
    {
      description: 'Restore an archived wishlist item by ID (idempotent).',
      inputSchema: schemas.itemId,
      outputSchema: schemas.itemOutput,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) => runTool(logger, () => ({ item: itemsService.restoreItem(args.id) })),
  );

  // ADR 0004 & ADR 0005: never expose force deletion in MCP so reserved gifts cannot be deleted silently.
  server.registerTool(
    'delete_item',
    {
      description:
        'Delete an unreserved wishlist item by ID. Fails with ITEM_RESERVED if a friend has reserved it.',
      inputSchema: schemas.itemId,
      outputSchema: schemas.deleteItemOutput,
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async (args) => runTool(logger, () => itemsService.deleteItem(args.id, false)),
  );

  // ADR 0009: mutually exclusive item-group tools reuse shared Fastify schemas and omit reservation state.
  server.registerTool(
    'list_item_groups',
    {
      description: 'List all mutually exclusive item groups with itemIds and cover metadata.',
      inputSchema: schemas.emptyObject,
      outputSchema: schemas.listGroupsOutput,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => runTool(logger, () => ({ groups: groupsService.listGroups() })),
  );

  server.registerTool(
    'get_item_group',
    {
      description: 'Fetch a single mutually exclusive item group by ID.',
      inputSchema: schemas.groupId,
      outputSchema: schemas.groupOutput,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) => runTool(logger, () => ({ group: groupsService.getGroup(args.id) })),
  );

  server.registerTool(
    'create_item_group',
    {
      description:
        'Create a mutually exclusive item group (name, description, itemIds, coverItemId, coverImageUrl). Fails with GROUP_RESERVATION_CONFLICT if multiple assigned items are already reserved.',
      inputSchema: schemas.createGroupInput,
      outputSchema: schemas.groupOutput,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) => runTool(logger, () => ({ group: groupsService.createGroup(args) })),
  );

  server.registerTool(
    'update_item_group',
    {
      description:
        'Update item group metadata, membership (itemIds replaces full membership when provided), or cover (coverItemId or coverImageUrl; null clears nullable fields). Fails with GROUP_RESERVATION_CONFLICT if multiple assigned items are already reserved.',
      inputSchema: schemas.updateGroupInput,
      outputSchema: schemas.groupOutput,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) =>
      runTool(logger, async () => {
        const { id, ...body } = args;
        return { group: await groupsService.updateGroup(id, body) };
      }),
  );

  server.registerTool(
    'delete_item_group',
    {
      description: 'Delete an item group by ID, ungrouping member items without deleting them.',
      inputSchema: schemas.groupId,
      outputSchema: schemas.deleteGroupOutput,
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async (args) => runTool(logger, () => groupsService.deleteGroup(args.id)),
  );

  server.registerTool(
    'list_views',
    {
      description: 'List all saved wishlist views including their shareUrl.',
      inputSchema: schemas.emptyObject,
      outputSchema: schemas.listViewsOutput,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => runTool(logger, () => ({ views: viewsService.listViews() })),
  );

  server.registerTool(
    'get_view',
    {
      description:
        'Fetch a saved view configuration, shareUrl, manual overrides, and currently matching items (optional currency conversion).',
      inputSchema: schemas.getViewInput,
      outputSchema: schemas.viewPreviewOutput,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) =>
      runTool(logger, () =>
        viewsService.previewView(args.id, args.currency !== undefined ? { currency: args.currency } : {}),
      ),
  );

  server.registerTool(
    'create_view',
    {
      description: 'Create a dynamic or manual saved view and return it with shareUrl.',
      inputSchema: schemas.createViewInput,
      outputSchema: schemas.viewOutput,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) => runTool(logger, () => ({ view: viewsService.createView(args) })),
  );

  server.registerTool(
    'update_view',
    {
      description: 'Update saved view metadata, dynamic filters, and/or manual overrides by ID.',
      inputSchema: schemas.updateViewInput,
      outputSchema: schemas.viewOutput,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) =>
      runTool(logger, () => {
        const { id, ...body } = args;
        return { view: viewsService.updateView(id, body) };
      }),
  );

  server.registerTool(
    'delete_view',
    {
      description: 'Delete a saved view by ID without deleting wishlist items.',
      inputSchema: schemas.viewId,
      outputSchema: schemas.deleteViewOutput,
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async (args) => runTool(logger, () => viewsService.deleteView(args.id)),
  );

  server.registerTool(
    'list_currencies',
    {
      description: 'Return cached FX currency codes, rates relative to USD, provider, and updatedAt.',
      inputSchema: schemas.emptyObject,
      outputSchema: schemas.adminCurrenciesOutput,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => runTool(logger, () => fxService.getAdminCurrencies()),
  );

  return server;
}
