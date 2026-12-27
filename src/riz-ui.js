// Browser page for agent Riz: same full UI shell as the owner's /drive
// (sidebar, topbar, grid/list, search, sort, preview, detail, dark mode,
// mobile bottom nav, drag-drop upload queue), scoped server-side to the
// fixed backup-riz folder only. Auth is the separate backup token
// (Authorization: Bearer to /backup/*), held in page memory only; owner
// actions (rename/favorite/move/trash/folders) are hidden and the backup
// API cannot reach the owner's other files. See drive-ui.js RIZ mode.
import { drivePage } from './drive-ui.js';

export function rizPage() {
  return drivePage({ riz: true });
}
