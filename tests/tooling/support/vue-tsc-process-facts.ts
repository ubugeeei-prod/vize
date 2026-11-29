import fs from "node:fs";
import path from "node:path";

export const procLimits = Object.freeze({
  tasks: 64,
  children: 64,
  nodes: 16,
  text: 8192,
} as const);
export type Identity = { pid: number; parent: number; startTicks: string };
export type ExpectedChild = { parent: number; executable: string; argv: string[]; cwd: string };
type Stat = Identity & { raw: string; state: string; counters: Record<string, string> };
type Gap = { pid: number; field: string; unavailable: string };

function bounded(file: string, limit: number): Buffer {
  const fd = fs.openSync(file, "r");
  try {
    const bytes = Buffer.alloc(limit + 1);
    let size = 0;
    for (;;) {
      const read = fs.readSync(fd, bytes, size, bytes.length - size, null);
      size += read;
      if (size > limit) throw new Error("ProcTextLimit");
      if (!read) return bytes.subarray(0, size);
    }
  } finally {
    fs.closeSync(fd);
  }
}

export function parseProcStat(raw: string): Stat {
  const end = raw.lastIndexOf(")");
  if (end < 0) throw new Error("MalformedProcStat");
  const fields = raw
    .slice(end + 2)
    .trim()
    .split(/\s+/u);
  const pid = Number(raw.slice(0, raw.indexOf(" ")));
  const parent = Number(fields[1]);
  const counters = {
    userTicks: fields[11],
    systemTicks: fields[12],
    threads: fields[17],
    startTicks: fields[19],
    virtualBytes: fields[20],
    rssPages: fields[21],
  };
  if (
    !Number.isSafeInteger(pid) ||
    pid < 1 ||
    !Number.isSafeInteger(parent) ||
    parent < 0 ||
    !/^[A-Za-z]$/u.test(fields[0] ?? "") ||
    Object.values(counters).some((value) => !/^\d+$/u.test(value ?? ""))
  )
    throw new Error("MalformedProcStat");
  return { pid, parent, startTicks: counters.startTicks, raw, state: fields[0], counters };
}

function stat(root: string, pid: number): Stat {
  const result = parseProcStat(
    bounded(path.join(root, String(pid), "stat"), procLimits.text).toString("utf8"),
  );
  if (result.pid !== pid) throw new Error("ForeignProcPid");
  return result;
}

export function identityKey(identity: Identity): string {
  return `${identity.pid}:${identity.startTicks}`;
}

function same(left: Identity, right: Identity): boolean {
  return (
    left.pid === right.pid && left.parent === right.parent && left.startTicks === right.startTicks
  );
}

function matchesExpected(root: string, identity: Identity, expected: ExpectedChild): boolean {
  const directory = path.join(root, String(identity.pid));
  const argv = Buffer.from([expected.executable, ...expected.argv].join("\0") + "\0");
  return (
    identity.parent === expected.parent &&
    bounded(path.join(directory, "cmdline"), procLimits.text).equals(argv) &&
    fs.realpathSync(path.join(directory, "exe")) === fs.realpathSync(expected.executable) &&
    fs.realpathSync(path.join(directory, "cwd")) === fs.realpathSync(expected.cwd) &&
    same(identity, stat(root, identity.pid))
  );
}

export function schedulerCapability(root: string) {
  try {
    return {
      schedSchedstats: bounded(path.join(root, "sys/kernel/sched_schedstats"), 64)
        .toString("utf8")
        .trim(),
    };
  } catch (error) {
    return {
      schedSchedstats: null,
      unavailable: error instanceof Error ? error.message : "UNKNOWN",
    };
  }
}

function children(root: string, pid: number): { pids: number[]; gaps: number; truncated: boolean } {
  const task = path.join(root, String(pid), "task");
  const directory = fs.opendirSync(task);
  const all: string[] = [];
  let truncated = false;
  try {
    for (let count = 0; count <= procLimits.tasks; count++) {
      const entry = directory.readSync();
      if (!entry) break;
      if (count === procLimits.tasks) {
        truncated = true;
        break;
      }
      if (/^\d+$/u.test(entry.name)) all.push(entry.name);
    }
  } finally {
    directory.closeSync();
  }
  const pids = new Set<number>();
  let gaps = 0;
  for (const tid of all) {
    try {
      const raw = bounded(path.join(task, tid, "children"), procLimits.text)
        .toString("utf8")
        .trim();
      for (const word of raw ? raw.split(/\s+/u) : []) {
        const child = Number(word);
        if (!Number.isSafeInteger(child) || child < 1) throw new Error("MalformedChildPid");
        if (pids.size < procLimits.children) pids.add(child);
        else truncated = true;
      }
    } catch {
      gaps++;
    }
  }
  return { pids: [...pids], gaps, truncated };
}

