set pagination off
set confirm off
set print frame-arguments none
set disable-randomization off
set startup-with-shell off
handle SIGSEGV nostop noprint pass
handle SIGABRT stop print nopass
run
thread apply all backtrace 80
