This is a prepared public-consumer probe for #14469. It has not run against a new public release. Source qualification is recorded separately in `call69-delivery-acceptance-14469.json`: source candidate `5626b2637e9a22b0bf4a27ba79d2bb1ada32269d`, actual main merge `75e588f06dd0a0eabacf0945c560d2a60d55fda4`, original two stdio tests PASS with zero skips under native TypeScript 7.0.2.

The release owner chooses a published version containing that merge, after its frozen source passes release qualification. Existing public baselines and the Content Mapper 77dd profile are separate.

Use a fresh Linux x64 glibc consumer on Actions. Copy this whole bundle beside the fresh consumer; do not run in the repository or reuse a node_modules symlink. The commands below are a future recipe, not an installation performed while preparing this bundle.

```sh
VIZE_RELEASE=REPLACE_WITH_QUALIFIED_PUBLISHED_VERSION
mkdir call69-consumer
cd call69-consumer
npm init -y
npm install --save-exact "vize@$VIZE_RELEASE" vue@3.5.45 @typescript/typescript-linux-x64@7.0.2
npm config get registry > registry.txt
npm ls --all --json > installed-tree.json
CONSUMER_ROOT="$PWD" EXPECTED_VIZE_VERSION="$VIZE_RELEASE" OUTPUT_DIR="$PWD/call69-observation" node ../call69-public-acceptance/run.mjs
```

Node 24 or later is suitable. Use a new output directory for every observation; keep the project folders, package-lock.json, registry output, installed-tree output, report, and all raw streams. Attach independent registry integrity, tag/source-cut and publication receipts. The runner does not establish registry custody from a version string.

The runner uses only Node builtins, the genuine installed public CLI, and the genuine standard native SDK. It does not inject a proxy or alter source-provider receipt variables. It verifies CLI, Vue, native wrapper/platform package and SDK versions, retains package manifests and lock contents, hashes the CLI wrapper/native addon/SDK, and checks ordinary parent-directory Vue resolution. Linux `/proc` records must show the actual CLI process mapping the exact installed `.node` addon and an actual descendant SDK executable with SHA256 `4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4` and version `7.0.2`. A different SDK or platform fails this profile.

`fixtures.json` freezes four complete authored SFCs and the pinned minimal config, plus original test/support witnesses and SHA256 values. Runtime tsconfig and Vite carrier follow the original stdio support's configuration, with the installed SDK's absolute path as the only provider-specific value. Leaf and Library retain CRLF/CJK/emoji bytes; App and Closed retain LF. Each session creates projects inside the fresh consumer, with no project node_modules link.

Both unopened and opened dependency cases run the complete original chain: prepare App caller → library → local → 葉, empty leaf outgoing calls, incoming callers including the unopened Closed.vue, and the opened Library direct-prepare controls. The complete raw items, including `data`, are retained and sent back unchanged. The asserted projection matches the original tests. In particular, Leaf `to.range` must be exactly `(2,0)..(2,57)`, its selection `(2,16)..(2,17)`, and every original call-site `fromRanges` and import expansion remains exact. These coordinates are zero-based UTF16.

Output contains `report.json`, both complete client/server framed streams, stderr, decoded JSON-RPC messages and actual process identities. Successful acceptance requires both cases PASS, all request/assertion controls executed, process exit 0 and signal null, complete framing at EOF, no timeout/parser error/truncation, unchanged binaries, and actual SDK/addon identities. A diagnostic result or range failure remains a failed observation with raw evidence; it cannot be accepted merely because the process started.

Preparation-only checks, without invoking any CLI or SDK:

```sh
node --check run.mjs
node run.mjs --self-check
```

The self-check verifies pinned input bytes, exact UTF16 Leaf spans, byte-fragmented CJK/emoji framing, and rejection of incomplete EOF, duplicate Content-Length headers, non-ASCII headers and bare line-feed header separators. Its status is explicitly `PREPARED_NOT_EXECUTED`; it does not qualify a public release.
