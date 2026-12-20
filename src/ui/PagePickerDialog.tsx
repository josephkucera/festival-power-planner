import { useEffect, useState } from 'react';
import type { PdfSource } from './floorPlan/loadFloorPlan';

const THUMBNAIL_SIZE = 240;

interface Props {
  pdf: PdfSource;
  /** Currently shown page, highlighted in the grid. */
  currentPage?: number;
  onSelect: (pageNumber: number) => void;
  onCancel: () => void;
}

export function PagePickerDialog({ pdf, currentPage, onSelect, onCancel }: Props) {
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});

  // Render thumbnails one by one so the first pages appear quickly.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (let n = 1; n <= pdf.pageCount && !cancelled; n++) {
        try {
          const src = await pdf.renderPage(n, THUMBNAIL_SIZE);
          if (!cancelled) setThumbnails((t) => ({ ...t, [n]: src }));
        } catch (err) {
          console.error(err);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdf]);

  const pages = Array.from({ length: pdf.pageCount }, (_, i) => i + 1);

  return (
    <div className="dialog-backdrop" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div className="dialog dialog-wide" role="dialog" aria-labelledby="page-picker-title">
        <h2 id="page-picker-title">Vyberte stránku s půdorysem</h2>
        <p>
          {pdf.fileName} má {pdf.pageCount} stran.
        </p>
        <div className="page-grid">
          {pages.map((n) => (
            <button
              key={n}
              className={`page-thumb${n === currentPage ? ' current' : ''}`}
              onClick={() => onSelect(n)}
              aria-label={`Stránka ${n}`}
              autoFocus={n === (currentPage ?? 1)}
            >
              {thumbnails[n] ? (
                <img src={thumbnails[n]} alt="" />
              ) : (
                <span className="page-thumb-loading">Načítám…</span>
              )}
              <span className="page-thumb-label">Strana {n}</span>
            </button>
          ))}
        </div>
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Zrušit
          </button>
        </div>
      </div>
    </div>
  );
}
