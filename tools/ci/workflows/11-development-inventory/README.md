# Development dependency inventory

This weekly/manual read-only report records registry advisory matches across the
complete pnpm graph, including development tools and pinned compatibility
oracles. The Actions summary contains counts, advisory links and dependency
scopes; the artifact retains every path, source commit and lock-file hash.
Scopes follow pnpm's development flags and do not establish shipped artifact exposure.

Successful collection means the report was delivered. Findings remain visible;
they do not become an allowlist or an installed-source attestation. A process,
transport, schema, exit-status, checkout or lock mismatch fails collection.
The blocking production release audit remains unchanged and separate.

Use Actions → Development dependency inventory → Run workflow on `main` for a
fresh snapshot. Changes to the inventory itself also run it on the immutable PR
merge commit. Only `contents: read` is granted; checkout credentials and cache
writes are disabled. Artifacts are retained for 30 days.

Triage the raw paths before proposing updates. For example, `vue-stable` is an
independent test oracle, `vue-production` is the shipping catalog, and the
Vue setup-await oracle pins its own version. Updating all of them together can
erase the original comparison. Current tool migrations and source-patched
dependencies also need their own acceptance evidence.
