import { useEffect, useState } from 'react';
import { loadImageElement } from '../floorPlan/loadFloorPlan';

export function useImage(src: string | undefined): HTMLImageElement | null {
  const [loaded, setLoaded] = useState<{ src: string; img: HTMLImageElement } | null>(null);
  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    loadImageElement(src).then(
      (img) => {
        if (!cancelled) setLoaded({ src, img });
      },
      () => {
        if (!cancelled) setLoaded(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [src]);
  return loaded && loaded.src === src ? loaded.img : null;
}
