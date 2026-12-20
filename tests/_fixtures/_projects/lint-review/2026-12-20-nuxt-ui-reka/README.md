# Nuxt UI lint with Reka declarations

[App E2E 50583618218](https://github.com/ubugeeei-prod/vize/actions/runs/50583618218)
produced the actual snapshot on the same commit that contains its predecessor.
The workspace installs reka-ui 2.11.0 above the Nuxt UI fixture. Its inherited
props participate in duplicate-key and template-shadow checks.

With the fixture at 3dbca020969582d577c7df9698dc8cd484f76dc1 and vize 0.920.0,
an isolated checkout without Reka declarations reproduces the predecessor.
Installing either the workspace version or Nuxt UI's own 2.10.1 reproduces the
hosted result for all 187 files. The review retains the original 206 messages,
seven additional errors and nine additional warnings. See #14902.
