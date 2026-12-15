import { browser } from 'wxt/browser';
import { KeychainError, manageKeychain } from './keychain';
import type { KeyStorage } from './policy';

const dataConsent = import.meta.env.FIREFOX
  ? { data_collection: ['websiteContent', 'authenticationInfo'] }
  : {};

export function access(storage: KeyStorage = 'session') {
  return storage === 'keychain'
    ? { permissions: ['nativeMessaging' as const] }
    : { origins: ['https://api.anthropic.com/*'] };
}
export function cloudPermissions(storage?: KeyStorage) {
  return { ...access(storage), ...dataConsent };
}

// Native Messaging is shared by Keychain and sync. Removing paid AI consent
// must not strand the shared ledger, or let a new sync grant re-enable AI.
export async function releaseAccess(storage: KeyStorage, consent = true) {
  if (storage === 'keychain') {
    await browser.storage.local.set({ keychainDisconnected: true });
    const { macVersion } = await browser.storage.local.get('macVersion');
    if (macVersion) {
      if (consent && import.meta.env.FIREFOX)
        await browser.permissions.remove({ ...dataConsent, permissions: [] });
      return;
    }
  }
  await browser.permissions.remove(consent ? cloudPermissions(storage) : access(storage));
}

export type Connection = { connected: boolean; problem?: string };
export async function cloudState(storage: KeyStorage = 'session'): Promise<Connection> {
  if (
    storage === 'keychain' &&
    (await browser.storage.local.get('keychainDisconnected')).keychainDisconnected
  )
    return { connected: false };
  if (!(await browser.permissions.contains(cloudPermissions(storage)))) return { connected: false };
  const session = browser.storage.session;
  const { haikuError } = await session.get('haikuError');
  try {
    const connected =
      storage === 'keychain'
        ? await manageKeychain('status')
        : !!(await session.get('haikuKey')).haikuKey;
    return { connected, problem: haikuError as string | undefined };
  } catch (error) {
    return {
      connected: false,
      problem: error instanceof KeychainError ? error.message : 'Could not check the saved key.',
    };
  }
}
