import type { BenchmarkSnapshot } from "./benchmark-types.ts";

/**
 * SVG primitives in the documentation's editorial palette: ink on paper, with
 * bars slanted like the logo's speed lines.
 */

export type ChartTheme = "light" | "dark";

const PALETTE = {
  light: { paper: "#e2ded2", alt: "#d8d4ca", ink: "#121212", muted: "#5a5750", rule: "#c6c2b6" },
  dark: { paper: "#141414", alt: "#1f1f1f", ink: "#e8e4dc", muted: "#9a978f", rule: "#34332f" },
};

const SANS =
  "'Helvetica Neue',Helvetica,Arial,'Noto Sans CJK JP','Hiragino Kaku Gothic ProN','Yu Gothic',system-ui,sans-serif";
const MONO = "'JetBrains Mono',ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,monospace";
export const WIDTH = 720;
export const SLANT = 9;

export const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Approximate advance width; only used to keep labels inside or beside bars. */
export function textWidth(text: string, size: number, mono = false, bold = false): number {
  let em = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code >= 0x2e80) em += 1;
    else if (mono) em += 0.6;
    else if (/[A-Z@%]/.test(char)) em += 0.66;
    else if (/[ijlft.,:;'|!()-]/.test(char)) em += 0.27;
    else if (char === " ") em += 0.28;
    else if (/[mw]/.test(char)) em += 0.8;
    else em += 0.52;
  }
  return em * size * (bold ? 1.06 : 1);
}

export class Svg {
  readonly parts: string[] = [];
  readonly theme: ChartTheme;
  constructor(theme: ChartTheme) {
    this.theme = theme;
  }
  get c() {
    return PALETTE[this.theme];
  }
  text(
    x: number,
    y: number,
    value: string,
    {
      size = 15,
      weight = 400,
      fill = this.c.ink,
      anchor = "start",
      mono = false,
      spacing = 0,
    }: {
      size?: number;
      weight?: number;
      fill?: string;
      anchor?: "start" | "end" | "middle";
      mono?: boolean;
      spacing?: number;
    } = {},
  ) {
    const attrs = [
      `x="${x.toFixed(1)}"`,
      `y="${y.toFixed(1)}"`,
      `font-family="${mono ? MONO : SANS}"`,
      `font-size="${size}"`,
      weight === 400 ? "" : `font-weight="${weight}"`,
      anchor === "start" ? "" : `text-anchor="${anchor}"`,
      spacing ? `letter-spacing="${spacing}"` : "",
      `fill="${fill}"`,
    ].filter(Boolean);
    this.parts.push(`<text ${attrs.join(" ")}>${escape(value)}</text>`);
  }
  /** Two runs of text laid out by the renderer, so no width estimate separates them. */
  pair(
    x: number,
    y: number,
    first: string,
    second: string,
    {
      size = 14,
      secondSize = size,
      weight = 400,
      secondMono = true,
      spacing = 0,
    }: {
      size?: number;
      secondSize?: number;
      weight?: number;
      secondMono?: boolean;
      spacing?: number;
    } = {},
  ) {
    this.parts.push(
      `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="${SANS}" font-size="${size}" fill="${this.c.ink}">` +
        `<tspan${weight === 400 ? "" : ` font-weight="${weight}"`}${spacing ? ` letter-spacing="${spacing}"` : ""}>${escape(first)}</tspan>` +
        `<tspan dx="${Math.round(size * 0.6)}" font-size="${secondSize}" font-weight="400" letter-spacing="0"${secondMono ? ` font-family="${MONO}"` : ""} fill="${this.c.muted}">${escape(second)}</tspan></text>`,
    );
  }
  /** A bar slanted like the logo's speed lines. */
  bar(x: number, y: number, width: number, height: number, solid: boolean) {
    const w = Math.max(width, SLANT + 3);
    const d = `M${(x + SLANT).toFixed(1)} ${y}H${(x + w).toFixed(1)}L${(x + w - SLANT).toFixed(1)} ${y + height}H${x.toFixed(1)}Z`;
    this.parts.push(
      solid
        ? `<path d="${d}" fill="${this.c.ink}"/>`
        : `<path d="${d}" fill="${this.c.alt}" stroke="${this.c.muted}" stroke-width="1.25"/>`,
    );
  }
  /** An axis break across a bar that runs past the chart. */
  breakMark(x: number, y: number, height: number) {
    for (const offset of [0, 7])
      this.parts.push(
        `<path d="M${(x + offset + SLANT).toFixed(1)} ${y - 3}L${(x + offset).toFixed(1)} ${y + height + 3}" stroke="${this.c.paper}" stroke-width="3"/>`,
      );
  }
  rule(x1: number, y1: number, x2: number, y2: number, dash = false) {
    this.parts.push(
      `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${this.c.rule}" stroke-width="1"${dash ? ' stroke-dasharray="3 4"' : ""}/>`,
    );
  }
  render(height: number, title: string, desc: string) {
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="title desc">`,
      `<title id="title">${escape(title)}</title><desc id="desc">${escape(desc)}</desc>`,
      `<rect width="${WIDTH}" height="${height}" fill="${this.c.paper}"/>`,
      ...this.parts,
      "</svg>",
      "",
    ].join("\n");
  }
}

export function header(svg: Svg, data: BenchmarkSnapshot, title: string, note: string): number {
  svg.text(
    28,
    40,
    `${data.runner.label} · ${data.generatedAt.slice(0, 10)} · p50 × ${data.settings.runs}`,
    { size: 13, mono: true, fill: svg.c.muted },
  );
  svg.text(28, 82, title, { size: 30, weight: 700, spacing: -0.6 });
  svg.text(28, 110, note, { size: 15, fill: svg.c.muted });
  svg.rule(28, 132, WIDTH - 28, 132);
  return 132;
}

/** A bar's label sits inside when it fits, otherwise just past the bar's end. */
export function barLabel(
  svg: Svg,
  x: number,
  y: number,
  width: number,
  height: number,
  name: string,
  time: string,
  solid: boolean,
  bold: boolean,
) {
  const size = 14;
  const label = `${name}  ${time}`;
  const need = textWidth(label, size, false, bold) * 1.12 + 2 * SLANT + 24;
  const baseline = y + height / 2 + size * 0.36;
  if (width >= need) {
    svg.text(x + SLANT + 8, baseline, name, {
      size,
      weight: bold ? 700 : 400,
      fill: solid ? svg.c.paper : svg.c.ink,
    });
    svg.text(x + width - SLANT - 8, baseline, time, {
      size,
      mono: true,
      anchor: "end",
      fill: solid ? svg.c.paper : svg.c.ink,
    });
  } else {
    svg.pair(x + Math.max(width, SLANT + 3) + 10, baseline, name, time, {
      size,
      weight: bold ? 700 : 400,
    });
  }
}
