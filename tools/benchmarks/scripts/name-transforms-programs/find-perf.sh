for file in /usr/lib/linux-tools/*/perf /usr/lib/linux-tools-*/perf; do
  if test -x "$file"; then
    printf '%s' "$file"
    break
  fi
done
