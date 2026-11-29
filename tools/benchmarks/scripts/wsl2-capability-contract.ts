import assert from "node:assert/strict";

export const DISTRO = "Ubuntu-24.04";
export const NODE_VERSION = "v24.14.0";

export interface Mount {
  target: string;
  source: string;
  fstype: string;
  options: string;
}

export function requireDistro2(list: string, distro = DISTRO): void {
  const rows = list.replaceAll("\0", "").split(/\r?\n/u);
  const row = rows.find((line) => line.replace(/^\s*\*?\s*/u, "").startsWith(`${distro} `));
  assert.ok(row && /\s2\s*$/u.test(row), `${distro} must be listed as WSL version 2`);
}

export function requireKernel(kernel: string, distro: string): void {
  assert.equal(distro, DISTRO, "the explicitly selected WSL distribution must execute the probe");
  assert.match(kernel, /microsoft.*wsl2/iu, "the running kernel must identify WSL2");
}

export function parseMount(json: string): Mount {
  const value: unknown = JSON.parse(json);
  assert.ok(value && typeof value === "object" && "filesystems" in value);
  const rows = value.filesystems;
  assert.ok(Array.isArray(rows) && rows.length === 1, "findmnt must resolve exactly one mount");
  const row: unknown = rows[0];
  assert.ok(row && typeof row === "object");
  const field = (key: keyof Mount): string => {
    const value: unknown = Reflect.get(row, key);
    assert.ok(typeof value === "string" && value.length > 0, `missing mount ${key}`);
    return value;
  };
  return {
    target: field("target"),
    source: field("source"),
    fstype: field("fstype"),
    options: field("options"),
  };
}

export function requireMounts(ext4: Mount, windows: Mount, drive: string): void {
  assert.equal(ext4.fstype, "ext4", "the Linux project must reside on ext4");
  assert.ok(
    windows.fstype === "drvfs" ||
      (windows.fstype === "9p" && /(?:^|[,;])aname=drvfs(?:[;,]|$)/u.test(windows.options)),
    "the Windows project must reside on a real DrvFs mount",
  );
  assert.notEqual(ext4.target, windows.target, "the two projects must use distinct mounts");
  const owner = `${windows.source};${windows.options}`.toLowerCase();
  assert.ok(
    owner.includes(`${drive.toLowerCase()}:`),
    "DrvFs must belong to the measured Windows volume",
  );
}

export interface ProcStat {
  pid: number;
  ppid: number;
  processGroup: number;
  session: number;
  startTicks: number;
  userTicks: number;
  systemTicks: number;
}

export function parseProcStat(text: string): ProcStat {
  const end = text.lastIndexOf(")");
  assert.ok(end > 0, "invalid proc stat comm");
  const fields = text
    .slice(end + 2)
    .trim()
    .split(/\s+/u);
  assert.ok(fields[0] !== "Z" && fields[0] !== "X", "probe process has no live address space");
  const row = {
    pid: Number(text.slice(0, text.indexOf(" "))),
    ppid: Number(fields[1]),
    processGroup: Number(fields[2]),
    session: Number(fields[3]),
    startTicks: Number(fields[19]),
    userTicks: Number(fields[11]),
    systemTicks: Number(fields[12]),
  };
  for (const value of Object.values(row)) assert.ok(Number.isSafeInteger(value) && value >= 0);
  assert.ok(row.pid > 0 && row.startTicks > 0, "invalid process identity");
  return row;
}

export function requireOwnedGroup(member: ProcStat, parent: ProcStat): void {
  assert.equal(member.ppid, parent.pid, "the group leader must be this probe's actual child");
  assert.equal(member.processGroup, member.pid, "the child must lead its own process group");
  assert.equal(member.session, member.pid, "the child must lead its own session");
  assert.notEqual(
    member.processGroup,
    parent.processGroup,
    "the parent group must stay outside cleanup",
  );
  assert.notEqual(member.session, parent.session, "the parent session must stay outside cleanup");
}

export function requireProcessIdentity(expected: ProcStat, actual: ProcStat): void {
  for (const key of ["pid", "ppid", "startTicks", "processGroup", "session"] as const)
    assert.equal(actual[key], expected[key], `process ${key} changed before cleanup`);
}

export function decodeCommandBytes(bytes: Uint8Array) {
  const buffer = Buffer.from(bytes);
  let oddNuls = 0;
  let evenNuls = 0;
  for (let index = 0; index < Math.min(buffer.length, 256); index++) {
    if (buffer[index] === 0) {
      if (index % 2) oddNuls++;
      else evenNuls++;
    }
  }
  const encoding =
    (buffer[0] === 0xff && buffer[1] === 0xfe) || oddNuls > evenNuls ? "utf16le" : "utf8";
  return {
    encoding,
    byteLength: buffer.length,
    base64: buffer.toString("base64"),
    text: buffer.toString(encoding),
  };
}

export function parseSmaps(text: string): { rssBytes: number; pssBytes: number } {
  const bytes = (field: string) => {
    const match = new RegExp(`^${field}:\\s+(\\d+) kB$`, "mu").exec(text);
    assert.ok(match, `smaps_rollup lacks ${field}`);
    const value = Number(match[1]) * 1024;
    assert.ok(Number.isSafeInteger(value) && value > 0, `smaps_rollup has invalid ${field}`);
    return value;
  };
  const memory = { rssBytes: bytes("Rss"), pssBytes: bytes("Pss") };
  assert.ok(memory.pssBytes <= memory.rssBytes, "process PSS must not exceed its resident memory");
  return memory;
}

export function requireRoundTrip(expected: string, observed: string): void {
  assert.match(expected, /^[a-f0-9]{64}$/u);
  assert.equal(observed, expected, "Windows and WSL must observe identical nonce bytes");
}

export function requireCustody(
  expected: Record<string, string>,
  observed: Record<string, string>,
): void {
  assert.ok(Object.keys(expected).length > 0, "source custody must not be empty");
  assert.deepEqual(observed, expected, "Windows and WSL must execute identical probe sources");
}
