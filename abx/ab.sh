#!/bin/bash
# ab.sh <head> <base> <suffix> [workflow] [scripts dir]
cd ~/orca/workspaces/vize/v1-l-unused; S=/private/tmp/claude-501/s/247309715864/scratchpad/l
sed "s/BASE_SHA/$2/" $S/${4:-wf-ab}.yml > $S/wf-ab.x; W=$(git hash-object -w $S/wf-ab.x); export GIT_INDEX_FILE=$S/idx3; rm -f $GIT_INDEX_FILE; git read-tree $1
git update-index --cacheinfo 100644,$W,.github/workflows/01-patina-document-phase.yml
for f in $(ls $S/${5:-ab}); do git update-index --add --cacheinfo 100644,$(git hash-object -w $S/${5:-ab}/$f),abx/$f; done
T=$(git write-tree); unset GIT_INDEX_FILE; C=$(git commit-tree $T -p $1 -m "bench: compare base and head"); git push -qf origin "$C:refs/heads/bench/tmp-l-$3" 2>/dev/null; gh workflow run 01-patina-document-phase.yml --repo ubugeeei-prod/vize --ref bench/tmp-l-$3
