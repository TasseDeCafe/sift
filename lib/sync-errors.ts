// Only return known codes to the settings page. Native failures and raw browser
// exceptions can contain paths, the extension ID or parts of the request.
export const syncHelp = {
  startup:
    'The browser couldn’t start the Mac helper. Close Sift settings, reopen them and try again.',
  registration:
    'The browser couldn’t find Sift’s Mac helper. Run pnpm keychain:install in the Sift folder, then retry.',
  denied:
    'The Mac helper could not verify this browser or extension. Check the browser and the registered Sift extension ID.',
  storage:
    'The helper couldn’t open the shared database. Check access to the Sift folder in Application Support and try again.',
  invalid:
    'The Mac helper rejected the sync data. Check that the extension and helper are both up to date.',
  incompatible:
    'The Mac helper returned an unexpected response. Update it with pnpm keychain:install and retry.',
  local:
    'Sift couldn’t read or save this browser’s settings. Reopen the settings page and try again.',
};
export type SyncIssue = keyof typeof syncHelp;
export class SyncError extends Error {
  issue: SyncIssue;
  constructor(issue: SyncIssue) {
    super(syncHelp[issue]);
    this.issue = issue;
  }
}

export function transportIssue(error: unknown): SyncIssue {
  const message = error instanceof Error ? error.message : '';
  if (
    /native (?:messaging )?(?:host|application).*not found|no such native application/i.test(
      message,
    )
  )
    return 'registration';
  if (/forbidden|not allowed|access denied/i.test(message)) return 'denied';
  return 'startup';
}
