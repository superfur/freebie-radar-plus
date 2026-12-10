import type { Server } from "node:http";

export type ClaudeRun = (input: { bin: string; model: string; system: string; user: string; timeoutMs: number; workDir: string }) => Promise<{ text: string; usage: Record<string, number> | null }>;

export function createBridge(options?: { token?: string; model?: string; bin?: string; parallel?: number; timeoutMs?: number; workDir?: string; run?: ClaudeRun }): Server;
export function splitMessages(messages: unknown): { system?: string; user?: string; error?: string };
export const runClaude: ClaudeRun;
