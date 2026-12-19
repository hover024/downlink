import { browser } from 'wxt/browser';

export interface GithubConnectionStatus {
  clientId?: string;
  connected: boolean;
  accessGranted: boolean;
  needsReconnect: boolean;
  attempt?: { id: string; userCode: string; nextPollAt: number; expiresAt: number };
}

export type GithubMessage =
  | { type: 'github-status' }
  | { type: 'github-start'; clientId: string }
  | { type: 'github-poll' | 'github-cancel'; attemptId: string }
  | { type: 'github-disconnect' };

export async function sendGithub(message: GithubMessage): Promise<GithubConnectionStatus> {
  const response = await browser.runtime.sendMessage(message) as GithubConnectionStatus | { error: string } | undefined;
  if (!response) throw new Error('Downlink background did not respond.');
  if ('error' in response) throw new Error(response.error);
  return response;
}
