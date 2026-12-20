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

async function rasterizePdf(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data });
  try {
    const pdf = await loadingTask.promise;
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = PDF_TARGET_SIZE / Math.max(base.width, base.height);
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport, background: 'white' }).promise;
    return canvas.toDataURL('image/png');
  } finally {
    await loadingTask.destroy();
  }
}

export function isPdf(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

/** Load an image or the first page of a PDF as a floor plan. */
export async function loadFloorPlan(file: File): Promise<FloorPlan> {
  const pdf = isPdf(file);
  if (!pdf && !file.type.startsWith('image/')) {
    throw new Error('Nepodporovaný formát souboru. Nahrajte obrázek nebo PDF.');
  }
  const src = pdf ? await rasterizePdf(file) : await readAsDataUrl(file);
  const img = await loadImageElement(src);
  return {
    src,
    width: img.naturalWidth,
    height: img.naturalHeight,
    fileName: file.name,
    sourceKind: pdf ? 'pdf' : 'image',
  };
}
