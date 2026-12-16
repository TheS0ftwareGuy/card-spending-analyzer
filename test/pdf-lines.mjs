// Node helper: read a PDF with pdfjs-dist (same version as the page's CDN build) and print/return lines.
import { readFileSync } from 'node:fs';
import pdfjsMod from 'pdfjs-dist/legacy/build/pdf.js';
const pdfjs = pdfjsMod.default || pdfjsMod;
import { pdfToLines } from '../src/parse-td-pdf.js';
export async function linesFromFile(path) {
  const data = new Uint8Array(readFileSync(path));
  const pdf = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  return pdfToLines(pdf);
}
if (process.argv[2]) {
  const pages = await linesFromFile(process.argv[2]);
  pages.forEach((p, i) => { console.log(`--- page ${i + 1}`); p.forEach(l => console.log(l)); });
}
