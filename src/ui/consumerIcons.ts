/**
 * Icons offered for consumer types. Most are emoji (no extra assets); a few drawn icons are
 * referenced by a plain key (e.g. `espresso`) and rendered from SVG.
 */
export const CONSUMER_ICONS: { icon: string; label: string }[] = [
  { icon: 'espresso', label: 'Kávovar' },
  { icon: '☕', label: 'Káva / šálek' },
  { icon: '⚙️', label: 'Mlýnek / stroj' },
  { icon: '🧊', label: 'Chlazení' },
  { icon: '💧', label: 'Voda / konvice' },
  { icon: '🔥', label: 'Ohřev / vařič' },
  { icon: '🍳', label: 'Kuchyně' },
  { icon: '🥛', label: 'Mléko' },
  { icon: '🧾', label: 'Pokladna' },
  { icon: '💻', label: 'Počítač' },
  { icon: '💡', label: 'Osvětlení' },
  { icon: '🔊', label: 'Zvuk' },
  { icon: '📺', label: 'Obrazovka' },
  { icon: '🌀', label: 'Ventilátor' },
  { icon: '🔌', label: 'Obecný spotřebič' },
];

export const DEFAULT_CONSUMER_ICON = '🔌';

/** Espresso machine: body with a gauge, group head with a portafilter and a cup below. */
const ESPRESSO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
<rect x="2.5" y="2" width="27" height="3.5" rx="1.2" fill="#212529"/>
<rect x="4" y="5" width="24" height="12.5" rx="2" fill="#7a4a2a"/>
<circle cx="16" cy="11" r="3.6" fill="#fff" stroke="#212529" stroke-width="1.4"/>
<path d="M16 11 L18.2 9.2" stroke="#c92a2a" stroke-width="1.4" stroke-linecap="round"/>
<rect x="11.5" y="17.5" width="9" height="3" fill="#212529"/>
<path d="M10 21.3 H22 L30 19.8" stroke="#212529" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
<path d="M11.5 23.8 H20.5 V26.5 A2.6 2.6 0 0 1 17.9 29.1 H14.1 A2.6 2.6 0 0 1 11.5 26.5 Z" fill="#fff" stroke="#212529" stroke-width="1.4"/>
<rect x="12.6" y="24.6" width="6.8" height="1.8" fill="#7a4a2a"/>
</svg>`;

const DRAWN_ICONS: Record<string, { svg: string; text: string }> = {
  espresso: { svg: ESPRESSO_SVG, text: '☕' },
};

/** Data URL of a drawn icon, or null for an emoji icon. */
export function iconImageUrl(icon: string): string | null {
  const drawn = DRAWN_ICONS[icon];
  return drawn ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawn.svg)}` : null;
}

/** Plain-text form of an icon, for places that cannot show images (e.g. a select). */
export function iconText(icon: string): string {
  return DRAWN_ICONS[icon]?.text ?? icon;
}
