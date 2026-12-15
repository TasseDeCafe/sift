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

export type Connection = { connected: boolean; problem?: string };
export async function cloudState(storage: KeyStorage = 'session'): Promise<Connection> {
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
