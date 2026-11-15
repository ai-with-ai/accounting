import { buildXlsx } from './xlsx';

/** Reads the stored (uncompressed) zip back: verifies signatures, sizes and CRC-32 of every entry. */
function readZip(bytes: Uint8Array): Record<string, string> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  expect(dv.getUint32(eocd, true)).toBe(0x06054b50);
  const count = dv.getUint16(eocd + 10, true);
  let pos = dv.getUint32(eocd + 16, true);
  const crcOf = (data: Uint8Array) => {
    let c = 0xffffffff;
    for (const b of data) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ 0xffffffff) >>> 0;
  };

  const files: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    expect(dv.getUint32(pos, true)).toBe(0x02014b50);
    const crc = dv.getUint32(pos + 16, true);
    const size = dv.getUint32(pos + 24, true);
    const nameLen = dv.getUint16(pos + 28, true);
    const local = dv.getUint32(pos + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLen));

    expect(dv.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    expect(crcOf(data)).toBe(crc);
    files[name] = new TextDecoder().decode(data);
    pos += 46 + nameLen;
  }
  return files;
}

describe('buildXlsx', () => {
  const bytes = buildXlsx('Facturas', ['ID', 'Fecha', 'Concepto', 'Total'], [
    [1, { date: '2025-12-31' }, 'Alquiler <oficina> & "más"', { money: 100.5 }],
    [2, { date: '2025-01-01' }, 'Ñandú', null],
  ]);

  it('is a valid zip with the parts Excel requires', () => {
    const files = readZip(bytes);
    expect(Object.keys(files).sort()).toEqual([
      '[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml',
      'xl/workbook.xml', 'xl/worksheets/sheet1.xml',
    ]);
    expect(files['xl/workbook.xml']).toContain('name="Facturas"');
  });

  it('writes the header row, numbers, money, Excel dates and escaped text', () => {
    const sheet = readZip(bytes)['xl/worksheets/sheet1.xml'];
    expect(sheet).toContain('<c r="A1" s="1" t="inlineStr"><is><t>ID</t></is></c>');   // bold header
    expect(sheet).toContain('<c r="A2"><v>1</v></c>');
    expect(sheet).toContain('<c r="B2" s="3"><v>46022</v></c>');                          // 2025-12-31
    expect(sheet).toContain('Alquiler &lt;oficina&gt; &amp; &quot;más&quot;');
    expect(sheet).toContain('<c r="D2" s="2"><v>100.5</v></c>');                          // money format 0.00
    expect(sheet).toContain('Ñandú');
    expect(sheet).not.toContain('r="D3"');                                                // null → empty cell
    expect(sheet).toContain('<autoFilter ref="A1:D3"/>');
  });

  it('cleans the sheet name', () => {
    const files = readZip(buildXlsx('A/B:C?[x]', ['h'], []));
    expect(files['xl/workbook.xml']).toContain('name="A B C  x"');
  });
});
