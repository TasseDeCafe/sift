import { browser } from 'wxt/browser';
import { HaikuError, systemPrompt, validateLabels } from './haiku';

const host = 'app.sift.keychain';

type Operation =
  | { operation: 'status' | 'setup' | 'replace' | 'delete' }
  | { operation: 'classify'; texts: string[]; system: string };

type Reply = { present?: boolean; decisions?: unknown; error?: string; httpStatus?: number };

export class KeychainError extends Error {}

const messages: Record<string, string> = {
  unavailable:
    'Sift could not reach its Mac helper. Install it with pnpm keychain:install in the Sift project, then retry.',
  denied: 'The Mac helper could not verify this browser. Use Google Chrome or Firefox on macOS.',
  keychain: 'Keychain access failed. Unlock your login keychain and try again.',
  missing: 'The saved key is missing. Set up Keychain again.',
  cancelled: 'Keychain setup or removal was cancelled.',
  invalid: 'Check the key or update the Sift helper, then retry.',
  network: 'Could not reach Anthropic. Check your connection and try again.',
  response: 'Haiku returned an incomplete classification. Please retry.',
};

// This module is used only from extension pages and the background. The native
// helper owns all key entry and use. There is intentionally no "get key" message.
async function send(message: Operation): Promise<Reply> {
  let reply: Reply;
  try {
    reply = await browser.runtime.sendNativeMessage(host, message);
  } catch {
    throw new KeychainError(messages.unavailable);
  }
  if (!reply || typeof reply !== 'object') throw new KeychainError(messages.unavailable);
  if (reply.error === 'http' && typeof reply.httpStatus === 'number')
    throw new HaikuError(reply.httpStatus);
  if (reply.error) throw new KeychainError(messages[reply.error] ?? messages.response);
  return reply;
}

export async function manageKeychain(operation: 'status' | 'setup' | 'replace' | 'delete') {
  const { present } = await send({ operation });
  if (typeof present !== 'boolean') throw new KeychainError(messages.response);
  return present;
}

export async function classifyWithKeychain(texts: string[], instructions: string) {
  // A locked Keychain can wait for interaction longer than the HTTP timeout.
  // Never leave a feed blank while the host is waiting.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { decisions } = await Promise.race([
      send({ operation: 'classify', texts, system: systemPrompt(instructions) }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new KeychainError('The Mac helper timed out. Check Keychain access.')),
          18000,
        );
      }),
    ]);
    return validateLabels(decisions, texts.length);
  } finally {
    clearTimeout(timer);
  }
}
