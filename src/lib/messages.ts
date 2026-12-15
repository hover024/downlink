import { browser } from 'wxt/browser';
import type { Settings } from '../core/settings';

/** Messages the UI sends to the background script. */
export type Message =
  | { type: 'refresh' }
  | { type: 'save-settings'; settings: Omit<Settings, 'accounts'> }
  | { type: 'connect-microsoft'; clientId: string; accountId?: string }
  | { type: 'disconnect-account'; accountId: string };

type ConnectMicrosoft = Extract<Message, { type: 'connect-microsoft' }>;

export function send(message: ConnectMicrosoft): Promise<string>;
export function send(message: Exclude<Message, ConnectMicrosoft>): Promise<void>;
export async function send(message: Message): Promise<string | void> {
  const response = await browser.runtime.sendMessage(message) as true | string | { error: string } | undefined;
  if (message.type === 'connect-microsoft' && typeof response === 'string') return response;
  if (message.type !== 'connect-microsoft' && response === true) return;
  throw new Error(typeof response === 'object' ? response.error : 'Downlink background did not respond.');
}
