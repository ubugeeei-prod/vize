import assert from "node:assert/strict";
import { serialize } from "node:v8";
import type { FailureSink } from "./real-project-observation-rss.ts";
type Session = InstanceType<(typeof import("../../tooling/support/lsp/session.ts"))["LspSession"]>;

export interface Snapshot {
  encoding: "node:v8";
  base64: string;
  errorOwnProperties?: Array<{ name: string; base64: string }>;
}
export interface RequestObservation {
  sequence: number;
  argumentCount: number;
  method: string;
  timeoutMs: number | null;
  timeoutProvided: boolean;
  followingProvided: boolean;
  params?: Snapshot;
  startedNs: string;
  elapsedNs?: string;
  outcome?: { status: "fulfilled" | "rejected" | "threw"; value: Snapshot | null };
}
/** V8 bytes retain undefined and error types; own properties retain LspRequestError fields. */
export function snapshot(value: unknown): Snapshot {
  const result: Snapshot = { encoding: "node:v8", base64: serialize(value).toString("base64") };
  if (value instanceof Error) {
    result.errorOwnProperties = Object.getOwnPropertyNames(value).flatMap((name) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, name);
      assert.ok(descriptor !== undefined);
      if (!("value" in descriptor)) {
        // V8's Error encoding already retains its native lazy stack accessor.
        assert.equal(name, "stack", "custom error accessors cannot be observed safely");
        return [];
      }
      const ownValue: unknown = descriptor.value;
      return [{ name, base64: serialize(ownValue).toString("base64") }];
    });
    assert.equal(
      Object.getOwnPropertySymbols(value).length,
      0,
      "symbol error properties require a new observer contract",
    );
  }
  return result;
}

/** The original promise, all four arguments, resolved value and rejection identity remain intact. */
export function observeRequests(
  target: Pick<Session, "request">,
  rows: RequestObservation[],
  failure: FailureSink,
  observe: (stage: string, operation: () => void) => void,
  clock: () => bigint = process.hrtime.bigint,
): void {
  const original = target.request.bind(target);
  const note: FailureSink = (stage, error) => {
    try {
      failure(stage, error);
    } catch {
      /* Preserve original request. */
    }
  };
  const guarded = (stage: string, operation: () => void): void => {
    try {
      observe(stage, operation);
    } catch (error) {
      note(stage, error);
    }
  };
  target.request = (...args: Parameters<Session["request"]>): ReturnType<Session["request"]> => {
    let row: RequestObservation | undefined;
    guarded("request-start", () => {
      row = {
        sequence: rows.length,
        argumentCount: args.length,
        method: args[0],
        timeoutMs: args[2] ?? null,
        timeoutProvided: args.length >= 3,
        followingProvided: args.length >= 4,
        params: snapshot(args[1]),
        startedNs: "unobserved",
      };
      rows.push(row);
    });
    let started: bigint | undefined;
    guarded("request-dispatch-clock", () => {
      started = clock();
      if (row !== undefined) row.startedNs = started.toString();
    });
    const finish = (status: "fulfilled" | "rejected" | "threw", value: unknown): void => {
      guarded("request-finish", () => {
        if (row === undefined) return;
        if (started !== undefined) row.elapsedNs = (clock() - started).toString();
        row.outcome = { status, value: snapshot(value) };
      });
    };
    let pending: ReturnType<Session["request"]>;
    try {
      pending = original(...args);
    } catch (error) {
      finish("threw", error);
      throw error;
    }
    try {
      // Observe both outcomes without replacing the original promise or invoking following ourselves.
      void pending.then(
        (value) => finish("fulfilled", value),
        (error: unknown) => finish("rejected", error),
      );
    } catch (error) {
      note("request-observer-attachment", error);
    }
    return pending;
  };
}
