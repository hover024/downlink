import { browser } from 'wxt/browser';
import type { Settings } from '../core/settings';
import type { BriefGenerationFeedback } from './brief-feedback';
import type { BackgroundResult } from './daily-background';

export interface GithubConnectionStatus {
  clientId?: string;
  connected: boolean;
  accessGranted: boolean;
  needsReconnect: boolean;
  attempt?: { id: string; userCode: string; nextPollAt: number; expiresAt: number };
}

interface Commands {
  refresh: [undefined, BriefGenerationFeedback];
  'catch-up': [undefined, void];
  'daily-background': [{ change: boolean }, BackgroundResult];
  'check-reviews': [undefined, void];
  'set-payment-paid': [{ key: string; paid: boolean }, void];
  'save-settings': [{ settings: Omit<Settings, 'accounts' | 'oauth'> }, number];
  'connect-microsoft': [{ clientId: string; accountId?: string }, string];
  'connect-google': [{ accountId?: string }, string];
  'disconnect-account': [{ accountId: string }, void];
  'garmin-connect': [{ apiKey: string; device: string }, void];
  'garmin-disconnect': [undefined, void];
  'garmin-refresh': [undefined, void];
  'github-status': [undefined, GithubConnectionStatus];
  'github-start': [{ clientId: string }, GithubConnectionStatus];
  'github-poll': [{ attemptId: string }, GithubConnectionStatus];
  'github-cancel': [{ attemptId: string }, GithubConnectionStatus];
  'github-disconnect': [undefined, GithubConnectionStatus];
}

export type Message<K extends keyof Commands = keyof Commands> = {
  [P in K]: { type: P } & (Commands[P][0] extends undefined ? unknown : Commands[P][0]);
}[K];

export type GithubMessage = Message<'github-status' | 'github-start' | 'github-poll' | 'github-cancel' | 'github-disconnect'>;

type Result<M extends Message> = Commands[M['type']][1];
type Reply<T> = { ok: true; data: T } | { ok: false; error: string };

export type MessageHandlers = { [K in keyof Commands]: (message: Message<K>) => Promise<Commands[K][1]> };

export function messageListener(handlers: Partial<MessageHandlers>) {
  return (input: unknown, _sender: unknown, reply: (value: Reply<unknown>) => void): boolean => {
    if (!input || typeof input !== 'object' || !('type' in input) || typeof input.type !== 'string'
      || !Object.hasOwn(handlers, input.type)) return false;
    const message = input as Message;
    // The discriminant checked above matches the handler's payload type.
    const handler = handlers[message.type] as (message: Message) => Promise<unknown>;
    Promise.resolve().then(() => handler(message)).then(
      (data) => reply({ ok: true, data }),
      (reason: unknown) => reply({ ok: false, error: reason instanceof Error ? reason.message : String(reason) }),
    );
    return true;
  };
}

export async function send<M extends Message>(message: M): Promise<Result<M>> {
  const response = await browser.runtime.sendMessage(message) as Reply<Result<M>> | undefined;
  if (!response) throw new Error('Downlink background did not respond.');
  if (!response.ok) throw new Error(response.error);
  return response.data;
}
