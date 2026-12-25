/** Writes text as Pkl source that people can read. */

/** Characters that are invisible in an editor, or that an editor may change. */
const INVISIBLE =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0009\u000b-\u001f\u007f\u00a0\u00ad\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]/gu;

const escape = (character: string, hashes: string): string =>
  character === "\t" ? `\\${hashes}t` : `\\${hashes}u{${character.codePointAt(0)!.toString(16)}}`;

/**
 * A string literal for `value`. Text with line breaks becomes a multi-line
 * literal whose lines are indented by `indent` spaces.
 */
export function pklString(value: string, indent: number): string {
  let hashes = "";
  const clashes = (): boolean =>
    [`"${hashes}`, `\\${hashes}`].some((delimiter) => value.includes(delimiter));
  while (clashes()) hashes += "#";
  const text = value.replace(INVISIBLE, (found) => escape(found, hashes));
  if (!value.includes("\n")) return `${hashes}"${text}"${hashes}`;
  const pad = " ".repeat(indent);
  // A space at the end of a line is easy to miss, and editors remove it.
  const lines = text
    .replace(/ $/gmu, (space) => escape(space, hashes))
    .split("\n")
    .map((line) => (line === "" ? "" : `${pad}${line}`));
  return `${hashes}"""\n${lines.join("\n")}\n${pad}"""${hashes}`;
}

/** Words that Pkl only accepts as a property name inside backticks. */
const KEYWORDS = new Set(
  (
    "_ abstract amends as case class const delete else extends external false fixed for function " +
    "hidden if import in is let local module new nothing null open out outer override protected " +
    "read record super switch this throw trace true typealias unknown vararg when"
  ).split(" "),
);

/** A property name, inside backticks unless it is a plain identifier. */
export function pklName(name: string): string {
  return /^[A-Za-z_$][\w$]*$/u.test(name) && !KEYWORDS.has(name) ? name : `\`${name}\``;
}

/** The lines of a comment that shows `value`. */
export function pklComment(value: string, indent: number): string[] {
  return value
    .trim()
    .replace(INVISIBLE, (found) => escape(found, ""))
    .split("\n")
    .map((line) => `${" ".repeat(indent)}// ${line}`.trimEnd());
}
