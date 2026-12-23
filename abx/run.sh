#!/bin/bash
# run.sh <vize-base> <vize-head> <corpus> <perf corpus>
set -uo pipefail
B=$1; H=$2; C=$3; P=$4; bad=0
"$H" lint --help | grep -A9 -i preset | head -14
for p in default essential happy-path ecosystem nuxt incremental strict all opinionated; do
 for x in "" "--no-inline-config" "--report-unused-disable-directives"; do
  [ -n "$x" ] && [ $p != opinionated ] && continue
  for s in base head; do V=$B; [ $s = head ] && V=$H
   for f in json text; do (cd "$C" && RAYON_NUM_THREADS=16 "$V" lint . --no-config --preset $p $x --format $f > /tmp/$s.$f 2>/tmp/$s.$f.err; echo "exit $?" >> /tmp/$s.$f); done; done
  if grep -q "invalid value" /tmp/head.json.err; then echo "$p: no such preset"; continue; fi
  sed -i -E 's/[0-9.]+ ?(ms|µs|s)\b/T/g' /tmp/{base,head}.text /tmp/{base,head}.*.err
  n=$(grep -o '"ruleId"\|"rule"' /tmp/head.json | wc -l)
  if cmp -s /tmp/base.json /tmp/head.json && cmp -s /tmp/base.text /tmp/head.text; then echo "SAME $p $x findings=$n bytes=$(wc -c < /tmp/head.json) text=$(wc -c < /tmp/head.text) $(tail -1 /tmp/head.json)"; else bad=1; echo "DIFF $p $x"; diff /tmp/base.text /tmp/head.text | head -40; cmp /tmp/base.json /tmp/head.json; fi
 done; done
cd "$P"; for p in "" "--preset opinionated"; do for s in base head; do V=$B; [ $s = head ] && V=$H
 RAYON_NUM_THREADS=1 valgrind --tool=callgrind --callgrind-out-file=/tmp/cg.$s${p:+.op} "$V" lint . --quiet $p >/dev/null 2>/tmp/log; echo "IR [$p] $s $(grep Collected /tmp/log)"; done; done
exit $bad
