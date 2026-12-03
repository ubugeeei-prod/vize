/** Prospective shipping observer; original invoke.ts remains frozen history. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  assertNativeWitnesses,
  SAFE_ENV_KEYS,
  type NativeSample,
  type NativeWitnessMode,
} from "./invoke.ts";
import { assertNativeOutcome, negativeReceipt, type NegativeScope } from "./scoped-status.ts";
import { captureDirect, assertCaptureComplete } from "./direct-capture.ts";
import {
  withTransactionalCache,
  TRANSACTIONAL_CACHE_POLICY,
  activeTransactionalOwners,
} from "./transactional-cache.ts";
import { lifetime, type Lifetime } from "./shipping-budget.ts";
const registeredLifetimes = new WeakSet<Lifetime>();

export async function invoke(options: {
  binary: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  owner: string;
  checkWitness?: boolean;
  negativeOutcome?: NegativeScope;
  mode?: "original-gnu" | "direct-native";
  lifetime?: Lifetime;
  preserveSuccess?: boolean;
  validate?: (sample: NativeSample) => void | Promise<void>;
}): Promise<NativeSample> {
  const owner = options.lifetime ?? lifetime();
  owner.assertOpen();
  if (!registeredLifetimes.has(owner)) {
    owner.register(
      "transactional cache owners",
      { authority: "mark failed before joined native cleanup; no live scan" },
      async (reason) => {
        await Promise.allSettled(
          activeTransactionalOwners().map(async (cache) => cache.markFailed(new Error(reason))),
        );
      },
    );
    registeredLifetimes.add(owner);
  }
  assert(!(options.negativeOutcome && options.checkWitness));
  assert.equal(existsSync(options.owner), false, "fresh raw owner");
  mkdirSync(options.owner, { recursive: true });
  const allowed = new Set<string>(SAFE_ENV_KEYS);
  for (const [key, value] of Object.entries(options.env)) {
    assert(allowed.has(key), `unapproved invocation env key: ${key}`);
    assert.equal(typeof value, "string");
  }
  assert.equal(options.env.HOME, process.env.HOME);
  return withTransactionalCache(
    {
      cwd: options.cwd,
      owner: path.join(options.owner, "cache-custody"),
      preserveSuccess: options.preserveSuccess,
    },
    async (cache) => {
      const env = { ...options.env, ...cache.env };
      const release = cache.beginNativeWork();
      let run: Awaited<ReturnType<typeof captureDirect>> | undefined;
      try {
        run = await captureDirect({
          binary: options.binary,
          args: options.args,
          cwd: options.cwd,
          env,
          directory: options.owner,
          mode: options.mode ?? "original-gnu",
          owner,
        });
      } finally {
        if (run?.groupQuiescent) release();
        else
          cache.markFailed(
            new Error(
              "native group not proven quiescent; actual root remains live and cannot be scanned",
            ),
          );
      }
      assert(run);
      // Preserve status/signal/error before receipt parsing, UTF-8 or packet guards.
      cache.checkpoint({
        native: run.child,
        forced: run.forced,
        closed: run.closed,
        groupQuiescent: run.groupQuiescent,
        cleanupErrors: run.cleanupErrors,
      });
      const captured = await cache.capture();
      const nativeWitnessMode: NativeWitnessMode = options.negativeOutcome
        ? "required-negative-absence"
        : options.checkWitness
          ? "required-positive-check"
          : "not-observed";
      const rssRaw = existsSync(run.rss) ? readFileSync(run.rss, "utf8") : null;
      const last = rssRaw?.trimEnd().split("\n").at(-1);
      const peakRssKiB = last && /^\d+$/u.test(last) ? Number(last) : null;
      const receipt = path.join(options.owner, "invocation.json");
      writeFileSync(
        receipt,
        JSON.stringify(
          {
            startedAt: run.startedAt,
            nanos: run.nanos,
            peakRssKiB,
            command: run.command,
            supervisor: run.supervisor,
            child: run.child,
            rawCapture: {
              forced: run.forced,
              closed: run.closed,
              groupQuiescent: run.groupQuiescent,
              cleanupErrors: run.cleanupErrors,
              directory: options.owner,
            },
            declaredNegativeOutcome: options.negativeOutcome
              ? negativeReceipt(options.negativeOutcome)
              : null,
            stdoutSha256: run.stdoutSha256,
            stderrSha256: run.stderrSha256,
            cache: {
              policy: TRANSACTIONAL_CACHE_POLICY,
              root: cache.root,
              cwdPhysical: cache.cwdPhysical,
              roots: cache.env,
              emptyBefore: true,
              files: captured.nativeFiles,
              captureErrors: captured.captureErrors,
              custodyInventory: captured.inventoryPath,
              nativeWitness: {
                mode: nativeWitnessMode,
                supportedRootsScanned: ["VIZE_CANON_CACHE_ROOT", "XDG_CACHE_HOME", "TMPDIR"],
                namedSymlinks: captured.nativeNamedSymlinks,
                negativeNativeCredit: options.negativeOutcome ? 0 : null,
              },
            },
            timingScope:
              options.mode === "direct-native"
                ? "untimed direct native integrity; no shipping latency authority"
                : "prospective async raw-FD observer: GNU-time plus explicit foreground-timeout ownership delta; unchanged product argv and start-before-launch to actual-launcher-close clock; registration/PID bookkeeping occurs inside this boundary; cache copying/readback/parsing after timing; no cross-observer timing equivalence claimed",
          },
          null,
          2,
        ) + "\n",
      );
      assertCaptureComplete(run);
      assertNativeOutcome(
        {
          binary: options.binary,
          args: options.args,
          cwd: options.cwd,
          noColor: options.env.NO_COLOR,
        },
        { ...run.child, stdout: run.stdout, stderr: run.stderr },
        options.negativeOutcome,
      );
      assert(run.child.status !== null);
      assert.deepEqual(captured.captureErrors, []);
      assertNativeWitnesses(nativeWitnessMode, captured.nativeFiles, captured.nativeNamedSymlinks);
      if (options.mode !== "direct-native")
        assert(peakRssKiB !== null && peakRssKiB > 0 && Number.isSafeInteger(peakRssKiB));
      const decode = new TextDecoder("utf-8", { fatal: true });
      const sample = {
        nanos: run.nanos,
        peakRssKiB: peakRssKiB ?? 0,
        packet: {
          status: run.child.status,
          stdout: decode.decode(run.stdout),
          stderr: decode.decode(run.stderr),
        },
        receipt,
      };
      await options.validate?.(sample);
      owner.assertOpen();
      return sample;
    },
  );
}

export type { Packet, NativeSample } from "./invoke.ts";
