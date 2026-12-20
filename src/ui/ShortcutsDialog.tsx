import { SHORTCUTS } from './shortcuts';

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="dialog-backdrop" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="dialog shortcuts-dialog" role="dialog" aria-labelledby="shortcuts-title">
        <h2 id="shortcuts-title">Klávesové zkratky</h2>
        <table className="shortcuts">
          <tbody>
            {SHORTCUTS.map((s) => (
              <tr key={s.keys}>
                <td>
                  <kbd>{s.keys}</kbd>
                </td>
                <td>{s.action}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="dialog-actions">
          <button className="primary" onClick={onClose} autoFocus>
            Zavřít
          </button>
        </div>
      </div>
    </div>
  );
}
