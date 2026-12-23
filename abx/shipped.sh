#!/bin/bash
# shipped.sh <commit> <branch suffix>: release-profile instruction rows
cd ~/orca/workspaces/vize/v1-l-unused; S=/private/tmp/claude-501/s/247309715864/scratchpad/l
git show $1:Cargo.toml | python3 -c "import sys;t=sys.stdin.read();a='inherits = \"release\"\nlto = \"thin\"\ncodegen-units = 16';assert t.count(a)==1;print(t.replace(a,'inherits = \"release\"\nlto = \"fat\"\ncodegen-units = 1'),end='')" > $S/ct
B=$(git hash-object -w $S/ct); export GIT_INDEX_FILE=$S/idx2; rm -f $GIT_INDEX_FILE; git read-tree $1; git update-index --cacheinfo 100644,$B,Cargo.toml; T=$(git write-tree); unset GIT_INDEX_FILE
C=$(git commit-tree $T -p $1 -m "bench: measure the shipped release profile"); git push -qf origin "$C:refs/heads/bench/tmp-l-$2" 2>/dev/null; gh workflow run level-instruction-counts.yml --repo ubugeeei-prod/vize --ref bench/tmp-l-$2