export function existingChildren(root: string, parent: number) {
  const identities = new Set<string>();
  const listing = children(root, parent);
  let complete = !listing.gaps && !listing.truncated;
  for (const pid of listing.pids) {
    // A vanished child cannot be used as a baseline identity.
    try {
      identities.add(identityKey(stat(root, pid)));
    } catch {
      complete = false;
    }
  }
  return { identities, complete };
}

export function discoverChild(
  root: string,
  expected: ExpectedChild,
  baseline: ReadonlySet<string>,
) {
  const listing = children(root, expected.parent);
  const matches: Identity[] = [];
  let gaps = listing.gaps;
  for (const pid of listing.pids) {
    try {
      const before = stat(root, pid);
      if (before.parent !== expected.parent || baseline.has(identityKey(before))) continue;
      if (!matchesExpected(root, before, expected)) continue;
      if (!same(before, stat(root, pid))) throw new Error("ProcIdentityChanged");
      matches.push({ pid, parent: before.parent, startTicks: before.startTicks });
    } catch {
      gaps++;
    }
  }
  return { matches, gaps, truncated: listing.truncated };
}

function sampledText(directory: string, pid: number, field: string, limit: number, gaps: Gap[]) {
  try {
    return bounded(path.join(directory, field), limit).toString("utf8");
  } catch (error) {
    gaps.push({ pid, field, unavailable: error instanceof Error ? error.message : "UNKNOWN" });
    return null;
  }
}

export function sampleChild(root: string, target: Identity, expected?: ExpectedChild) {
  const nodes: {
    identity: Identity;
    stat: Stat;
    status: string | null;
    schedstat: string | null;
    wchan: string | null;
  }[] = [];
  const gaps: Gap[] = [];
  if (expected) {
    try {
      if (!matchesExpected(root, target, expected)) throw new Error("TargetCommandChanged");
    } catch (error) {
      return {
        verified: false,
        nodes,
        gaps: [
          {
            pid: target.pid,
            field: "command",
            unavailable: error instanceof Error ? error.message : "UNKNOWN",
          },
        ],
        truncated: false,
      };
    }
  }
  const pending = [target];
  const seen = new Set<string>();
  let truncated = false;
  while (pending.length && nodes.length < procLimits.nodes) {
    const identity = pending.shift()!;
    if (seen.has(identityKey(identity))) continue;
    seen.add(identityKey(identity));
    try {
      const before = stat(root, identity.pid);
      if (!same(identity, before)) throw new Error("ProcIdentityChanged");
      const directory = path.join(root, String(identity.pid));
      const rawStatus = sampledText(directory, identity.pid, "status", procLimits.text, gaps);
      const status =
        rawStatus
          ?.split("\n")
          .filter((line) =>
            /^(?:State|Threads|VmRSS|VmHWM|VmSize|VmSwap|voluntary_ctxt_switches|nonvoluntary_ctxt_switches):/u.test(
              line,
            ),
          )
          .join("\n") ?? null;
      const schedstat = sampledText(directory, identity.pid, "schedstat", 256, gaps);
      const wchan = sampledText(directory, identity.pid, "wchan", 128, gaps);
      const descendants = children(root, identity.pid);
      truncated ||= descendants.truncated;
      if (descendants.gaps)
        gaps.push({ pid: identity.pid, field: "children", unavailable: "PartialTaskChildren" });
      for (const pid of descendants.pids) {
        try {
          const child = stat(root, pid);
          if (
            child.parent !== identity.pid ||
            BigInt(child.startTicks) < BigInt(identity.startTicks)
          )
            throw new Error("ForeignDescendant");
          if (pending.length + nodes.length < procLimits.nodes)
            pending.push({ pid, parent: child.parent, startTicks: child.startTicks });
          else truncated = true;
        } catch (error) {
          gaps.push({
            pid,
            field: "descendant",
            unavailable: error instanceof Error ? error.message : "UNKNOWN",
          });
        }
      }
      if (!same(identity, stat(root, identity.pid))) throw new Error("ProcIdentityChanged");
      nodes.push({ identity, stat: before, status, schedstat, wchan });
    } catch (error) {
      gaps.push({
        pid: identity.pid,
        field: "identity",
        unavailable: error instanceof Error ? error.message : "UNKNOWN",
      });
    }
  }
  // Recheck the root after traversing descendants; a reused parent cannot own this frame.
  let verified = nodes.some((node) => same(node.identity, target));
  try {
    verified &&= same(target, stat(root, target.pid));
    if (expected) verified &&= matchesExpected(root, target, expected);
  } catch {
    verified = false;
  }
  if (!verified && !gaps.length)
    gaps.push({ pid: target.pid, field: "identity", unavailable: "TargetChangedDuringSample" });
  return {
    verified,
    nodes: verified ? nodes : [],
    gaps,
    truncated: truncated || pending.length > 0,
  };
}
