import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectGmail } from '../src/lib/oauth/google-local';

const fake = vi.hoisted(() => ({
  contains: vi.fn(),
  connectNative: vi.fn(),
  lastError: undefined as { message: string } | undefined,
}));

vi.mock('wxt/browser', () => ({
  browser: {
    permissions: { contains: fake.contains },
    runtime: {
      connectNative: fake.connectNative,
      get lastError() { return fake.lastError; },
    },
  },
}));

afterEach(() => {
  vi.resetAllMocks();
  fake.lastError = undefined;
});

function registerPort(firefoxError?: string, reply?: { ok: false; error: string }) {
  let onMessage: ((message: typeof reply) => void) | undefined;
  let onDisconnect: (() => void) | undefined;
  fake.connectNative.mockReturnValue({
    error: firefoxError ? { message: firefoxError } : undefined,
    postMessage: () => queueMicrotask(() => reply ? onMessage?.(reply) : onDisconnect?.()),
    disconnect: vi.fn(),
    onMessage: { addListener: (listener: typeof onMessage) => { onMessage = listener; } },
    onDisconnect: { addListener: (listener: typeof onDisconnect) => { onDisconnect = listener; } },
  });
  fake.contains.mockResolvedValue(true);
}

describe('Google native messaging', () => {
  it('identifies a missing native host in Chrome', async () => {
    fake.lastError = { message: 'Specified native messaging host not found.' };
    registerPort();
    await expect(connectGmail()).rejects.toThrow('Helper not installed');
  });

  it('identifies a missing native host in Firefox and Zen', async () => {
    registerPort('No such native application io.downlink.gmail');
    await expect(connectGmail()).rejects.toThrow('Helper not installed');
  });

  it('preserves the message when an installed helper needs its credential', async () => {
    registerPort(undefined, { ok: false, error: 'Import a Google Desktop app credential in the Downlink helper first.' });
    await expect(connectGmail()).rejects.toThrow('Import a Google Desktop app credential');
  });

  it('reports an unexpected disconnect separately from a missing host', async () => {
    registerPort('Native host has exited.');
    await expect(connectGmail()).rejects.toThrow('disconnected before replying');
  });
});
