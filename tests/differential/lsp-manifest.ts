import { validateNestedPolicySourceUnit } from "./lsp-nested-tsconfig-policy.ts";
import { validateNestedPackagePolicySourceUnit } from "./lsp-nested-package-policy.ts";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadProductManifest, readPinnedArtifact } from "./harness.mjs";
import { loadOriginalHighlightRequests } from "./lsp-highlight-manifest.ts";
import { loadModuleResolutionLinks } from "./lsp-module-links-manifest.ts";
import { BINDING_SESSION, loadBindingOccurrences } from "./lsp-binding-occurrences-manifest.ts";
import { sourceInspectedDialectCoverage } from "./source-dialect-coverage.ts";
import { validateLocalResolveSourceSession } from "./lsp-source-sessions.ts";
import { validateFirstFileWorkspaceSession } from "./lsp-first-file-workspace.ts";
import { validateAdmittedLinkedSession } from "./lsp-admitted-linked-editing.ts";
import { validatePendingVirtualSourceSession } from "./lsp-pending-virtual-source.ts";
import { JSX_STYLE_OPT_OUT_IDS, loadJsxStyleOptOut } from "./lsp-jsx-style-opt-out.ts";
import { validateNativeCapacitySourceSession } from "./lsp-native-capacity-session.ts";
import {
  modelBindingSourceUnitDialectInputs,
  validateModelBindingSourceUnit,
} from "./lsp-model-binding-source-unit.ts";
import { FORMATTER_BIND_POLICY_ID, loadFormatterBindPolicy } from "./lsp-formatter-bind-policy.ts";
import {
  FORMATTER_WARNING_CAPTURE_ID,
  loadFormatterWarningCapture,
} from "./lsp-formatter-warning-capture.ts";
import { FORMATTER_ON_POLICY_ID, loadFormatterOnPolicy } from "./lsp-formatter-on-policy.ts";
import { FORMATTER_SLOT_POLICY_ID, loadFormatterSlotPolicy } from "./lsp-formatter-slot-policy.ts";
import { AUTO_IMPORT_SYMLINK_ID, loadAutoImportSymlink } from "./lsp-auto-import-manifest.ts";
import {
  VERSIONED_AUTO_IMPORT_ID,
  loadVersionedAutoImport,
} from "./lsp-versioned-auto-import-manifest.ts";
import {
  VERSIONED_TEMPLATE_SUPPRESSION_ID,
  loadVersionedTemplateSuppression,
} from "./lsp-versioned-template-suppression.ts";
import type { FixtureData, LoadedLspManifest, PlannedLspFixture, LspFixture } from "./lsp-types.ts";

export const NATIVE_REASON = "native whole-product LSP adapter unavailable";
const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

/** The actual didOpen profile is authored evidence, independent of a filename. */
export function fixtureLanguageId(data: FixtureData): string {
  const languageId = data.languageId === undefined ? "vue" : data.languageId;
  assert(
    ["vue", "javascriptreact", "typescriptreact"].includes(languageId),
    "unsupported authored LSP document profile",
  );
  return languageId;
}

export function lspFixtureInventory(loaded: LoadedLspManifest) {
  const planned = loaded.manifest.cases.map(({ id, requestCount }) => ({ id, requestCount }));
  assert.deepEqual(
    loaded.cases.map(({ id, requests }) => ({ id, requestCount: requests.length })),
    planned,
    "materialized LSP fixtures must preserve the complete manifest inventory",
  );
  return planned;
}

export function safeRuntimePath(value: unknown): string {
  assert(typeof value === "string");
  assert(value.length > 0 && !path.isAbsolute(value), "relative runtime path required");
  assert(!value.includes("\\"), "runtime paths use slash separators");
  assert(value.split("/").every((part) => part !== "" && part !== "." && part !== ".."));
  return value;
}

