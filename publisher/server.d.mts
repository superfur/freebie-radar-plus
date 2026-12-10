import type { Server } from "node:http";

export function createServer(options?: {
  publishToken?: string;
  readToken?: string;
  dataDir?: string;
  keepDays?: number;
  rateLimit?: number;
}): Server;

export function sanitizePayload(input: unknown): { value?: Record<string, unknown>; error?: string };
