set -euo pipefail
M=$RUNNER_TEMP/m; H=$GITHUB_WORKSPACE/.measure; mkdir -p $M/a/src $M/r/node_modules/fruit-types; cd $M
npm_i() { npm i --ignore-scripts --no-audit --no-fund --legacy-peer-deps "$@" >/dev/null; }
sed '/npm /d' $H/gen.sh > gen.sh; bash gen.sh
echo '{"private":true,"type":"module"}' > a/package.json; (cd a && npm_i vue@3.5.27 tsrs@7.1.0 typescript@7.1.2)
cp -r $H/r-src r/src; cp $H/fruit.d.ts r/node_modules/fruit-types/index.d.ts; cp a/tsconfig.json r/tsconfig.json
echo '{"name":"fruit-types","version":"1.0.0","types":"index.d.ts"}' > r/node_modules/fruit-types/package.json; echo '{"private":true,"type":"module"}' > r/package.json
mkdir -p vt && curl -fsSL https://codeload.github.com/VueTorrent/VueTorrent/tar.gz/ae22e822c1e1a47c11302bb7b5e33fe949160b1f | tar xz -C vt --strip-components 1
rm -f vt/vite.config.*; (cd vt && npm_i)
TSRS=$M/a/node_modules/tsrs/bin/tsrs; TSC=$(ls -d $M/a/node_modules/@typescript/typescript-linux-x64/lib/tsc)
chmod +x $H/log.mjs
conf() { # checker-path key enum
  local rules="'type/no-floating-promises':'error','type/no-unsafe-member-access':'error'"
  [ $3 != off ] && rules="$rules,'type/no-unsafe-enum-assignment':'error'"
  [ $3 = all ] && rules="$rules,'type/no-unsafe-return':'error','type/no-unsafe-assignment':'error','type/no-unsafe-argument':'error','type/no-unsafe-enum-comparison':'error'"
  echo "export default { vue: { typeChecker: { $2: '$1' }, linter: { preset: 'incremental', typeAware: true, rules: { $rules } } } }" > vite.config.ts
}
cd $M/r; conf $H/log.mjs tsrsPath on; export REAL_TSRS=$TSRS
for f in src/*.vue; do for b in base head; do export REQ_LOG=$M/one.$b.$(basename $f)
 RAYON_NUM_THREADS=1 $M/vize-$b lint --config vite.config.ts --format json $f >/dev/null 2>&1 || true
 echo "ONE $f $b $(cat $REQ_LOG.[0-9]* | python3 -I $H/count.py /dev/stdin 0)"; done; done
for c in C3 C4 C5; do for b in base head; do echo "TRACE $c $b"; cat $M/one.$b.$c.vue.[0-9]* | python3 -I $H/count.py /dev/stdin 0 x; done; done
