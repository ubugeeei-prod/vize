"use strict";

function conditionalExportsFixture() {
  const files = {
    "src/esm/package.json": JSON.stringify({ type: "module" }),
    "src/cjs/package.json": JSON.stringify({ type: "commonjs" }),
  };
  const cases = [];
  for (const [condition, extension, component] of [
    ["import", "mts", "Import.vue"],
    ["require", "cts", "Require.vue"],
  ]) {
    const name = `${condition}-only`;
    files[`node_modules/${name}/package.json`] = JSON.stringify({
      exports: { ".": { [condition]: `./index.${extension}` } },
    });
    files[`node_modules/${name}/index.${extension}`] =
      `export { default } from "../conditional/${component}";\n`;
    for (const [profile, mode] of [
      ["mts", "import"],
      ["cts", "require"],
      ["esm", "import"],
      ["cjs", "require"],
    ]) {
      const entry =
        profile === "mts" || profile === "cts"
          ? `src/${name}.${profile}`
          : `src/${profile}/${name}.ts`;
      files[entry] = `import Selected from "${name}";\nSelected;\n`;
      cases.push({ name, entry, component, allowed: condition === mode });
    }
  }
  return { files, cases };
}

module.exports = { conditionalExportsFixture };
