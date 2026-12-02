"""Sample one command's process tree; GOMAXPROCS is not an OS-thread cap."""
import json
import os
import sys
import time

root = int(sys.argv[1])
output = sys.argv[2]
actors = {}
peaks = dict(tree_rss_kib=0, tree_threads=0, native_rss_kib=0, native_threads=0, native_processes=0)
samples = 0
while os.path.exists(f"/proc/{root}"):
    rows = {}
    for pid in os.listdir("/proc"):
        if not pid.isdigit():
            continue
        try:
            with open(f"/proc/{pid}/stat") as file:
                fields = file.read().rsplit(")", 1)[1].split()
            rows[int(pid)] = (int(fields[1]), fields[19])
        except (OSError, ValueError, IndexError):
            pass
    descendants = {root}
    while True:
        children = {pid for pid, (parent, _) in rows.items() if parent in descendants}
        before = len(descendants)
        descendants.update(children)
        if len(descendants) == before:
            break
    sample = dict(tree_rss_kib=0, tree_threads=0, native_rss_kib=0, native_threads=0, native_processes=0)
    for pid in descendants:
        try:
            with open(f"/proc/{pid}/status") as file:
                status = dict(line.split(":", 1) for line in file.read().splitlines() if ":" in line)
            rss = int(status.get("VmRSS", "0 kB").split()[0])
            threads = int(status.get("Threads", "0"))
            sample["tree_rss_kib"] += rss
            sample["tree_threads"] += threads
            executable = os.readlink(f"/proc/{pid}/exe")
            if "/@typescript/" not in executable or not executable.endswith("/lib/tsc"):
                continue
            sample["native_rss_kib"] += rss
            sample["native_threads"] += threads
            sample["native_processes"] += 1
            identity = f"{pid}:{rows[pid][1]}"
            if identity not in actors:
                with open(f"/proc/{pid}/environ", "rb") as file:
                    values = file.read().split(b"\0")
                budget = next((v.decode().split("=", 1)[1] for v in values if v.startswith(b"GOMAXPROCS=")), None)
                actors[identity] = dict(pid=pid, parent=rows[pid][0], executable=executable, GOMAXPROCS=budget, peak_rss_kib=0, peak_threads=0)
            actor = actors[identity]
            actor["peak_rss_kib"] = max(actor["peak_rss_kib"], rss)
            actor["peak_threads"] = max(actor["peak_threads"], threads)
        except (OSError, ValueError, KeyError, IndexError):
            pass
    samples += 1
    for name in peaks:
        peaks[name] = max(peaks[name], sample[name])
    time.sleep(0.05)
with open(output, "x") as file:
    json.dump(dict(interval_ms=50, samples=samples, sampled_native_actors=len(actors), peaks=peaks, actors=list(actors.values()), limitations=["Sampling can miss short-lived actors and peaks; distinct sampled PIDs do not establish concurrency.", "RSS sums shared resident pages; GOMAXPROCS limits Go execution parallelism, not OS threads."]), file, indent=2)
