/** A piece of text of a PDF page with its position (points; y grows downwards from the top of the page). */
export interface PdfItem {
  str: string;
  x: number;
  y: number;
  /** Font height. The tax forms print box numbers small and the amounts bigger, which is what tells them apart. */
  h: number;
  w: number;
}

/** The slice of the pdf.js API that is used (so tests can hand in the Node build). */
export interface PdfJsLike {
  getDocument(src: { data: Uint8Array } & Record<string, unknown>): {
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{
        getViewport(o: { scale: number }): { height: number };
        getTextContent(): Promise<{ items: unknown[] }>;
      }>;
    }>;
  };
  GlobalWorkerOptions?: { workerSrc: string };
}

/** Where the build copies the pdf.js worker (see the assets of angular.json). */
const WORKER_SRC = 'pdfjs/pdf.worker.min.mjs';

/** Loads pdf.js on demand: it is big and only needed when a document is dropped. */
async function loadPdfJs(): Promise<PdfJsLike> {
  const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsLike;
  if (lib.GlobalWorkerOptions && !lib.GlobalWorkerOptions.workerSrc) {
    lib.GlobalWorkerOptions.workerSrc = new URL(WORKER_SRC, globalThis.document?.baseURI ?? 'http://localhost/').toString();
  }
  return lib;
}

/** Text of every page with positions. Pages without a text layer (scans) come back empty. */
export async function extractPdfItems(data: Uint8Array, lib?: PdfJsLike): Promise<PdfItem[][]> {
  const pdfjs = lib ?? await loadPdfJs();
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
  const pages: PdfItem[][] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const height = page.getViewport({ scale: 1 }).height;
    const content = await page.getTextContent();
    const items: PdfItem[] = [];
    for (const raw of content.items) {
      const it = raw as { str?: string; transform?: number[]; width?: number; height?: number };
      if (typeof it.str !== 'string' || !it.str.trim() || !it.transform) continue;
      items.push({ str: it.str.trim(), x: it.transform[4], y: height - it.transform[5], h: it.height ?? 0, w: it.width ?? 0 });
    }
    pages.push(items);
  }
  return pages;
}
