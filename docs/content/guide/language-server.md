---
title: Language Server
description: Use vize lsp for Vue diagnostics, completion, navigation, and formatting in VS Code, Zed, Neovim, Vim, Helix, and Emacs.
---

# Language Server

`vize lsp` is a [Language Server Protocol](https://microsoft.github.io/language-server-protocol/)
server for Vue. It brings Vize's lint rules, type checker, and formatter into your editor, together
with completion and navigation for `.vue` and Musea `.art.vue` files.

> [!WARNING]
> Editor support is experimental. Try it in one workspace first. If you rely on Vue - Official
> (`vuejs/language-tools`) today, start with the [lint-only profile](#profiles) so the two do not
> report the same problems twice.

## Features

| Area        | What you get                                                                                        |
| ----------- | --------------------------------------------------------------------------------------------------- |
| Diagnostics | [Lint rules](../rules/index.md) and [type errors](./type-checking.md) as you type, with quick fixes |
| Completion  | Components, props, events, directives, and script bindings in templates                             |
| Navigation  | Hover, go to definition, find references, document and workspace symbols                            |
| Editing     | Rename, file rename updates, signature help, inlay hints, auto-insert, folding                      |
| Formatting  | [Vize formatter](./formatter.md) for `.vue` files                                                   |
| Ecosystem   | Vue Router route names and params, Vue I18n keys, Nuxt, and Void Vue helpers                        |

### Template ref keys

A template ref key, such as `box` in `useTemplateRef("box")` and `ref="box"`, behaves like one
name. It is also spelled `$refs.box` or `$refs["box"]` (`this.$refs` in a script) and
`:ref="'box'"`. Find references on any spelling lists every place the component spells the key,
and rename rewrites all of them together. The variable the call is assigned to keeps its own
name. Go to definition on a `useTemplateRef` argument or a `$refs` key reaches the elements that
register the ref.

The key is renamed only when every spelling is known. When the component also reaches refs
through a computed `$refs` key, a `:ref` that isn't a plain string, or a `useTemplateRef` argument
that isn't a plain string, the key gets no rename, so a rename never leaves one spelling behind. A
key spelled `$refs.box` is renamed only to another identifier.

## Profiles

Every editor integration starts the same server with one of three profiles. Choose by who owns Vue
language features in your editor:

| Profile       | Turns on                                        | Use it when                                                   |
| ------------- | ----------------------------------------------- | ------------------------------------------------------------- |
| `recommended` | lint, type checking, editor features, ecosystem | Vize is your only Vue language server                         |
| `lint`        | lint diagnostics only                           | You keep Vue - Official for types, completion, and navigation |
| `off`         | nothing                                         | You want to switch Vize off without uninstalling it           |

You can also enable single features, for example only `hover` and `references`. Each editor
section below shows where those switches go.

## Get the `vize` binary

The VS Code extension finds or downloads the server for you. Other editors run the language
server, `vize-lsp`, from your `PATH`. It is installed beside `vize`: install the CLI globally, or
point the editor at the binaries from
[GitHub Releases](https://github.com/ubugeeei-prod/vize/releases) (keep `vize` and `vize-lsp` in
the same directory):

```bash
npm install -g vize
vize-lsp --version
```

`vize lsp` takes the same server options as `vize-lsp` and hands them to it, so existing editor
configurations keep working. Only `vize-lsp` takes `--version`; use `vize --version` otherwise.

The server reads the same project settings as the CLI: `vite.config.*` and `tsconfig.json`. See
[Configuration](./configuration.md).

## VS Code

Install the extensions from the Marketplace:

```bash
code --install-extension ubugeeei.vize
code --install-extension vize.vize-art
```

Open a `.vue` file and accept the setup prompt, or run **Vize: Show Status** to pick a profile.
In a Vite+ project, `vp run editor:setup` writes the workspace settings for you; see
[Vite+ editor setup](./vite-plus-editor.md). Every setting and command is listed in
[VS Code](../integrations/vscode.md).

To reduce retained RAM in multi-project sessions, you can opt in to releasing cached non-primary
project contexts after all Vize-managed documents close:

```json
{ "vize.memory.releaseClosedProjectContexts": true }
```

The default is `false`, retaining warm contexts. Reopening can require initialization again.
Active requests and workers drain naturally, so this does not guarantee an immediate RSS drop.
Changing the setting restarts Vize.

In the trace-enabled, eight-context [source-release check](https://github.com/ubugeeei-prod/vize/actions/runs/41349101847),
the interval from enqueueing all reopens through the last query pair was 1064.655/1065.306 ms
with retention and 1182.279/1175.012 ms with release (two sessions per source). One release-side reopened query
pair took 123.428 ms. These observations include tracing and initialization work; they are not
shipping query-latency estimates or a general tail bound.

## Zed

Install the Vize extension for Zed with `vize ide zed --install`. A released `vize` downloads the
extension that matches its version; a `vize` built in a clone of the Vize repository copies that
clone's `language_tools/editors/zed` instead. Then select the server in your Zed `settings.json`:

```json
{
  "languages": {
    "Vue.js": { "language_servers": ["vize", "..."] },
    "Art Vue": { "language_servers": ["vize"] }
  },
  "lsp": {
    "vize": {
      "initialization_options": {
        "lint": true,
        "typecheck": true,
        "editor": true,
        "ecosystem": true
      }
    }
  }
}
```

## Neovim

Neovim 0.11 or newer. Add `language_tools/editors/nvim` from the Vize repository with your plugin manager, then:

```lua
require("vize").setup({ profile = "recommended" })
```

The plugin registers the server through `vim.lsp.config("vize", ...)`. Pass `init_options` to pick
single features:

```lua
require("vize").setup({
  init_options = { lint = true, hover = true, references = true },
})
```

## Vim

Vim needs [vim-lsp](https://github.com/prabirshrestha/vim-lsp):

```vim
Plug 'prabirshrestha/vim-lsp'
Plug 'ubugeeei-prod/vize', { 'rtp': 'language_tools/editors/vim' }

call vize#setup({'profile': 'recommended'})
```

## Helix

Merge this into `~/.config/helix/languages.toml`. The complete file, including the `art-vue`
language, is `language_tools/editors/helix/languages.toml` in the repository.

```toml
[language-server.vize]
command = "vize-lsp"
args = []

[language-server.vize.config]
editor = true
ecosystem = true
lint = true
typecheck = true
```

## Emacs

Vize works with Eglot:

```elisp
(add-to-list 'load-path "/path/to/vize/editors/emacs")
(require 'vize)
(vize-setup-eglot 'recommended)
```

## Other editors

Any LSP client can run the server over stdio. Use TCP when the client cannot spawn a process:

```bash
vize-lsp
vize-lsp --port 9527
vize-lsp --debug
```

Send the profile switches (`lint`, `typecheck`, `editor`, `ecosystem`, or single features such as
`hover`) as `initializationOptions`.

The TCP server listens on `127.0.0.1` only and serves the first connection it accepts. On Linux it
also closes connections opened by other accounts. To make sure it serves the client that launched
it, give it a token with `--token-file <path>` (or the `VIZE_LSP_TOKEN` environment variable) and
send the same token as `initializationOptions.vizeToken`. A connection whose first message is not
that `initialize` is closed, and the server waits for the next one:

```bash
vize-lsp --port 9527 --token-file /path/to/token
```

```json
{ "initializationOptions": { "vizeToken": "<contents of the token file>" } }
```

## Troubleshooting

For a machine-readable session profile, launch the server with
`vize-lsp --profile-json /absolute/path/lsp-profile.json`. The report is written
after the editor completes the normal shutdown/exit handshake; stdio remains
reserved for LSP messages. Builds with `cargo build --release -p vize --features profiling`
also report Rust allocation counts and requested bytes. Ordinary builds report
`allocation: null`; allocator totals do not include the TypeScript child process
and are separate from process-tree RSS.

| Symptom                                   | Check                                                                                                                            |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| No diagnostics at all                     | The profile is `off`, or no feature is enabled. In VS Code run **Vize: Show Status**                                             |
| The same type error appears twice         | Vue - Official also checks types. Use the `lint` profile or disable one of them                                                  |
| Globals such as `$t` are reported missing | The declaration file is outside `tsconfig.json` `include`; see [Type checking](./type-checking.md#global-types-and-auto-imports) |
| The server does not start                 | `vize --version` fails in the editor's environment. Set the full binary path                                                     |

Start the server with `--debug`, or use **Vize: Show Output Channel** in VS Code, and include the
log when you [report a problem](./testing.md).
