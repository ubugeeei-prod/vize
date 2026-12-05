set pagination off
set confirm off
set startup-with-shell off
set disable-randomization off
set print frame-arguments none
set print elements 16
handle SIGSEGV stop print pass
handle SIGABRT stop print pass
python
import gdb,json,os
_diag_stops=[]
_diag_exits=[]
def _diag_stop(event):
    row={'type':type(event).__name__,'signal':getattr(event,'stop_signal',None)}
    try:
        thread=gdb.selected_thread()
        row.update({'threadGlobalNumber':thread.global_num if thread else None,'threadName':thread.name if thread else None,'frame':gdb.newest_frame().name()})
    except Exception as error:row['captureError']=str(error)
    _diag_stops.append(row)
def _diag_exit(event):
    _diag_exits.append({'type':type(event).__name__,'exitCode':getattr(event,'exit_code',None)})
gdb.events.stop.connect(_diag_stop)
gdb.events.exited.connect(_diag_exit)
end
run
python
record={'stopEvents':_diag_stops,'exitEvents':_diag_exits,'commands':[]}
try:
    pid=gdb.selected_inferior().pid
    record['inferiorPid']=pid
    if pid:record['inferiorProcLimits']=open('/proc/'+str(pid)+'/limits').read()
except Exception as error:record['inferiorError']=str(error)
for command in ['info program','info threads','bt 120','info frame','info registers rsp rbp rip','p $_siginfo','info proc mappings','x/16i $pc','thread apply all bt 40']:
    print('\nDIAGNOSTIC COMMAND: '+command)
    try:gdb.execute(command);record['commands'].append({'command':command,'ok':True})
    except Exception as error:print(str(error));record['commands'].append({'command':command,'error':str(error)})
with open(os.path.join(os.environ['STACK_FRAME_PROBE_ROOT'],'evidence','child','gdb-observation.json'),'w') as output:json.dump(record,output,indent=2);output.write('\n')
end
