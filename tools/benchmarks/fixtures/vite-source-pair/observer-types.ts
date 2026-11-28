import assert from "node:assert/strict";

export interface CompileCounts {
  calls: number;
  files: number;
}

export interface NativeCompilePacket {
  method: string;
  argsJson: string;
  files: string[];
}

declare global {
  var __nativeCompiles: CompileCounts | undefined;
  var __vueCompiles: CompileCounts | undefined;
  var __nativeCompilePackets: NativeCompilePacket[] | undefined;
}

export type NativeFunction = (this: unknown, ...args: unknown[]) => unknown;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNativeFunction(value: unknown): value is NativeFunction {
  return typeof value === "function";
}

export function nativeRecord(value: unknown): Record<string, unknown> {
  assert.ok(isRecord(value));
  return value;
}

export function nativeFunction(value: unknown): NativeFunction {
  assert.ok(isNativeFunction(value));
  return value;
}

export function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

export function compileFiles(input: unknown, options: unknown): string[] {
  if (isUnknownArray(input))
    return input.map((file) => {
      const record = nativeRecord(file);
      assert.ok(typeof record.path === "string", "every batch input needs its source path");
      return record.path;
    });
  const record = nativeRecord(options);
  assert.ok(typeof record.filename === "string", "every single compile needs its source path");
  return [record.filename];
}
