import type { Issue } from '../../domain/analysis';
import { issueMessage, PRIORITY_ICONS, PRIORITY_LABELS, PRIORITY_ORDER } from '../issueText';

interface Props {
  issues: Issue[];
  nameOf: (issue: Issue) => string;
  onSelect: (issue: Issue) => void;
}

/** Wiring problems grouped by priority (high, medium, low). */
export function IssuesList({ issues, nameOf, onSelect }: Props) {
  return (
    <section className="issues">
      <h3>Kontrola zapojení</h3>
      {issues.length === 0 ? (
        <p className="ok small">Bez nalezených problémů.</p>
      ) : (
        PRIORITY_ORDER.map((priority) => {
          const group = issues.filter((i) => i.severity === priority);
          if (group.length === 0) return null;
          return (
            <div key={priority} className="issue-group">
              <h4 className={`issue-priority issue-priority-${priority}`}>
                {PRIORITY_LABELS[priority]} ({group.length})
              </h4>
              <ul>
                {group.map((issue, i) => (
                  <li key={`${issue.code}-${issue.nodeId ?? issue.branchId ?? ''}-${i}`}>
                    <button
                      className={`issue issue-${issue.severity}`}
                      onClick={() => onSelect(issue)}
                    >
                      <span aria-hidden>{PRIORITY_ICONS[issue.severity]}</span>
                      <span>{issueMessage(issue, nameOf(issue))}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })
      )}
      <p className="muted small">
        Výpočet je orientační (proudy se sčítají bez ohledu na fázový posun, úbytek napětí jen z
        odporu vodiče). Nenahrazuje revizi.
      </p>
    </section>
  );
}