export function loadLspManifest(manifestPath: string): LoadedLspManifest {
  const loaded = loadProductManifest(manifestPath, "lsp");
  const packRoot = path.dirname(manifestPath);
  loaded.cases = (loaded.cases as PlannedLspFixture[]).map((planned): LspFixture => {
    assert.deepEqual(planned.targets, ["stdio"]);
    const data = JSON.parse(
      readPinnedArtifact(packRoot, planned.case).toString("utf8"),
    ) as FixtureData;
    assert(Number.isSafeInteger(planned.requestCount));
    assert(data.sourceSession ? planned.requestCount === 0 : planned.requestCount > 0);
    assert.equal(data.version, 1);
    assert.equal(data.id, planned.id);
    assert.match(data.provenance.fixCommit, /^[a-f0-9]{40}$/);
    assert.equal(data.documentVersion, 1);
    fixtureLanguageId(data);
    versionedLintClient(data);
    if (Object.hasOwn(data, "openDocument")) assert.equal(data.openDocument, false);
    assert.deepEqual(
      planned.initializationOptions,
      data.initializationOptions ?? {
        editor: true,
        lint: data.method === "textDocument/codeAction",
        // This fallback runs only when the fixture omits initialization options.
        typecheck: false,
        ...(data.method === "textDocument/onTypeFormatting" ? { formatting: true } : {}),
        ...(data.method === "textDocument/codeAction" ? { codeActions: true } : {}),
      },
    );
    if (data.initializationOptions) {
      assert.deepEqual(planned.initializationOptions, data.initializationOptions);
    }
    const fixtureRoot = path.resolve(packRoot, path.dirname(planned.case.path));
    assert.equal(planned.inputs.root, path.dirname(planned.case.path));
    const rawFiles = data.files ?? (data.input ? [data.input] : []);
    assert(rawFiles.length > 0, "immutable input files are required");
    assert.deepEqual(
      planned.inputs.files,
      rawFiles.map((file) => ({
        path: file.source,
        sha256: file.sha256,
      })),
    );
    const files = rawFiles.map((file) => ({
      runtimePath: safeRuntimePath(file.runtimePath),
      bytes: readPinnedArtifact(fixtureRoot, { path: file.source, sha256: file.sha256 }),
    }));
    assert.deepEqual(
      planned.dialectCoverage,
      sourceInspectedDialectCoverage(
        data.sourceSession?.kind === "reported-model-binding-source-unit-v1"
          ? modelBindingSourceUnitDialectInputs(
              new Map(files.map((file) => [file.runtimePath, file.bytes])),
            )
          : files.map((file) => ({ filename: file.runtimePath, source: file.bytes })),
        "LSP manifest pinned authored sources",
      ),
      `dialect coverage must match pinned authored sources: ${planned.id}`,
    );
    assert.equal(new Set(files.map((file) => file.runtimePath)).size, files.length);
    const entry = safeRuntimePath(data.entry ?? data.input?.runtimePath);
    assert(
      files.some((file) => file.runtimePath === entry),
      "entry must be an immutable input",
    );
    const expected = JSON.parse(
      readPinnedArtifact(fixtureRoot, {
        path: data.expected.source,
        sha256: data.expected.sha256,
      }).toString("utf8"),
    ) as unknown;
    let requests: LspFixture["requests"];
    if (data.sourceSession) {
      const validate =
        data.sourceSession.kind === "reported-nested-package-policy-source-unit-v1"
          ? validateNestedPackagePolicySourceUnit
          : data.sourceSession.kind === "reported-nested-tsconfig-policy-source-unit-v1"
            ? validateNestedPolicySourceUnit
            : data.sourceSession.kind === "pending-virtual-source-v1"
              ? validatePendingVirtualSourceSession
              : data.sourceSession.kind === "admitted-linked-editing-v1"
                ? validateAdmittedLinkedSession
                : data.sourceSession.kind === "first-file-workspace-v1"
                  ? validateFirstFileWorkspaceSession
                  : data.sourceSession.kind === "reported-model-binding-source-unit-v1"
                    ? validateModelBindingSourceUnit
                    : data.sourceSession.kind === "native-diagnostic-capacity-v1"
                      ? validateNativeCapacitySourceSession
                      : validateLocalResolveSourceSession;
      validate(data, new Map(files.map((file) => [file.runtimePath, file.bytes])), expected);
      requests = [];
    } else if (JSX_STYLE_OPT_OUT_IDS.has(data.id)) {
      requests = loadJsxStyleOptOut(data, files, expected);
    } else if (data.id === VERSIONED_TEMPLATE_SUPPRESSION_ID) {
      requests = loadVersionedTemplateSuppression(packRoot, data, files, expected);
    } else if (data.id === VERSIONED_AUTO_IMPORT_ID) {
      requests = loadVersionedAutoImport(data, files, expected);
    } else if (data.id === AUTO_IMPORT_SYMLINK_ID) {
      requests = loadAutoImportSymlink(data, files, expected);
    } else if (data.id === FORMATTER_BIND_POLICY_ID) {
      requests = loadFormatterBindPolicy(data, files, expected);
    } else if (data.id === FORMATTER_WARNING_CAPTURE_ID) {
      requests = loadFormatterWarningCapture(repositoryRoot, data, files, expected);
    } else if (data.id === FORMATTER_ON_POLICY_ID) {
      requests = loadFormatterOnPolicy(data, files, expected);
    } else if (data.id === FORMATTER_SLOT_POLICY_ID) {
      requests = loadFormatterSlotPolicy(data, files, expected);
    } else if (data.id === BINDING_SESSION) {
      requests = loadBindingOccurrences(packRoot, data, expected);
    } else if (data.id === "lsp/fix-history/document-link-module-resolution-original") {
      requests = loadModuleResolutionLinks(data, expected);
    } else if (data.method.startsWith("$/")) {
      assert(Array.isArray(expected) && expected.length > 0, "complete protocol errors required");
      requests = (expected as LspFixture["requests"]).map((request) => {
        assert((request.method ?? data.method).startsWith("$/"));
        assert.deepEqual(
          Object.keys(request).sort(),
          request.method === undefined ? ["error", "params"] : ["error", "method", "params"],
        );
        assert(request.params !== null && typeof request.params === "object");
        assert.deepEqual(request.error, { code: -32601, message: "Method not found" });
        return request;
      });
    } else if (data.method === "workspace/symbol") {
      assert(Array.isArray(expected) && expected.length === 2);
      requests = expected.map((value: unknown) => {
        assert(value !== null && typeof value === "object");
        assert("params" in value && "result" in value);
        const params = value.params;
        assert(params !== null && typeof params === "object" && "query" in params);
        assert.deepEqual(Object.keys(params), ["query"]);
        assert.equal(typeof params.query, "string");
        assert(value.result === null || Array.isArray(value.result));
        return { params: { query: params.query }, result: value.result };
      });
      assert(Array.isArray(requests[0].result) && requests[0].result.length > 0);
      assert.equal(requests[1].result, null);
    } else if (data.method === "textDocument/documentLink") {
      assert(
        Array.isArray(expected) && expected.length === 3,
        "three original active links required",
      );
      requests = [{ params: {}, result: expected }];
    } else if (data.method === "textDocument/foldingRange") {
      assert(expected === null || (Array.isArray(expected) && expected.length > 0));
      requests = [{ params: {}, result: expected }];
    } else if (data.method === "textDocument/documentHighlight") {
      requests = loadOriginalHighlightRequests(packRoot, data, expected);
    } else if (/^textDocument\/(?:definition|declaration)$/.test(data.method)) {
      assert(
        expected !== null && typeof expected === "object" && "position" in expected,
        "navigation position and result required",
      );
      const definition = expected as { position: unknown; result: unknown };
      requests = [{ params: { position: definition.position }, result: definition.result }];
    } else if (data.method === "textDocument/references") {
      assert(
        Array.isArray(expected) && expected.length > 0,
        "complete reference request vectors required",
      );
      requests = (expected as LspFixture["requests"]).map((request) => {
        assert(request.params && "position" in request.params);
        const context = request.params.context as { includeDeclaration?: unknown } | undefined;
        assert.equal(typeof context?.includeDeclaration, "boolean");
        assert(Array.isArray(request.result), "complete authored reference locations required");
        return request;
      });
    } else if (data.method === "textDocument/completion") {
      assert(data.request, "complete authored completion parameters required");
      assert(Array.isArray(expected) && expected.length > 0, "whole completion list required");
      requests = [{ ...data.request, result: expected }];
    } else if (data.method === "textDocument/hover") {
      assert(
        Array.isArray(expected) && expected.length === 2,
        "long and short whole hovers required",
      );
      requests = (expected as { position: unknown; result: unknown }[]).map(
        ({ position, result }) => ({ params: { position }, result }),
      );
    } else if (data.method === "textDocument/documentColor") {
      assert(Array.isArray(expected) && expected.length > 0, "complete colour vectors required");
      requests = [{ params: {}, result: expected }];
    } else if (data.method === "textDocument/documentSymbol") {
      assert.equal(data.hierarchicalDocumentSymbols, true);
      const symbolCount = data.id === "lsp/regression/qualification-20261105" ? 5 : 2;
      assert(Array.isArray(expected) && expected.length === symbolCount);
      assert(data.provenance.witness, "original source custody is required");
      readPinnedArtifact(packRoot, data.provenance.witness);
      requests = [{ params: {}, result: expected }];
    } else if (data.method === "textDocument/codeAction") {
      if (data.request) {
        assert(Array.isArray(expected) && expected.length >= 2, "fix and suppression required");
        const actions = expected as Array<{ isPreferred?: unknown; title?: unknown }>;
        assert(
          actions.some((action) => action.isPreferred === true),
          "preferred fix required",
        );
        assert(
          actions.some(
            (action) =>
              action.isPreferred === false &&
              typeof action.title === "string" &&
              action.title.startsWith("Suppress with @vize:forget"),
          ),
          "suppression required",
        );
        requests = [{ ...data.request, result: expected }];
      } else {
        assert(Array.isArray(expected) && expected.length === 2, "both actions are required");
        requests = expected as LspFixture["requests"];
      }
    } else if (data.method === "textDocument/linkedEditingRange") {
      assert(
        Array.isArray(expected) && expected.length > 0,
        "authored linked-editing requests required",
      );
      requests = (expected as { position: unknown; result: unknown }[]).map(
        ({ position, result }) => ({ params: { position }, result }),
      );
    } else if (data.method === "textDocument/moniker") {
      assert(Array.isArray(expected) && expected.length > 0, "positioned monikers required");
      requests = (expected as { position: unknown; result: unknown }[]).map(
        ({ position, result }) => ({ params: { position }, result }),
      );
    } else if (data.method === "textDocument/rename") {
      assert(
        Array.isArray(expected) && expected.length === 2,
        "prepare-rename and rename responses are required",
      );
      const [prepare, rename] = expected as Array<{
        method: string;
        params: Record<string, unknown>;
        result: unknown;
      }>;
      assert(prepare && rename);
      assert.equal(prepare.method, "textDocument/prepareRename");
      assert.equal(rename.method, "textDocument/rename");
      requests = [prepare, rename];
    } else if (data.method === "textDocument/formatting") {
      assert.equal(data.id, "lsp/regression/editor-import-sorting-6098");
      assert.deepEqual(data.options, { tabSize: 2, insertSpaces: true });
      assert(Array.isArray(expected) && expected.length === 1, "whole document edit required");
      requests = [{ params: { options: data.options }, result: expected }];
    } else if (data.method === "textDocument/rangeFormatting") {
      assert(
        [
          "lsp/regression/art-range-formatting-6098",
          "lsp/regression/formatter-block-identity-6098",
        ].includes(data.id),
        `unregistered range-formatting fixture: ${data.id}`,
      );
      assert(data.request, "complete authored range parameters required");
      assert(
        Array.isArray(expected) && expected.length === 1,
        "whole formatted block content edit required",
      );
      requests = [{ ...data.request, result: expected }];
    } else {
      assert.equal(data.method, "textDocument/onTypeFormatting", "unregistered LSP method");
      assert.deepEqual(data.options, { tabSize: 2, insertSpaces: true });
      assert(Array.isArray(expected) && expected.length > 0, "on-type controls required");
      const expectedCount =
        data.id === "lsp/fix-history/on-type-crlf"
          ? 4
          : data.id === "lsp/regression/formatter-whitespace-entries-10031"
            ? 1
            : assert.fail(`unregistered on-type fixture: ${data.id}`);
      assert.equal(expected.length, expectedCount, "all authored on-type controls required");
      requests = (expected as { position: unknown; ch: string; result: unknown }[]).map(
        ({ position, ch, result }) => ({
          params: { position, ch, options: data.options },
          result,
        }),
      );
    }
    assert.equal(requests.length, planned.requestCount, "all authored requests must be planned");
    return { ...planned, data, files, entry, requests };
  });
  const result = loaded as LoadedLspManifest;
  lspFixtureInventory(result);
  return result;
}

