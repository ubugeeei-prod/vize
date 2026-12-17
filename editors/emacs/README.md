# emacs-vize

Emacs Eglot integration for the Vize language server.

```elisp
(add-to-list 'load-path "/path/to/emacs-vize")
(require 'vize)
(vize-setup-eglot)
```

By default, Eglot lets the server read `vue` settings from `vite.config.*` and
`vueCompilerOptions` from `tsconfig.json`, including nested projects.
Set `vize-eglot-profile` or pass a named profile to override project features.

The server evaluates the project's Vite config and uses the project's TypeScript runtime, so
enable it only for projects you trust.

Profiles:

- `lint`: enables lint diagnostics; disables type checking, editor features,
  ecosystem helpers, formatting, and cross-file analysis, including project-enabled features.
- `recommended`: enables lint, typecheck, editor, and ecosystem features.
- `off`: starts Vize with every feature explicitly disabled, including project-enabled features.

The package registers `vize-vue-mode`, `vize-art-vue-mode`, and common Vue major modes with
`eglot-server-programs`. Eglot starts `("vize-lsp")` (or `("vize" "lsp")` when `vize-lsp` is not
installed) and passes `:initializationOptions` for the selected profile.
