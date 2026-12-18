import { browser } from 'wxt/browser';

export type GarminMessage =
  | { type: 'garmin-connect'; apiKey: string; device: string }
  | { type: 'garmin-disconnect' }
  | { type: 'garmin-refresh' };

export async function sendGarmin(message: GarminMessage): Promise<void> {
  const result = await browser.runtime.sendMessage(message) as true | { error: string } | undefined;
  if (result !== true) throw new Error(result?.error ?? 'Downlink background did not respond.');
}
