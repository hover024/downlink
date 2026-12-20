import { browser } from 'wxt/browser';
import type { Settings } from '../core/settings';

/** Messages the UI sends to the background script. */
export type Message =
  | { type: 'refresh' }
  | { type: 'check-reviews' }
  | { type: 'set-payment-paid'; key: string; paid: boolean }
  | { type: 'save-settings'; settings: Omit<Settings, 'accounts' | 'oauth'> }
  | { type: 'connect-microsoft'; clientId: string; accountId?: string }
  | { type: 'connect-google'; accountId?: string }
  | { type: 'disconnect-account'; accountId: string };

type ConnectAccount = Extract<Message, { type: 'connect-microsoft' | 'connect-google' }>;
type SaveSettings = Extract<Message, { type: 'save-settings' }>;

export function send(message: ConnectAccount): Promise<string>;
export function send(message: SaveSettings): Promise<number>;
export function send(message: Exclude<Message, ConnectAccount | SaveSettings>): Promise<void>;
export async function send(message: Message): Promise<string | number | void> {
  const response = await browser.runtime.sendMessage(message) as true | string | number | { error: string } | undefined;
  const connecting = message.type === 'connect-microsoft' || message.type === 'connect-google';
  if (connecting && typeof response === 'string') return response;
  if (message.type === 'save-settings' && typeof response === 'number') return response;
  if (!connecting && response === true) return;
  throw new Error(response && typeof response === 'object' ? response.error : 'Downlink background did not respond.');
}
