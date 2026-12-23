# @vizejs/content-mapper

The Vize TypeScript content mapper on its own. Declare it in `tsconfig.json` and TypeScript checks `.vue` files directly.

```bash
vp install -D @vizejs/content-mapper
```

Requires TypeScript 7.1 or later, or Bun 1.5 or later. Check `tsc --version` or `bun --version` before configuring a content mapper.

```json
{
  "contentMappers": [
    {
      "package": "@vizejs/content-mapper",
      "extensions": [".vue"]
    }
  ]
}
```

```bash
tsc --runExternalCode --noEmit -p tsconfig.json
```

With Bun, TypeScript does not need to be installed:

```bash
bun check --no-script --runExternalCode
```

The checker starts `vize-content-mapper`, the same server as `vize content-mapper`, which reads the same
`vite.config.*` and `tsconfig.json`.

Generated code inlines Vize's helper declarations. When `vize` is also a direct dependency of the
project, it imports the shared declarations from `vize` instead.

This package is one focused entry point into [Vize](https://github.com/ubugeeei-prod/vize). It runs the same release as the `vize` package; install `vize` instead when you use several tools. Guide: https://vizejs.dev/guide/content-mapper
