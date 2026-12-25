/** One official release per line of Vue, and the package that installs it. */
export const RELEASES = [
  { line: "3.5", from: "tests/package.json", name: "vue-bind-style-oracle", vapor: false },
  { line: "3.6", from: "ui/core/package.json", name: "vue-vapor-runtime-supported", vapor: true },
] as const;
