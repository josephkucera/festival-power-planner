import type { Consumer, Id } from '../../domain/model';
import { ConsumerIcon } from '../ConsumerIcon';
import { formatNumber } from '../format';

interface Props {
  consumers: Consumer[];
  /** Consumers are shown on the plan instead of being grouped into the strip. */
  expanded: boolean;
  onToggle: () => void;
  onSelect: (id: Id) => void;
}

/** Consumers plugged into a power strip; more than one are grouped on the plan. */
export function StripGroup({ consumers, expanded, onToggle, onSelect }: Props) {
  if (consumers.length === 0) return null;
  return (
    <>
      <h3>Zapojené spotřebiče</h3>
      <ul className="strip-group">
        {consumers.map((c) => (
          <li key={c.id}>
            <button className="link" onClick={() => onSelect(c.id)}>
              <ConsumerIcon icon={c.icon} /> {c.name}
            </button>{' '}
            <span className="muted small">{formatNumber(c.power / 1000, 2)} kW</span>
          </li>
        ))}
      </ul>
      {consumers.length > 1 && (
        <button onClick={onToggle}>
          {expanded ? 'Seskupit do lišty' : 'Zobrazit spotřebiče na plánu'}
        </button>
      )}
    </>
  );
}
