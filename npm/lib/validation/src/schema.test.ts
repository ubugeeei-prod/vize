import { effectScope } from "vue";
import { expect, it } from "vitest";
import { render } from "vitest-browser-vue";

import { runMuseaPlay, runMuseaPreviewPlay } from "../../../../tools/support/lib/musea-browser.ts";
import {
  issuePath,
  parse,
  validate,
  ValidationError,
  type StandardSchema,
  type ValidationResult,
} from "./schema.ts";
import { useValidation } from "./use-validation.ts";
import ValidationExample from "./use-validation-example.vue";
import { validInput } from "./use-validation.play.ts";

const integer: StandardSchema<string, number> = {
  "~standard": {
    version: 1,
    vendor: "fixture",
    validate: (value) =>
      typeof value === "string" && /^\d+$/.test(value)
        ? { value: Number(value) }
        : { issues: [{ message: "Enter a positive integer", path: ["amount"] }] },
  },
};

it("retains transformed output, original issue identity, and empty failure arrays", async () => {
  expect(await parse(integer, "42")).toBe(42);
  expect(await validate(integer, "no")).toEqual({
    issues: [{ message: "Enter a positive integer", path: ["amount"] }],
  });
  const issues = [{ message: "Invalid" }];
  const failure: StandardSchema = {
    "~standard": { version: 1, vendor: "fixture", validate: async () => ({ issues }) },
  };
  expect((await validate(failure, 0)).issues).toBe(issues);
  await expect(parse(failure, 0)).rejects.toMatchObject({ name: "ValidationError", issues });
  await expect(
    parse({ "~standard": { version: 1, vendor: "fixture", validate: () => ({ issues: [] }) } }, 0),
  ).rejects.toBeInstanceOf(ValidationError);
});

it("normalizes paths without losing dots, symbols, or numerical array indices", () => {
  const symbol = Symbol("field");
  expect(
    issuePath({ message: "bad", path: ["user.name", { key: "items" }, { key: 0 }, symbol] }),
  ).toEqual(["user.name", "items", 0, symbol]);
  expect(issuePath({ message: "root" })).toEqual([]);
});

it("propagates validator exceptions without treating them as user input errors", async () => {
  const error = new Error("Validator unavailable");
  const schema: StandardSchema = {
    "~standard": {
      version: 1,
      vendor: "fixture",
      validate: () => {
        throw error;
      },
    },
  };
  await expect(validate(schema, "value")).rejects.toBe(error);
  const state = useValidation(schema);
  await expect(state.validate("value")).rejects.toBe(error);
  expect(state.error.value).toBe(error);
  expect(state.issues.value).toEqual([]);
  expect(state.pending.value).toBe(false);
});

it("keeps the latest asynchronous result and invalidates pending state on reset and disposal", async () => {
  const resolvers: ((result: ValidationResult<number>) => void)[] = [];
  const schema: StandardSchema<string, number> = {
    "~standard": {
      version: 1,
      vendor: "fixture",
      validate: () => new Promise((resolve) => resolvers.push(resolve)),
    },
  };
  const scope = effectScope();
  const state = scope.run(() => useValidation(schema))!;
  const first = state.validate("1");
  const second = state.validate("2");
  resolvers[1]!({ value: 2 });
  await second;
  resolvers[0]!({ issues: [{ message: "old" }] });
  await first;
  expect(state.result.value).toEqual({ value: 2 });
  expect(state.issues.value).toEqual([]);
  const third = state.validate("3");
  state.reset();
  resolvers[2]!({ value: 3 });
  await third;
  expect(state.result.value).toBeUndefined();
  expect(state.pending.value).toBe(false);
  const fourth = state.validate("4");
  scope.stop();
  resolvers[3]!({ value: 4 });
  await fourth;
  expect(state.result.value).toBeUndefined();
  await expect(state.validate("5")).rejects.toThrow("disposed");
});

it("does not expose an older validation exception while a newer call is pending", async () => {
  let fail!: (error: unknown) => void;
  let finish!: (value: ValidationResult<number>) => void;
  let count = 0;
  const schema: StandardSchema<unknown, number> = {
    "~standard": {
      version: 1,
      vendor: "example",
      validate: () =>
        count++ === 0
          ? new Promise<ValidationResult<number>>((_resolve, reject) => {
              fail = reject;
            })
          : new Promise<ValidationResult<number>>((resolve) => {
              finish = resolve;
            }),
    },
  };
  const state = useValidation(schema);
  const older = state.validate("old").catch((error: unknown) => error);
  const latest = state.validate("new");
  const error = new Error("older failure");
  fail(error);
  expect(await older).toBe(error);
  expect(state.pending.value).toBe(true);
  expect(state.error.value).toBeUndefined();
  finish({ issues: [] });
  await latest;
  expect(state.result.value?.issues).toEqual([]);
  expect(state.pending.value).toBe(false);
});

it("runs the authored validation Musea interaction", async () => {
  const screen = await render(ValidationExample);
  await runMuseaPlay(validInput, screen.container);
});

it("runs the exact Musea preview context in a native browser", async () => {
  const screen = await render(ValidationExample);
  await runMuseaPreviewPlay(validInput, screen.container);
});
