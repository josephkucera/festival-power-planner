import { iconImageUrl } from './consumerIcons';

/** Consumer icon in HTML: an emoji, or an image for drawn icons. */
export function ConsumerIcon({ icon }: { icon: string }) {
  const url = iconImageUrl(icon);
  return url ? <img className="consumer-icon-img" src={url} alt="" aria-hidden /> : <>{icon}</>;
}
