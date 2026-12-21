import { WHEEL_ZOOM_STEP, sliderToZoom, zoomToSlider } from '../viewport';

interface Props {
  zoom: number;
  onZoom: (zoom: number) => void;
}

const STEPS = 1000;
/** The +/− buttons zoom by two wheel notches. */
const BUTTON_FACTOR = WHEEL_ZOOM_STEP * WHEEL_ZOOM_STEP;

/** Vertical zoom slider on the side of the canvas (logarithmic scale). */
export function ZoomSlider({ zoom, onZoom }: Props) {
  return (
    <div className="zoom-slider" onWheel={(e) => e.stopPropagation()}>
      <button title="Přiblížit" aria-label="Přiblížit" onClick={() => onZoom(zoom * BUTTON_FACTOR)}>
        +
      </button>
      <input
        type="range"
        aria-label="Přiblížení"
        title={`Přiblížení ${Math.round(zoom * 100)} %`}
        min={0}
        max={STEPS}
        value={Math.round(zoomToSlider(zoom) * STEPS)}
        onChange={(e) => onZoom(sliderToZoom(Number(e.target.value) / STEPS))}
      />
      <button title="Oddálit" aria-label="Oddálit" onClick={() => onZoom(zoom / BUTTON_FACTOR)}>
        −
      </button>
    </div>
  );
}
