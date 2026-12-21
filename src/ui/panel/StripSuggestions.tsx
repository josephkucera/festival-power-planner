import type { Id } from '../../domain/model';
import type { StripSuggestion } from '../../domain/strips';
import { formatNumber } from '../format';

interface Props {
  suggestions: StripSuggestion[];
  nameOf: (id: Id) => string;
  onApply: (suggestion: StripSuggestion) => void;
  onShow: (suggestion: StripSuggestion) => void;
}

/** Cables that can be joined into one cable with a power strip. */
export function StripSuggestions({ suggestions, nameOf, onApply, onShow }: Props) {
  if (suggestions.length === 0) return null;
  return (
    <section className="strip-suggestions">
      <h3>Zásuvková lišta</h3>
      <ul>
        {suggestions.map((s) => (
          <li key={s.branchIds.join('|')}>
            <button className="link" onClick={() => onShow(s)}>
              {s.consumerIds.map(nameOf).join(', ')}
            </button>
            <span className="small muted">
              {' '}
              z {nameOf(s.distributorId)}: {s.branchIds.length} kabely lze nahradit jedním kabelem s
              lištou ({formatNumber(s.current, 1)} A).
            </span>
            <button onClick={() => onApply(s)}>Spojit do lišty</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
