/** Builds a small, valid two-page A1 PDF for the seed data and the tests. */
export function samplePdf(number: string, title: string, note = ''): Buffer {
  const clean = (s: string) => s.replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, '\\$&');
  const page = (n: number) => [
    '6 w 80 80 2224 1524 re S 3 w 1700 80 604 260 re S',
    `BT /F1 48 Tf 1730 270 Td (${clean(number)}) Tj ET BT /F1 34 Tf 1730 200 Td (${clean(title)}) Tj ET BT /F1 28 Tf 1730 130 Td (Sheet ${n} of 2 ${clean(note)}) Tj ET`,
    '12 w 400 550 1000 800 re S 8 w 900 550 m 900 1350 l S 400 950 m 900 950 l S 2 w 400 480 m 1400 480 l S',
    'BT /F1 40 Tf 560 1130 Td (Living) Tj ET BT /F1 40 Tf 560 730 Td (Kitchen) Tj ET BT /F1 40 Tf 1070 950 Td (Studio) Tj ET BT /F1 30 Tf 850 430 Td (10 000) Tj ET',
  ].join('\n');
  const streams = [page(1), page(2)];
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    ...[6, 7].map((c) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 2384 1684] /Contents ${c} 0 R /Resources << /Font << /F1 5 0 R >> >> >>`),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...streams.map((s) => `<< /Length ${s.length} >>\nstream\n${s}\nendstream`),
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
