// Browser page for the backup scope: same full UI shell as the owner's
// /drive page, but authenticated with the separate backup token
// (Authorization: Bearer <token> to /backup/*), held in page memory only.
// The token can only reach the one fixed backup folder; owner files are
// never listed and cannot be accessed through this page. See drive-ui.js.
import { drivePage } from './drive-ui.js';

export function backupPage() {
  return drivePage({ backup: true });
}
