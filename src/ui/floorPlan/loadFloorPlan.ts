import type { FloorPlan } from '../../state/planState';

/** Longest side of a rasterized PDF page in px; keeps detail without huge memory use. */
const PDF_TARGET_SIZE = 4000;

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = src;
  });
}

/** An opened PDF kept in memory so the user can switch pages without re-uploading. */
export interface PdfSource {
  fileName: string;
  pageCount: number;
  /** The PDF file as a data URL (stored with the plan for sharp zoomed rendering). */
  dataUrl: string;
  /** Render a 1-based page to a PNG data URL whose longer side is `maxSize` px. */
  renderPage(pageNumber: number, maxSize: number): Promise<string>;
  destroy(): Promise<void>;
}

export async function openPdf(file: File): Promise<PdfSource> {
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const dataUrl = await readAsDataUrl(file);
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const pdf = await loadingTask.promise;

  return {
    fileName: file.name,
    dataUrl,
    pageCount: pdf.numPages,
    async renderPage(pageNumber, maxSize) {
      const page = await pdf.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: maxSize / Math.max(base.width, base.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport, background: 'white' }).promise;
      page.cleanup();
      return canvas.toDataURL('image/png');
    },
    destroy: () => loadingTask.destroy(),
  };
}

export function isPdf(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

export function assertSupported(file: File): void {
  if (!isPdf(file) && !file.type.startsWith('image/')) {
    throw new Error('Nepodporovaný formát souboru. Nahrajte obrázek nebo PDF.');
  }
}

async function floorPlanFromSrc(
  src: string,
  fileName: string,
  extra: Pick<FloorPlan, 'sourceKind'> & Partial<Pick<FloorPlan, 'page' | 'pdfData'>>,
): Promise<FloorPlan> {
  const img = await loadImageElement(src);
  return { src, width: img.naturalWidth, height: img.naturalHeight, fileName, ...extra };
}

export async function loadImageFloorPlan(file: File): Promise<FloorPlan> {
  return floorPlanFromSrc(await readAsDataUrl(file), file.name, { sourceKind: 'image' });
}

export async function loadPdfPageFloorPlan(pdf: PdfSource, pageNumber: number): Promise<FloorPlan> {
  const src = await pdf.renderPage(pageNumber, PDF_TARGET_SIZE);
  return floorPlanFromSrc(src, pdf.fileName, {
    sourceKind: 'pdf',
    page: { number: pageNumber, count: pdf.pageCount },
    pdfData: pdf.dataUrl,
  });
}
