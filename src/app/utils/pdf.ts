/**
 * Minimal PDF writer: A4 pages with text, lines and rectangles, using the standard Helvetica fonts
 * (no embedding, WinAnsi encoding, so Spanish accents and ñ work). No dependencies, same spirit as xlsx.ts.
 *
 * Coordinates are in points with the origin at the TOP-LEFT of the page (y grows downwards).
 */
export const PDF_MIME = 'application/pdf';
export const A4 = { w: 595.28, h: 841.89 } as const;

export type Rgb = readonly [number, number, number];

export interface TextOpts {
  size?: number;
  bold?: boolean;
  align?: 'left' | 'right' | 'center';
  color?: Rgb;
}

export interface ShapeOpts {
  fill?: Rgb;
  stroke?: Rgb | null;   // null = no outline
  width?: number;
}

/** Width of a string in 1/1000 em for Helvetica (digits, separators and a fair average for the rest). */
function textWidth(s: string, size: number, bold: boolean): number {
  let w = 0;
  for (const ch of s) {
    if (ch >= '0' && ch <= '9') w += 556;
    else if (ch === '.' || ch === ',' || ch === ' ' || ch === ':' || ch === ';' || ch === '|' || ch === 'i' || ch === 'l' || ch === 'I') w += 278;
    else if (ch === '-' || ch === '(' || ch === ')') w += 333;
    else if (ch === 'm' || ch === 'M' || ch === 'W') w += 833;
    else if (ch >= 'A' && ch <= 'Z') w += 700;
    else w += bold ? 590 : 540;
  }
  return (w * size) / 1000;
}

/** Latin-1 chars are WinAnsi too; the few extra ones we may print are mapped by hand. */
function winAnsi(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 256) out += ch;
    else if (ch === '€') out += '\x80';
    else if (ch === '–') out += '\x96';
    else if (ch === '—') out += '\x97';
    else if (ch === '…') out += '\x85';
    else out += '?';
  }
  return out.replace(/[\\()]/g, m => '\\' + m);
}

const n = (v: number) => (Math.round(v * 100) / 100).toString();

export class PdfBuilder {
  private pages: string[][] = [];

  addPage(): this {
    this.pages.push([]);
    return this;
  }

  private get ops(): string[] {
    if (!this.pages.length) this.addPage();
    return this.pages[this.pages.length - 1];
  }

  private y(top: number): number {
    return A4.h - top;
  }

  text(x: number, baseline: number, s: string, o: TextOpts = {}): this {
    const size = o.size ?? 9;
    const bold = o.bold ?? false;
    let px = x;
    if (o.align === 'right') px = x - textWidth(s, size, bold);
    else if (o.align === 'center') px = x - textWidth(s, size, bold) / 2;
    const c = o.color ?? [0, 0, 0];
    this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${n(size)} Tf ${c.map(n).join(' ')} rg ${n(px)} ${n(this.y(baseline))} Td (${winAnsi(s)}) Tj ET`);
    return this;
  }

  rect(x: number, top: number, w: number, h: number, o: ShapeOpts = {}): this {
    const ops: string[] = [];
    if (o.fill) ops.push(`${o.fill.map(n).join(' ')} rg`);
    const stroke = o.stroke === undefined ? ([0, 0, 0] as Rgb) : o.stroke;
    if (stroke) ops.push(`${stroke.map(n).join(' ')} RG ${n(o.width ?? 0.6)} w`);
    ops.push(`${n(x)} ${n(this.y(top + h))} ${n(w)} ${n(h)} re ${o.fill && stroke ? 'B' : o.fill ? 'f' : stroke ? 'S' : 'n'}`);
    this.ops.push(ops.join(' '));
    return this;
  }

  line(x1: number, y1: number, x2: number, y2: number, color: Rgb = [0, 0, 0], width = 0.6): this {
    this.ops.push(`${color.map(n).join(' ')} RG ${n(width)} w ${n(x1)} ${n(this.y(y1))} m ${n(x2)} ${n(this.y(y2))} l S`);
    return this;
  }

  /** Serialises the document. */
  build(title = ''): Uint8Array {
    const objs: string[] = [];
    const pageCount = this.pages.length;
    // 1 catalog, 2 pages tree, 3 Helvetica, 4 Helvetica-Bold, 5 info, then per page: page object + content stream.
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    const kids = this.pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ');
    objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`;
    objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    objs[5] = `<< /Title (${winAnsi(title)}) /Producer (portfolio) >>`;
    this.pages.forEach((ops, i) => {
      const content = ops.join('\n');
      objs[6 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(A4.w)} ${n(A4.h)}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`;
      objs[7 + i * 2] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
    });

    let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
    const offsets: number[] = [];
    for (let id = 1; id < objs.length; id++) {
      offsets[id] = out.length;
      out += `${id} 0 obj\n${objs[id]}\nendobj\n`;
    }
    const xref = out.length;
    out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
    for (let id = 1; id < objs.length; id++) out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
    out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  }
}
