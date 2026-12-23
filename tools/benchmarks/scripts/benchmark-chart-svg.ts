import type { BenchmarkSnapshot } from "./benchmark-types.ts";

/**
 * Plain bar rows on an opaque ground, because a page's theme does not always
 * match the image that it picks: a name, a thin bar that starts at
 * zero, and its time. Vize is ink, every other tool is the same grey.
 */

export type ChartTheme = "light" | "dark";

const PALETTE = {
  light: { ground: "#faf9f5", ink: "#1f1f1d", muted: "#66635c", other: "#a5a196" },
  dark: { ground: "#161616", ink: "#e8e4dc", muted: "#a19e96", other: "#6d6a63" },
};

const SANS =
  "'Helvetica Neue',Helvetica,Arial,'Noto Sans CJK JP','Hiragino Kaku Gothic ProN','Yu Gothic',system-ui,sans-serif";
export const WIDTH = 720;
const PADDING = 24;
const INNER_WIDTH = WIDTH - 2 * PADDING;
const LABEL_WIDTH = 200;
const TIME_WIDTH = 84;
const BAR_HEIGHT = 10;
export const ROW_HEIGHT = 24;

export const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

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
    { size = 13, weight = 400, fill = this.c.ink } = {},
    trailing = "",
  ) {
    this.parts.push(
      `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="${SANS}" font-size="${size}"${weight === 400 ? "" : ` font-weight="${weight}"`} fill="${fill}">${escape(value)}` +
        (trailing
          ? `<tspan dx="8" font-weight="400" fill="${this.c.muted}">${escape(trailing)}</tspan>`
          : "") +
        "</text>",
    );
  }
  /** One tool: `share` is its time over the longest time on the same scale. */
  row(top: number, name: string, time: string, share: number, vize: boolean) {
    const width = Math.max(1, (INNER_WIDTH - LABEL_WIDTH - TIME_WIDTH) * Math.min(share, 1));
    const baseline = top + ROW_HEIGHT / 2 + 4.5;
    this.text(0, baseline, name);
    this.parts.push(
      `<rect x="${LABEL_WIDTH}" y="${top + (ROW_HEIGHT - BAR_HEIGHT) / 2}" width="${width.toFixed(1)}" height="${BAR_HEIGHT}" fill="${vize ? this.c.ink : this.c.other}"/>`,
    );
    this.text(LABEL_WIDTH + width + 8, baseline, time);
  }
  render(innerHeight: number, title: string, desc: string) {
    const height = innerHeight + 2 * PADDING;
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="title desc">`,
      `<title id="title">${escape(title)}</title><desc id="desc">${escape(desc)}</desc>`,
      `<rect width="${WIDTH}" height="${height}" rx="6" fill="${this.c.ground}"/>`,
      `<g transform="translate(${PADDING} ${PADDING})">`,
      ...this.parts,
      "</g>",
      "</svg>",
      "",
    ].join("\n");
  }
}

/** Title and reading note; the returned offset is where the rows start. */
export function header(svg: Svg, title: string, note: string): number {
  svg.text(0, 18, title, { size: 17, weight: 600 });
  svg.text(0, 40, note, { fill: svg.c.muted });
  return 52;
}

/** The machine, date and sample; the returned value is the image height. */
export function footer(svg: Svg, data: BenchmarkSnapshot, top: number): number {
  svg.text(
    0,
    top + 26,
    `${data.runner.label} · ${data.generatedAt.slice(0, 10)} · p50 × ${data.settings.runs}`,
    { size: 12, fill: svg.c.muted },
  );
  return top + 32;
}
