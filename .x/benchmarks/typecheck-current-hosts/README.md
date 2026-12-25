# Current type-check comparison provider

The tool-comparison workflow installs this exact npm lock for the native checker × Vue mapper matrix:

| Role                                     | Package                                                             |
| ---------------------------------------- | ------------------------------------------------------------------- |
| Go checker (`tsc` launcher; tsgo engine) | `typescript@7.1.1-rc`                                               |
| Rust checker                             | `tsrs@7.1.0-rc.1`                                                   |
| Official Vue mapper                      | `@vue/content-mapper@4.0.0-alpha.8`                                 |
| Vize mapper                              | Source-built `cli/npm/vize` and native addon at the recorded commit |

Versions were resolved from the npm registry on 2026-12-06. `--legacy-peer-deps` permits the explicitly pinned TypeScript RC: npm's prerelease range handling rejects the Vue mapper's `>=7.1.0-beta` peer range for this newer RC. The benchmark still requires every installed lane to detect the planted script and template errors before timing it.

The `vue-tsc-current` provider separately pins `vue-tsc@3.4.0`, JavaScript TypeScript `6.0.3`, and stable Vue `3.5.47` for the documented feature audit. The synthetic timing corpus uses the workspace's recorded Vue version for every checker. `vize check` uses its separately recorded native backend; the mapper rows use the RC hosts above.

Dispatch `.github/workflows/03-tool-comparison.yml` with five measured runs, one warmup, and `check_file_count=500` to reproduce the current synthetic comparison. The workflow also uploads `vue-tsc-feature-audit.json`, covering all five documented examples, their fixed variants, and default/strict template settings. Every raw invocation is retained there.

The existing `typecheck-hosts` and `typecheck-hosts-tsrs-0.23` providers preserve the historical real-project measurements and their version-specific lane names.
