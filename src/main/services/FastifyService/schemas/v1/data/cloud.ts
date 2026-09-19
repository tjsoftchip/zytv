import { Type } from '@sinclair/typebox';

import { ResponseErrorSchema, ResponseSuccessSchema } from '../../base';

const API_PREFIX = 'data';

export const backupSchema = {
  tags: [API_PREFIX],
  summary: 'Data backup',
  description: 'Local data backup to cloud',
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({
          success: Type.Boolean({ description: 'Indicates whether the operation was successful' }),
        }),
      },
      { description: 'Response schema for backup' },
    ),
    500: ResponseErrorSchema,
  },
};

export const resumeSchema = {
  tags: [API_PREFIX],
  summary: 'Data resume',
  description: 'Local data resume from cloud',
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({
          success: Type.Boolean({ description: 'Indicates whether the operation was successful' }),
        }),
      },
      { description: 'Response schema for resume' },
    ),
    500: ResponseErrorSchema,
  },
};

export const progressPullSchema = {
  tags: [API_PREFIX],
  summary: 'History progress pull-merge',
  description: 'Pull cloud history.json and merge into local db (device-aware conflict resolution)',
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({
          success: Type.Boolean({ description: 'Indicates whether the operation was successful' }),
        }),
      },
      { description: 'Response schema for progress pull' },
    ),
    500: ResponseErrorSchema,
  },
};

export const progressPushSchema = {
  tags: [API_PREFIX],
  summary: 'History progress push-merge',
  description: 'Merge local watch history with cloud and upload the merged result',
  response: progressPullSchema.response,
};

export const progressStatusSchema = {
  tags: [API_PREFIX],
  summary: 'History progress sync status',
  description: 'Local sync status: last successful sync time and known device count',
  response: {
    200: Type.Object(
      {
        ...Type.Omit(ResponseSuccessSchema, ['data']).properties,
        data: Type.Object({
          lastSyncAt: Type.Number({ description: 'Last successful sync timestamp (ms), 0 = never' }),
          deviceCount: Type.Number({ description: 'Distinct device count in local history' }),
        }),
      },
      { description: 'Response schema for progress sync status' },
    ),
    500: ResponseErrorSchema,
  },
};
