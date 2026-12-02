import { object, strings, natural } from "./schema.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

type Plan = {
  seeds: Record<string, string>;
  controls: Record<string, { random: number[]; bits4: number[] }>;
  shuffle15: number[];
  choices20: number[];
};
const input: unknown = JSON.parse(
  readFileSync(new URL("./random-states.json", import.meta.url), "utf8"),
);
function isPlan(value: unknown): value is Plan {
  if (!object(value) || !object(value.seeds) || !object(value.controls)) return false;
  if (
    !["20261203", "8416874"].every((seed) => {
      const state = value.seeds;
      const controls = value.controls;
      if (!object(state) || !object(controls)) return false;
      const text = state[seed],
        entry = controls[seed];
      return (
        typeof text === "string" &&
        /^[A-Za-z0-9+/]+={0,2}$/u.test(text) &&
        Buffer.from(text, "base64").length === 2496 &&
        object(entry) &&
        Array.isArray(entry.random) &&
        entry.random.length === 5 &&
        entry.random.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 1) &&
        Array.isArray(entry.bits4) &&
        entry.bits4.length === 10 &&
        entry.bits4.every((n) => natural(n) && n < 16)
      );
    })
  )
    return false;
  return (
    Array.isArray(value.shuffle15) &&
    value.shuffle15.length === 15 &&
    value.shuffle15.every((n) => natural(n) && n < 15) &&
    new Set(value.shuffle15).size === 15 &&
    Array.isArray(value.choices20) &&
    value.choices20.length === 20 &&
    value.choices20.every((n) => natural(n) && n < 15)
  );
}
assert(isPlan(input), "invalid frozen random state schema");
const plan = input;

// Preserve the original plan exactly: integer-seeded MT19937, CPython's
// 53-bit float, getrandbits rejection shuffle, and choices multiplication.
export class Random {
  private readonly state: Uint32Array;
  private index = 624;

  constructor(seed: 20261203 | 8416874) {
    const encoded = plan.seeds[String(seed)];
    assert.ok(encoded);
    const bytes = Buffer.from(encoded, "base64");
    assert.equal(bytes.length, 624 * 4);
    this.state = Uint32Array.from({ length: 624 }, (_, index) => bytes.readUInt32LE(index * 4));
  }

  private word(): number {
    if (this.index >= 624) {
      for (let index = 0; index < 624; index++) {
        const value =
          (this.state[index]! & 0x80000000) | (this.state[(index + 1) % 624]! & 0x7fffffff);
        this.state[index] =
          this.state[(index + 397) % 624]! ^ (value >>> 1) ^ (value & 1 ? 0x9908b0df : 0);
      }
      this.index = 0;
    }
    let value = this.state[this.index++]!;
    value ^= value >>> 11;
    value ^= (value << 7) & 0x9d2c5680;
    value ^= (value << 15) & 0xefc60000;
    return (value ^ (value >>> 18)) >>> 0;
  }

  random(): number {
    return ((this.word() >>> 5) * 67108864 + (this.word() >>> 6)) / 9007199254740992;
  }

  bits4(): number {
    return this.word() >>> 28;
  }

  shuffle<T>(values: T[]): void {
    for (let index = values.length - 1; index > 0; index--) {
      const count = index + 1;
      const bits = Math.floor(Math.log2(count)) + 1;
      let selected: number;
      do selected = this.word() >>> (32 - bits);
      while (selected >= count);
      [values[index], values[selected]] = [values[selected]!, values[index]!];
    }
  }
}

export function assertRandomPlan(): void {
  for (const seed of [20261203, 8416874] as const) {
    const floats = new Random(seed);
    const bits = new Random(seed);
    assert.deepEqual(
      Array.from({ length: 5 }, () => floats.random()),
      plan.controls[String(seed)]!.random,
    );
    assert.deepEqual(
      Array.from({ length: 10 }, () => bits.bits4()),
      plan.controls[String(seed)]!.bits4,
    );
  }
  const shuffled = Array.from({ length: 15 }, (_, index) => index);
  new Random(20261203).shuffle(shuffled);
  assert.deepEqual(shuffled, plan.shuffle15);
  const choices = new Random(8416874);
  assert.deepEqual(
    Array.from({ length: 20 }, () => Math.floor(choices.random() * 15)),
    plan.choices20,
  );
}
