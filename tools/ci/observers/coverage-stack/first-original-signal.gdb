set pagination off
set confirm off
set width 0
set print frame-arguments scalars
set print elements 16
set max-value-size 4096
set disable-randomization off
set startup-with-shell off
set $first_fault_retained = 0
handle SIGSEGV stop print pass
handle SIGABRT stop print pass
catch signal SIGSEGV SIGABRT
commands
  silent
  if $first_fault_retained == 0
    set $first_fault_retained = 1
    echo FIRST_ORIGINAL_INFERIOR_FAULT\n
    info program
    show args
    info inferiors
    info threads
    thread apply all bt 64
    info frame
    info registers rsp rbp rip
    x/16i $pc
    python
import gdb, hashlib, json
from pathlib import Path
pid = gdb.selected_inferior().pid
raw = Path('/proc/%d/environ' % pid).read_bytes().split(b'\0')
actual = {entry.split(b'=', 1)[0].decode(errors='replace'): hashlib.sha256(entry.split(b'=', 1)[1]).hexdigest() for entry in raw if b'=' in entry}
expected = json.loads(Path(@EXPECTED_ENV_PATH@).read_text())
differ = sorted(key for key in expected.keys() | actual.keys() if expected.get(key) != actual.get(key))
limits = Path('/proc/%d/limits' % pid).read_text().splitlines()
expected_limits = Path(@EXPECTED_LIMITS_PATH@).read_text().splitlines()
stack = next(line for line in limits if line.startswith('Max stack size'))
expected_stack = next(line for line in expected_limits if line.startswith('Max stack size'))
Path(@ENV_COMPARISON_PATH@).write_text(json.dumps({'identical_environment': not differ, 'differing_keys': differ, 'identical_stack_limits': stack == expected_stack, 'actual_stack_limits': stack, 'expected_stack_limits': expected_stack}, indent=2) + '\n')
print('ORIGINAL_INFERIOR_ENVIRONMENT_IDENTICAL', not differ, differ)
    end
  end
  continue
end
run
if $first_fault_retained == 0
  echo NO_STACK_FAULT_OBSERVED_NO_CAUSAL_QUALIFICATION\n
end
