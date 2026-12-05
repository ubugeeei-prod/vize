sleep 30 &
child=$!
cat /proc/$child/stat > "$1"
printf 'leader-exited'
exit 0
