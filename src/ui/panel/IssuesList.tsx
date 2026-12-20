import type { Issue } from '../../domain/analysis';
import { issueMessage } from '../issueText';

interface Props {
  issues: Issue[];
  nameOf: (issue: Issue) => string;
  onSelect: (issue: Issue) => void;
}

const ORDER = { error: 0, warning: 1, info: 2 } as const;
const ICONS = { error: '⛔', warning: '⚠️', info: 'ℹ️' } as const;

export function IssuesList({ issues, nameOf, onSelect }: Props) {
  const sorted = [...issues].sort((x, y) => ORDER[x.severity] - ORDER[y.severity]);
  return (
    <section className="issues">
      <h3>Kontrola zapojení</h3>
      {sorted.length === 0 ? (
        <p className="ok small">Bez nalezených problémů.</p>
      ) : (
        <ul>
          {sorted.map((issue, i) => (
            <li key={`${issue.code}-${issue.nodeId ?? issue.branchId ?? ''}-${i}`}>
              <button className={`issue issue-${issue.severity}`} onClick={() => onSelect(issue)}>
                <span aria-hidden>{ICONS[issue.severity]}</span>
                <span>{issueMessage(issue, nameOf(issue))}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">
        Výpočet je orientační (proudy se sčítají bez ohledu na fázový posun, úbytek napětí jen z
        odporu vodiče). Nenahrazuje revizi.
      </p>
    </section>
  );
}
