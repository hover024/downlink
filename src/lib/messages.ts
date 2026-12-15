import { browser } from 'wxt/browser';
import type { Settings } from '../core/settings';

/** Messages the UI sends to the background script. */
export type Message =
  | { type: 'refresh' }
  | { type: 'save-settings'; settings: Omit<Settings, 'accounts'> }
  | { type: 'connect-microsoft'; clientId: string; accountId?: string }
  | { type: 'disconnect-account'; accountId: string };

export async function send(message: Message): Promise<void> {
  const response = await browser.runtime.sendMessage(message) as true | { error: string } | undefined;
  if (response !== true) throw new Error(response?.error ?? 'Downlink background did not respond.');
}
