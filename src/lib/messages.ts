import { browser } from 'wxt/browser';

/** Messages the UI sends to the background script. */
export type Message = { type: 'refresh' } | { type: 'reschedule' };

export function send(message: Message): Promise<unknown> {
  return browser.runtime.sendMessage(message);
}
