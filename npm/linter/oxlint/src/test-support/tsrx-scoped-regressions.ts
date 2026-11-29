import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { PatinaDiagnostic } from "../model.js";

type Packet = { code?: string; filename: string };
type Report = { diagnostics: Packet[]; number_of_files: number; number_of_rules: number };
type Result = { status: number | null; stdout: string; stderr: string };
type Base = { ignorePatterns: string[]; [key: string]: unknown };
type Oracle = {
  lintPatinaSfc(
    source: string,
    options: {
      filename: string;
      preset: string;
      helpLevel: string;
      enabledRules: string[];
    },
  ): { diagnostics: PatinaDiagnostic[] };
};

/** Runs inside the existing installed-host test's real consumer project. */
export function checkScopedTsrxRegressions(
  root: string,
  invoke: (entry: string, args: string[]) => Result,
  engine: string,
  cli: string,
  base: Base,
  native: Oracle,
  enabledRules: string[],
  expected: (
    file: string,
    text: string,
    diagnostics: PatinaDiagnostic[],
    help: "full",
  ) => unknown[],
): void {
  const configFile = path.join(root, ".oxlintrc.json");
  const configBytes = fs.readFileSync(configFile, "utf8");
  const sources = new Map([
    ["src/Panel.tsrx", 'export function Panel() @{\n  <img src="é🙂" />\n}\n'],
    [
      "src/Panel.tsrx.vue",
      '<script setup>debugger;</script>\n<template><img src="é🙂" /></template>\n',
    ],
    ["src/nested/Panel.tsrx", 'export function Nested() @{\n  <img src="nested" />\n}\n'],
  ]);
  const nested = path.join(root, "src/nested");
  const nestedConfig = path.join(nested, ".oxlintrc.json");
  const nestedBytes = '{"rules":{"vize/a11y/alt-text":"off"}}\n';
  const foreign = (report: Report) =>
    report.diagnostics.filter((packet) => !packet.code?.startsWith("vize("));
  const normalArgs = ["-f", "json", "--threads", "1"];
  const oracle = (file: string) => {
    const text = sources.get(file)!;
    return expected(
      file,
      text,
      native.lintPatinaSfc(text, {
        filename: path.join(root, file),
        preset: "incremental",
        helpLevel: "full",
        enabledRules,
      }).diagnostics,
      "full",
    );
  };
  const run = (args: string[]) => {
    const stock = invoke(engine, args);
    const wrapper = invoke(cli, args);
    return {
      stock,
      wrapper,
      before: JSON.parse(stock.stdout) as Report,
      after: JSON.parse(wrapper.stdout) as Report,
    };
  };
  fs.mkdirSync(nested);
  for (const [file, text] of sources) fs.writeFileSync(path.join(root, file), text);
  fs.writeFileSync(nestedConfig, nestedBytes);
  try {
    fs.writeFileSync(configFile, JSON.stringify(base));
    const pair = ["src/Panel.tsrx", "src/Panel.tsrx.vue"];
    for (const files of [pair, [...pair].reverse()]) {
      const { stock, wrapper, before, after } = run([...normalArgs, ...files]);
      assert.equal(wrapper.status, stock.status);
      assert.equal(wrapper.stderr, "");
      assert.deepEqual(foreign(after), foreign(before), "whole normal Vue/core packets stay exact");
      for (const file of pair)
        assert.deepEqual(
          after.diagnostics.filter(
            (packet) => packet.filename === file && packet.code?.startsWith("vize("),
          ),
          oracle(file),
          "complete original Vue and TSRX packets keep their own coordinates",
        );
      assert.equal(after.number_of_files, before.number_of_files + 1);
      assert.equal(after.number_of_rules, before.number_of_rules + 1);
      assert.doesNotMatch(wrapper.stdout, /oxlint-vize-|carrier\.vue/u);
    }
    const ignoredPair = run([...normalArgs, "--ignore-pattern", pair[0], ...pair]);
    assert.equal(ignoredPair.wrapper.stderr, "");
    assert.deepEqual(foreign(ignoredPair.after), foreign(ignoredPair.before));
    assert.equal(ignoredPair.after.number_of_files, ignoredPair.before.number_of_files);
    assert.equal(
      ignoredPair.after.diagnostics.some((packet) => packet.filename === pair[0]),
      false,
    );
    assert.deepEqual(
      ignoredPair.after.diagnostics.filter(
        (packet) => packet.filename === pair[1] && packet.code?.startsWith("vize("),
      ),
      oracle(pair[1]),
    );

    const targets = ["src/Original.ts", "src/Original.vue", "src/nested/Panel.tsrx"];
    const discovered = run([...normalArgs, ...targets]);
    assert.equal(discovered.wrapper.status, 1);
    assert.match(discovered.wrapper.stderr, /nested configuration/u);
    assert.match(discovered.wrapper.stderr, /vize lint/u);
    assert.deepEqual(
      discovered.after.diagnostics,
      discovered.before.diagnostics,
      "nested refusal retains the complete stock normal Vue/core report",
    );
    assert.equal(discovered.after.number_of_files, discovered.before.number_of_files);
    assert.equal(discovered.after.number_of_rules, discovered.before.number_of_rules);

    const explicit = run([...normalArgs, "-c", configFile, ...targets]);
    assert.equal(explicit.wrapper.stderr, "");
    assert.equal(explicit.wrapper.status, explicit.stock.status);
    assert.deepEqual(foreign(explicit.after), foreign(explicit.before));
    assert.deepEqual(
      explicit.after.diagnostics.filter(
        (packet) => packet.filename === targets[2] && packet.code?.startsWith("vize("),
      ),
      oracle(targets[2]),
      "explicit root config retains its existing no-nested-discovery contract",
    );
    assert.equal(explicit.after.number_of_files, explicit.before.number_of_files + 1);
    const ignoredNested = run([...normalArgs, "--ignore-pattern", targets[2], ...targets]);
    assert.equal(ignoredNested.wrapper.stderr, "");
    assert.deepEqual(foreign(ignoredNested.after), foreign(ignoredNested.before));
    assert.equal(ignoredNested.after.number_of_files, ignoredNested.before.number_of_files);
    assert.equal(
      ignoredNested.after.diagnostics.some((packet) => packet.filename === targets[2]),
      false,
    );
    assert.equal(fs.readFileSync(configFile, "utf8"), JSON.stringify(base));
    assert.equal(fs.readFileSync(nestedConfig, "utf8"), nestedBytes);
    for (const [file, text] of sources)
      assert.equal(fs.readFileSync(path.join(root, file), "utf8"), text);
  } finally {
    fs.writeFileSync(configFile, configBytes);
    for (const file of ["src/Panel.tsrx", "src/Panel.tsrx.vue"])
      fs.unlinkSync(path.join(root, file));
    fs.rmSync(nested, { recursive: true, force: true });
  }
}
