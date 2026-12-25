/**
 * Art module generation for Musea.
 *
 * Generates the virtual ES modules that represent parsed `.art.vue` files,
 * including variant component definitions and script setup handling.
 */

import path from "node:path";

import type { ArtFileInfo } from "./types/index.js";
import type { MuseaVueVersion } from "./types/plugin.js";
import { isLegacyVueVersion } from "./vue-version.js";
import { variantComponentNames } from "./variant-bindings.js";
import { emitLegacyVariant } from "./art-module-vue2.js";
import { resolveArtComponent } from "./art-component.js";
import { artScopeAttribute } from "./art-style.js";
import { artStyleRequestId } from "./art-style-module.js";

/**
 * Extract the content of the first <script setup> block from a Vue SFC source.
 */
export function extractScriptSetupContent(source: string): string | undefined {
  const match = source.match(/<script\s+[^>]*setup[^>]*>([\s\S]*?)<\/script>/);
  return match?.[1]?.trim();
}

export function extractScriptSetupIsolated(source: string): boolean {
  const match = source.match(/<script\s+([^>]*)\bsetup\b([^>]*)>/);
  if (!match) return true;
  const attrs = `${match[1] ?? ""} ${match[2] ?? ""}`;
  const isolate = attrs.match(/\bisolate\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/);
  return (isolate?.[1] ?? isolate?.[2] ?? isolate?.[3]) !== "false";
}

function resolveRelativeSpecifier(specifier: string, artDir: string): string {
  if (!specifier.startsWith(".")) {
    return specifier;
  }

  return path.resolve(artDir, specifier);
}

export function rewriteRelativeImportStatement(statement: string, artDir: string): string {
  const rewrittenFromImports = statement.replace(
    /\bfrom\s+(?:"([^"]+)"|'([^']+)')/g,
    (_match, doubleQuoted: string | undefined, singleQuoted: string | undefined) => {
      const quote = doubleQuoted === undefined ? "'" : '"';
      return `from ${quote}${resolveRelativeSpecifier(doubleQuoted ?? singleQuoted ?? "", artDir)}${quote}`;
    },
  );

  return rewrittenFromImports.replace(
    /^(\s*import\s+)(?:"([^"]+)"|'([^']+)')(\s*;?\s*)$/s,
    (
      _match,
      prefix: string,
      doubleQuoted: string | undefined,
      singleQuoted: string | undefined,
      suffix: string,
    ) => {
      const quote = doubleQuoted === undefined ? "'" : '"';
      return `${prefix}${quote}${resolveRelativeSpecifier(doubleQuoted ?? singleQuoted ?? "", artDir)}${quote}${suffix}`;
    },
  );
}

function countCharBalance(source: string, openChar: string, closeChar: string): number {
  let balance = 0;
  for (const char of source) {
    if (char === openChar) balance++;
    else if (char === closeChar) balance--;
  }
  return balance;
}

function isCompleteImportStatement(statement: string): boolean {
  const trimmed = statement.trim();
  if (!trimmed.startsWith("import ")) {
    return false;
  }

  if (countCharBalance(statement, "{", "}") > 0) {
    return false;
  }

  return (
    /^import\s+[\s\S]+?\s+from\s+(?:"[^"]+"|'[^']+')\s*;?$/s.test(trimmed) ||
    /^import\s+(?:"[^"]+"|'[^']+')\s*;?$/s.test(trimmed)
  );
}

function splitTopLevelCommaList(source: string): string[] {
  const parts: string[] = [];
  let current = "";
  let braceDepth = 0;
  let bracketDepth = 0;
  let parenDepth = 0;

  for (const char of source) {
    if (char === "," && braceDepth === 0 && bracketDepth === 0 && parenDepth === 0) {
      const trimmed = current.trim();
      if (trimmed) {
        parts.push(trimmed);
      }
      current = "";
      continue;
    }

    current += char;

    if (char === "{") braceDepth++;
    else if (char === "}") braceDepth--;
    else if (char === "[") bracketDepth++;
    else if (char === "]") bracketDepth--;
    else if (char === "(") parenDepth++;
    else if (char === ")") parenDepth--;
  }

  const trimmed = current.trim();
  if (trimmed) {
    parts.push(trimmed);
  }

  return parts;
}