export function materializeWorkspace(value: unknown, workspaceUri: string): unknown {
  if (typeof value === "string") return value.replaceAll("${workspace}", workspaceUri);
  if (Array.isArray(value)) return value.map((item) => materializeWorkspace(item, workspaceUri));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key.replaceAll("${workspace}", workspaceUri),
        materializeWorkspace(item, workspaceUri),
      ]),
    );
  }
  return value;
}

export const INITIALIZE_CAPABILITIES = {
  textDocument: {
    completion: { completionItem: { documentationFormat: ["markdown", "plaintext"] } },
  },
};

export function initializeCapabilities(fixture: LspFixture) {
  const versioned = versionedLintClient(fixture.data);
  if (fixture.data.method !== "textDocument/documentSymbol") {
    return versioned
      ? {
          ...INITIALIZE_CAPABILITIES,
          workspace: { workspaceEdit: { documentChanges: true } },
        }
      : INITIALIZE_CAPABILITIES;
  }
  assert.equal(fixture.data.hierarchicalDocumentSymbols, true);
  return {
    textDocument: {
      ...INITIALIZE_CAPABILITIES.textDocument,
      documentSymbol: { hierarchicalDocumentSymbolSupport: true },
    },
  };
}

function versionedLintClient(data: FixtureData): boolean {
  if (data.workspaceEditDocumentChanges === undefined) return false;
  assert.equal(data.workspaceEditDocumentChanges, true, "explicit versioned edit client required");
  assert.equal(
    data.method,
    "textDocument/codeAction",
    "versioned edit fixture requires code actions",
  );
  return true;
}
