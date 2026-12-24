/** Safety nets for browser storage: the File-menu list of earlier projects, and the notice shown when
 *  saving fails or the stored project could not be read. */
import { listRecent, clearRecent, forgetRecent, readUnreadable, clearUnreadable, type RecentProject } from '../state/persist';
import { readProject } from '../state/repair';
import { flushAutosave, useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { loadProject, saveProjectJson } from '../lib/projectActions';
import { downloadBlob } from '../lib/files';
import { timeAgo } from '../lib/format';
import { confirmDialog } from './Dialogs';
import { MenuItem } from './Menu';
import { AlertTriangle, Clock } from './icons';

function openRecent(r: RecentProject) {
  const read = readProject(r.project);
  if (!read.ok) return useUi.getState().toast(`Could not open it: ${read.error}`, 'error');
  forgetRecent(r.key);
  const kept = loadProject(read.project);
  useUi.getState().toast(`Opened “${read.project.name}”${kept}`);
}

export function RecentProjectsMenu({ close }: { close: () => void }) {
  const items = listRecent();
  if (!items.length) return null;
  return (
    <>
      <div className="menu-label">Recent projects in this browser</div>
      {items.map((r) => (
        <MenuItem key={r.key} icon={<Clock size={14} />} onClick={() => (close(), openRecent(r))} testId="menu-recent">
          <span className="ellipsis" style={{ maxWidth: 260, display: 'inline-block', verticalAlign: 'bottom' }} title={r.project.name}>
            {r.project.name}
          </span>{' '}
          <span className="muted tiny">
            {r.reason === 'version' ? 'earlier version · ' : ''}
            {timeAgo(Date.parse(r.project.updatedAt))}
          </span>
        </MenuItem>
      ))}
      <div className="menu-sep" />
    </>
  );
}

export function StorageNotice() {
  const saveError = useProjectStore((s) => s.saveError);
  const unreadable = useProjectStore((s) => s.unreadable);
  if (!saveError && !unreadable) return null;
  const nRecent = listRecent().length;
  return (
    <div className="callout fail" role="alert" style={{ margin: 12 }} data-testid="storage-notice">
      <AlertTriangle size={14} />
      <div className="grow">
        {saveError ? (
          <>
            <strong>Your changes are not being saved: {saveError}.</strong> Save the project to a file now.
            {nRecent > 0 && ` Removing the ${nRecent} project${nRecent === 1 ? '' : 's'} under File → Recent projects frees space.`}
          </>
        ) : (
          <>
            <strong>A project saved in this browser could not be opened.</strong> {unreadable} The original data is still here and can be downloaded.
          </>
        )}
      </div>
      {saveError ? (
        <>
          <button className="btn btn-sm btn-primary" onClick={saveProjectJson}>
            Save to file
          </button>
          {nRecent > 0 && (
            <button
              className="btn btn-sm btn-danger"
              onClick={async () => {
                const ok = await confirmDialog({
                  title: 'Remove recent projects?',
                  body: `${listRecent().map((r) => `“${r.project.name}”`).join(', ')} will be deleted from this browser. This cannot be undone.`,
                  confirmLabel: 'Remove them',
                  danger: true,
                });
                if (!ok) return;
                clearRecent();
                flushAutosave();
              }}
            >
              Remove recent projects
            </button>
          )}
          <button className="btn btn-sm" onClick={flushAutosave}>
            Try again
          </button>
        </>
      ) : (
        <>
          <button className="btn btn-sm btn-primary" onClick={() => downloadBlob(new Blob([readUnreadable() ?? ''], { type: 'application/json' }), 'satsheet-recovered.json')}>
            Download the original data
          </button>
          <button
            className="btn btn-sm"
            onClick={() => {
              clearUnreadable();
              useProjectStore.setState({ unreadable: null });
            }}
          >
            Discard it
          </button>
        </>
      )}
    </div>
  );
}
