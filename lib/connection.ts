import { browser } from 'wxt/browser';

export const cloudPermissions = {
  origins: ['https://api.anthropic.com/*'],
  ...(import.meta.env.FIREFOX ? { data_collection: ['websiteContent', 'authenticationInfo'] } : {}),
};

export async function cloudState() {
  const { haikuKey, haikuError } = await browser.storage.session.get(['haikuKey', 'haikuError']);
  const allowed = await browser.permissions.contains(cloudPermissions);
  return { connected: !!haikuKey && allowed, problem: haikuError as string | undefined };
}
