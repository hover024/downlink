import { browser } from 'wxt/browser';
import type { Account } from '../../core/types';

const HOST = 'io.downlink.gmail';

export class GmailHelperError extends Error {
  constructor(message: string, readonly requiresSignIn = false) { super(message); }
}

interface Reply {
  ok?: boolean;
  configured?: boolean;
  accountId?: string;
  email?: string;
  accessToken?: string;
  error?: string;
  reconnect?: boolean;
}

async function request(action: 'connect' | 'token' | 'disconnect', accountId?: string): Promise<Reply> {
  if (!await browser.permissions.contains({ permissions: ['nativeMessaging'] })) {
    throw new GmailHelperError('Allow Downlink to access the Gmail helper in Settings.');
  }
  return new Promise((resolve, reject) => {
    const port = browser.runtime.connectNative(HOST);
    const timeout = setTimeout(() => {
      port.disconnect();
      reject(new GmailHelperError('The Gmail helper timed out. Try again in Settings.'));
    }, action === 'connect' ? 215_000 : 18_000);

    port.onMessage.addListener((reply: Reply | undefined) => {
      clearTimeout(timeout);
      if (reply?.ok === true) resolve(reply);
      else reject(new GmailHelperError(reply?.error ?? 'The Gmail helper returned an invalid response.', reply?.reconnect === true));
      port.disconnect();
    });
    port.onDisconnect.addListener(() => {
      clearTimeout(timeout);
      // Firefox exposes the error on the port. Chromium uses runtime.lastError.
      const chromeError = browser.runtime.lastError?.message;
      const firefoxError = (port as typeof port & { error?: { message?: string } }).error?.message;
      const connectionError = chromeError ?? firefoxError ?? '';
      if (/native messaging host not found|no such native application/i.test(connectionError)) {
        reject(new GmailHelperError('Helper not installed'));
      } else {
        reject(new GmailHelperError('The Gmail helper disconnected before replying. Check its installation and browser registration.'));
      }
    });
    try { port.postMessage({ action, accountId }); } catch {
      clearTimeout(timeout);
      port.disconnect();
      reject(new GmailHelperError('Could not send a request to the Gmail helper.'));
    }
  });
}

export async function connectGmail(accountId?: string): Promise<Account> {
  const reply = await request('connect', accountId);
  if (!reply.accountId || !/^google:\d+$/.test(reply.accountId) || !reply.email) {
    throw new GmailHelperError('The Gmail helper returned an invalid account.');
  }
  return { provider: 'google', accountId: reply.accountId, label: reply.email, username: reply.email };
}

export async function gmailAccessToken(accountId: string): Promise<string> {
  const reply = await request('token', accountId);
  if (!reply.accessToken) throw new GmailHelperError('The Gmail helper did not return an access token.');
  return reply.accessToken;
}

export async function disconnectGmail(accountId: string): Promise<void> {
  await request('disconnect', accountId);
}
