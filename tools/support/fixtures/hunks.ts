import assert from "node:assert/strict";

/** An exact replacement of text that occurs once on each side. */
export type Hunk = { before: string; after: string };

const once = (text: string, part: string) => part !== "" && text.split(part).length === 2;

/** Replace each hunk's `from` side, or `undefined` when one does not occur once. */
export function replayHunks(
  text: string,
  hunks: readonly Hunk[],
  from: "before" | "after",
): string | undefined {
  const to = from === "before" ? "after" : "before";
  for (const hunk of hunks) {
    if (!once(text, hunk[from])) return undefined;
    text = text.replace(hunk[from], () => hunk[to]);
  }
  return text;
}

/** Changed line ranges `[beforeStart, beforeEnd, afterStart, afterEnd]`. */
function changedRanges(before: string[], after: string[]): number[][] {
  const width = after.length + 1;
  const common = new Uint32Array((before.length + 1) * width);
  for (let i = before.length - 1; i >= 0; i -= 1)
    for (let j = after.length - 1; j >= 0; j -= 1)
      common[i * width + j] =
        before[i] === after[j]
          ? common[(i + 1) * width + j + 1]! + 1
          : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
  const ranges: number[][] = [];
  let [i, j] = [0, 0];
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      i += 1;
      j += 1;
      continue;
    }
    const start = [i, j];
    while (
      (i < before.length || j < after.length) &&
      !(i < before.length && j < after.length && before[i] === after[j])
    ) {
      const skipBefore = i < before.length ? common[(i + 1) * width + j]! : -1;
      const skipAfter = j < after.length ? common[i * width + j + 1]! : -1;
      if (skipBefore >= skipAfter && i < before.length) i += 1;
      else j += 1;
    }
    ranges.push([start[0]!, i, start[1]!, j]);
  }
  return ranges;
}

const lines = (text: string) => text.split(/(?<=\n)/u);

/** The line changes, each grown until both sides are unique; one edit when they touch. */
export function lineHunks(before: string, after: string): Hunk[] {
  const [a, b] = [lines(before), lines(after)];
  const hunks: Hunk[] = [];
  let [takenA, takenB] = [0, 0];
  for (const [i, iEnd, j, jEnd] of changedRanges(a, b)) {
    let [loA, hiA, loB, hiB] = [i!, iEnd!, j!, jEnd!];
    const hunk = () => ({ before: a.slice(loA, hiA).join(""), after: b.slice(loB, hiB).join("") });
    while (!once(before, hunk().before) || !once(after, hunk().after)) {
      if (hiA < a.length && hiB < b.length) [hiA, hiB] = [hiA + 1, hiB + 1];
      else if (loA > 0 && loB > 0) [loA, loB] = [loA - 1, loB - 1];
      else return [embeddedHunk(before, after)];
    }
    if (loA < takenA || loB < takenB) return [embeddedHunk(before, after)];
    [takenA, takenB] = [hiA, hiB];
    hunks.push(hunk());
  }
  const exact =
    replayHunks(before, hunks, "before") === after && replayHunks(after, hunks, "after") === before;
  return exact ? hunks : [embeddedHunk(before, after)];
}

/** One edit spanning every changed line. */
export function embeddedHunk(before: string, after: string): Hunk {
  const [a, b] = [lines(before), lines(after)];
  let start = 0;
  while (start < a.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end += 1;
  const hunk = {
    before: a.slice(start, a.length - end).join(""),
    after: b.slice(start, b.length - end).join(""),
  };
  assert.equal(replayHunks(before, [hunk], "before"), after, "one edit replays");
  assert.equal(replayHunks(after, [hunk], "after"), before, "one edit inverts");
  return hunk;
}
