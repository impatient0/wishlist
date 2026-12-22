import type { FastifyPluginAsync } from 'fastify';
import { UnsupportedMediaTypeError } from '../../lib/errors.js';
import { readMultipartImageFile } from '../items/routes.js';
import {
  createGroupBodySchema,
  deleteGroupResponseSchema,
  groupIdParamsSchema,
  groupResponseSchema,
  listGroupsResponseSchema,
  updateGroupBodySchema,
  type CreateGroupBody,
  type UpdateGroupBody,
} from './schemas.js';
import type { GroupsService } from './service.js';

export interface GroupRoutesOptions {
  groupsService: GroupsService;
}

// Admin routes for mutually exclusive item groups and dedicated covers (ADRs 0004 & 0009).
export const registerGroupRoutes: FastifyPluginAsync<GroupRoutesOptions> = async (app, options) => {
  const { groupsService } = options;

  app.get(
    '/api/admin/groups',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        response: {
          200: listGroupsResponseSchema,
        },
      },
    },
    async () => {
      const groups = groupsService.listGroups();
      return { groups };
    },
  );

  app.post<{ Body: CreateGroupBody }>(
    '/api/admin/groups',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        body: createGroupBodySchema,
        response: {
          201: groupResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const group = groupsService.createGroup(request.body);
      return reply.status(201).send({ group });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/admin/groups/:id',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: groupIdParamsSchema,
        response: {
          200: groupResponseSchema,
        },
      },
    },
    async (request) => {
      const group = groupsService.getGroup(request.params.id);
      return { group };
    },
  );

  app.patch<{ Params: { id: string }; Body: UpdateGroupBody }>(
    '/api/admin/groups/:id',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: groupIdParamsSchema,
        body: updateGroupBodySchema,
        response: {
          200: groupResponseSchema,
        },
      },
    },
    async (request) => {
      const group = await groupsService.updateGroup(request.params.id, request.body);
      return { group };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/admin/groups/:id',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: groupIdParamsSchema,
        response: {
          200: deleteGroupResponseSchema,
        },
      },
    },
    async (request) => {
      return groupsService.deleteGroup(request.params.id);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/admin/groups/:id/cover',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: groupIdParamsSchema,
        response: {
          200: groupResponseSchema,
        },
      },
    },
    async (request) => {
      if (!request.isMultipart()) {
        throw new UnsupportedMediaTypeError('Expected multipart/form-data request');
      }

      // Fail fast on missing group before buffering up to 5 MiB of multipart payload.
      groupsService.getGroup(request.params.id);

      const uploadedBuffer = await readMultipartImageFile(request);
      const group = await groupsService.uploadGroupCover(request.params.id, uploadedBuffer);
      return { group };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/admin/groups/:id/cover',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: groupIdParamsSchema,
        response: {
          200: groupResponseSchema,
        },
      },
    },
    async (request) => {
      const group = await groupsService.deleteGroupCover(request.params.id);
      return { group };
    },
  );
};
