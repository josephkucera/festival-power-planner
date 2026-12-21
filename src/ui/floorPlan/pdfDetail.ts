import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type { Rect } from '../../domain/geometry';

/** The last opened document; plans are switched rarely, so one is enough. */
let cached: {
  data: string;
  doc: Promise<PDFDocumentProxy>;
  destroy: () => Promise<void>;
} | null = null;

function base64ToBytes(dataUrl: string): Uint8Array {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function documentFor(data: string): Promise<PDFDocumentProxy> {
  if (cached?.data === data) return cached.doc;
  const previous = cached;
  const task = (async () => {
    const pdfjs = await import('pdfjs-dist');
    const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    return pdfjs.getDocument({ data: base64ToBytes(data) });
  })();
  const doc = task.then((t) => t.promise);
  cached = { data, doc, destroy: () => task.then((t) => t.destroy()) };
  if (previous) void previous.destroy().catch(() => undefined);
  return doc;
}

/**
 * Render a region of a PDF page (in plan px) at `pixelScale` canvas px per plan px. The plan
 * raster is the page rendered to `planWidth` px wide, so plan px map linearly to PDF units.
 */
export async function renderPdfRegion(params: {
  data: string;
  pageNumber: number;
  planWidth: number;
  region: Rect;
  pixelScale: number;
  signal: AbortSignal;
}): Promise<HTMLCanvasElement | null> {
  const { data, pageNumber, planWidth, region, pixelScale, signal } = params;
  const doc = await documentFor(data);
  if (signal.aborted) return null;
  const page = await doc.getPage(pageNumber);
  const unit = page.getViewport({ scale: 1 });
  const planPerUnit = planWidth / unit.width;
  const viewport = page.getViewport({
    scale: planPerUnit * pixelScale,
    offsetX: -region.x * pixelScale,
    offsetY: -region.y * pixelScale,
  });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(region.width * pixelScale));
  canvas.height = Math.max(1, Math.ceil(region.height * pixelScale));
  const task: RenderTask = page.render({ canvas, viewport, background: 'white' });
  const cancel = () => task.cancel();
  signal.addEventListener('abort', cancel);
  try {
    await task.promise;
  } catch {
    return null; // cancelled
  } finally {
    signal.removeEventListener('abort', cancel);
  }
  return signal.aborted ? null : canvas;
}