function collectImportedNames(statement: string, returnNames: Set<string>): void {
  const normalized = statement.replace(/\s+/g, " ").trim().replace(/;$/, "");
  const fromMatch = normalized.match(/^import\s+(type\s+)?(.+?)\s+from\s+(?:"[^"]+"|'[^']+')$/);

  if (!fromMatch) {
    return;
  }

  if (fromMatch[1]) {
    return;
  }

  const specifiers = fromMatch[2].trim();
  const specifierParts = splitTopLevelCommaList(specifiers);
  const defaultOrNamespace = specifierParts[0]?.trim() ?? "";
  const trailing = specifierParts.slice(1).join(", ").trim();

  if (defaultOrNamespace && !defaultOrNamespace.startsWith("{")) {
    const namespaceMatch = defaultOrNamespace.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
    if (namespaceMatch) {
      returnNames.add(namespaceMatch[1]);
    } else if (!defaultOrNamespace.startsWith("type ")) {
      returnNames.add(defaultOrNamespace);
    }
  }

  const namedBlock = defaultOrNamespace.startsWith("{")
    ? defaultOrNamespace
    : trailing.startsWith("{")
      ? trailing
      : "";

  if (!namedBlock) {
    return;
  }

  const namedContent = namedBlock.slice(1, -1);
  for (const part of splitTopLevelCommaList(namedContent)) {
    const trimmed = part.trim();
    if (!trimmed || trimmed.startsWith("type ")) {
      continue;
    }

    const alias = trimmed
      .split(/\s+as\s+/)
      .pop()
      ?.trim();
    if (alias) {
      returnNames.add(alias);
    }
  }
}

export function importDeclaresName(statement: string, name: string): boolean {
  const names = new Set<string>();
  collectImportedNames(statement, names);
  return names.has(name);
}

function collectObjectDestructuredNames(statement: string, returnNames: Set<string>): void {
  const match = statement.match(/^(?:export\s+)?(?:const|let|var)\s+\{([\s\S]*?)\}\s*=/);
  if (!match) {
    return;
  }

  for (const part of splitTopLevelCommaList(match[1])) {
    let name = part.trim();
    if (!name) {
      continue;
    }

    if (name.startsWith("...")) {
      name = name.slice(3).trim();
    } else if (name.includes(":")) {
      name = name.split(":").pop()!.trim();
    } else if (name.includes("=")) {
      name = name.split("=")[0].trim();
    }

    if (name.includes("=")) {
      name = name.split("=")[0].trim();
    }

    if (/^[A-Za-z_$][\w$]*$/.test(name)) {
      returnNames.add(name);
    }
  }
}

function collectArrayDestructuredNames(statement: string, returnNames: Set<string>): void {
  const match = statement.match(/^(?:export\s+)?(?:const|let|var)\s+\[([\s\S]*?)\]\s*=/);
  if (!match) {
    return;
  }

  for (const part of splitTopLevelCommaList(match[1])) {
    let name = part.trim();
    if (!name) {
      continue;
    }

    if (name.startsWith("...")) {
      name = name.slice(3).trim();
    }

    if (name.includes("=")) {
      name = name.split("=")[0].trim();
    }

    if (/^[A-Za-z_$][\w$]*$/.test(name)) {
      returnNames.add(name);
    }
  }
}

function collectTopLevelReturnNames(setupBody: string[], returnNames: Set<string>): void {
  let braceDepth = 0;

  for (let i = 0; i < setupBody.length; i++) {
    const line = setupBody[i];
    const trimmed = line.trim();

    if (braceDepth === 0) {
      if (/^(?:export\s+)?(?:const|let|var)\s+\{/.test(trimmed)) {
        const statementLines = [line];
        let balance =
          countCharBalance(line, "{", "}") +
          countCharBalance(line, "[", "]") +
          countCharBalance(line, "(", ")");

        while (balance > 0 && i + 1 < setupBody.length) {
          i++;
          statementLines.push(setupBody[i]);
          balance +=
            countCharBalance(setupBody[i], "{", "}") +
            countCharBalance(setupBody[i], "[", "]") +
            countCharBalance(setupBody[i], "(", ")");
        }

        collectObjectDestructuredNames(statementLines.join("\n"), returnNames);
        continue;
      }

      if (/^(?:export\s+)?(?:const|let|var)\s+\[/.test(trimmed)) {
        const statementLines = [line];
        let balance =
          countCharBalance(line, "{", "}") +
          countCharBalance(line, "[", "]") +
          countCharBalance(line, "(", ")");

        while (balance > 0 && i + 1 < setupBody.length) {
          i++;
          statementLines.push(setupBody[i]);
          balance +=
            countCharBalance(setupBody[i], "{", "}") +
            countCharBalance(setupBody[i], "[", "]") +
            countCharBalance(setupBody[i], "(", ")");
        }

        collectArrayDestructuredNames(statementLines.join("\n"), returnNames);
        continue;
      }

      const constMatch = trimmed.match(/^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/);
      if (constMatch) {
        returnNames.add(constMatch[1]);
      }

      const functionMatch = trimmed.match(
        /^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/,
      );
      if (functionMatch) {
        returnNames.add(functionMatch[1]);
      }

      const classMatch = trimmed.match(/^(?:export\s+)?class\s+([A-Za-z_$][\w$]*)\b/);
      if (classMatch) {
        returnNames.add(classMatch[1]);
      }
    }

    braceDepth += countCharBalance(line, "{", "}");
  }
}

/**
 * Parse script setup content into imports and setup body.
 * Returns the import lines, setup body lines, and all identifiers to expose.
 */
export function parseScriptSetupForArt(content: string): {
  imports: string[];
  setupBody: string[];
  returnNames: string[];
  defineArtComponentName?: string;
  defineArtComponentSource?: string;
  defineArtComponentImport?: string;
} {
  const lines = content.split("\n");
  const imports: string[] = [];
  const setupBody: string[] = [];
  const returnNames: Set<string> = new Set();
  let currentImport: string[] | null = null;
  const defineArtComponent = extractDefineArtComponent(content);
  let artMacroBalance = 0;

  for (const line of lines) {
    const trimmed = line.trim();

    if (artMacroBalance > 0) {
      artMacroBalance += countCharBalance(line, "(", ")");
      continue;
    }

    if (currentImport) {
      currentImport.push(line);
      const statement = currentImport.join("\n");
      if (isCompleteImportStatement(statement)) {
        imports.push(statement);
        collectImportedNames(statement, returnNames);
        currentImport = null;
      }
      continue;
    }

    if (trimmed.startsWith("import ")) {
      currentImport = [line];
      const statement = currentImport.join("\n");
      if (isCompleteImportStatement(statement)) {
        imports.push(statement);
        collectImportedNames(statement, returnNames);
        currentImport = null;
      }
      continue;
    }

    if (isArtMacroLine(trimmed)) {
      artMacroBalance = Math.max(0, countCharBalance(line, "(", ")"));
      continue;
    }

    setupBody.push(line);
  }

  if (currentImport) {
    const statement = currentImport.join("\n");
    imports.push(statement);
    collectImportedNames(statement, returnNames);
  }

  collectTopLevelReturnNames(setupBody, returnNames);

  if (/\bdefinePlay\s*\(/.test(content)) {
    setupBody.unshift("const definePlay = (play) => play;");
    returnNames.delete("definePlay");
  }

  // Remove 'type' keyword imports and common Vue utilities that shouldn't be returned
  returnNames.delete("type");
  if (defineArtComponent.name) {
    returnNames.delete(defineArtComponent.name);
  }

  if (defineArtComponent.legacySource) {
    throw new Error(
      `defineArt(${JSON.stringify(defineArtComponent.legacySource)}, …) is no longer supported. ` +
        `Import the component and call defineArt(Component, …) instead.`,
    );
  }

  const componentImport = defineArtComponent.name
    ? imports.find((statement) => importDeclaresName(statement, defineArtComponent.name!))
    : undefined;
  if (defineArtComponent.name && !componentImport) {
    throw new Error(
      `defineArt(${defineArtComponent.name}, …) must receive a component imported in the same <script setup>.`,
    );
  }
  const componentSource = componentImport
    ?.replace(/\s+/g, " ")
    .match(/\bfrom\s+(?:"([^"]+)"|'([^']+)')/);

  return {
    imports,
    setupBody,
    returnNames: [...returnNames],
    defineArtComponentName: defineArtComponent.name,
    defineArtComponentSource: componentSource?.[1] ?? componentSource?.[2],
    defineArtComponentImport: componentImport,
  };
}

function extractDefineArtComponent(content: string): { name?: string; legacySource?: string } {
  const sourceMatch = content.match(/\bdefineArt\s*\(\s*(['"])([^'"]+)\1/);
  if (sourceMatch) {
    return { legacySource: sourceMatch[2] };
  }

  const identifierMatch = content.match(/\bdefineArt\s*\(\s*([A-Za-z_$][\w$]*)/);
  return { name: identifierMatch?.[1] };
}

function isArtMacroLine(trimmed: string): boolean {
  return /\b(?:defineArt|defineArtMeta)\s*\(/u.test(trimmed);
}

interface GenerateArtModuleOptions {
  /** Legacy galleries keep runtime-compiled templates; see the Vue 2 branch below. */
  vueVersion?: MuseaVueVersion;
  root?: string;
  scanRoots?: string[];
}

export function generateArtModule(
  art: ArtFileInfo,
  filePath: string,
  options: GenerateArtModuleOptions = {},
): string {
  const scriptSetup = art.scriptSetupContent
    ? parseScriptSetupForArt(art.scriptSetupContent)
    : null;
  const component = resolveArtComponent(art, filePath, scriptSetup, {
    root: options.root,
    scanRoots: options.scanRoots,
  });
  const { componentImportPath, componentTagName, componentBindingName } = component;

  const hasSetupBody = scriptSetup?.setupBody.some((line) => line.trim().length > 0) ?? false;
  const hasSetup = !!scriptSetup && (hasSetupBody || scriptSetup.returnNames.length > 0);

  let code = `
// Auto-generated module for: ${path.basename(filePath)}
`;

  const styles =
    art.styleBlockDetails ??
    art.styleBlocks?.map((content) => ({ content, lang: "css", scoped: false })) ??
    [];
  const scopeAttr = styles.some((style) => style.scoped) ? artScopeAttribute(filePath) : undefined;
  for (const [index, style] of styles.entries()) {
    code += `import ${JSON.stringify(artStyleRequestId(filePath, index, style, scopeAttr))};\n`;
  }

  // Vue 2 variants stay runtime-compiled (see art-module-vue2.ts), and only a
  // variant with a setup block is wrapped in `defineComponent`, a Vue 2.7+
  // export that therefore stays unimported otherwise. The alias keeps it from
  // colliding with an art file that imports `defineComponent` itself.
  if (isLegacyVueVersion(options.vueVersion) && hasSetup) {
    code += `import { defineComponent as __museaDefineComponent } from 'vue';\n`;
  }

  // Add script setup imports at module level
  // Resolve relative paths to absolute since this code runs inside a virtual module
  if (scriptSetup) {
    const artDir = path.dirname(filePath);
    for (const imp of scriptSetup.imports) {
      const resolved = rewriteRelativeImportStatement(imp, artDir);
      code += `${resolved}\n`;
    }
  }

  if (componentImportPath && componentTagName) {
    // Only add component import if not already imported by script setup
    const alreadyImported = scriptSetup?.imports.some((imp) =>
      importDeclaresName(imp, componentBindingName),
    );
    if (!alreadyImported) {
      code += `import ${componentBindingName} from ${JSON.stringify(componentImportPath)};\n`;
    }
    code += `export const __component__ = ${componentBindingName};\n`;
  }

  code += `
export const metadata = ${JSON.stringify(art.metadata)};
export const variants = ${JSON.stringify(art.variants)};
`;

  const setupReturn = `{ ${scriptSetup?.returnNames.join(", ") ?? ""} }`;
  const isolatedSetup = art.scriptSetupIsolated !== false;

  if (scriptSetup && hasSetup && !isolatedSetup) {
    code += `
const __museaSharedSetup = (() => {
${scriptSetup.setupBody.join("\n")}
  return ${setupReturn};
})();
`;
  }

  // Generate variant components
  const bindings = variantComponentNames(art.variants);
  for (const variant of art.variants) {
    const variantComponentName = bindings.get(variant.name)!;

    // Vue 2 keeps the runtime-compiled `template:` string; see art-module-vue2.ts (#3857).
    if (isLegacyVueVersion(options.vueVersion)) {
      code += emitLegacyVariant({
        variantComponentName,
        variantName: variant.name,
        template: variant.template,
        componentTagName,
        componentBindingName,
        scriptSetup,
        hasSetup,
        isolatedSetup,
        setupReturn,
        importDeclaresName,
        play: variant.play,
        props: variant.props,
        attrs: variant.attrs,
      });
      continue;
    }

    // Each variant is compiled through the SFC pipeline in its own virtual
    // module (#3857): `compileSfc` emits a complete module with its own default
    // export, so it cannot be inlined here, and only that pipeline strips the
    // TypeScript in template expressions and resolves bindings correctly.
    // Variant names are free-form author text, so encode the name to keep the
    // path/name delimiter unambiguous for the resolver, which splits on the last
    // colon. A name containing one would otherwise move the split point and the
    // art path would never match.
    const variantModuleId = `virtual:musea-variant:${filePath}:${encodeURIComponent(variant.name)}`;
    code += `
import ${variantComponentName} from ${JSON.stringify(variantModuleId)};
export { ${variantComponentName} };
`;
  }

  // Default export
  const defaultVariant = art.variants.find((v) => v.isDefault) || art.variants[0];
  if (defaultVariant) {
    code += `
export default ${bindings.get(defaultVariant.name)};
`;
  }

  return code;
}
