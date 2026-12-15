import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import type { Account } from '../../core/types';
import { send } from '../../lib/messages';
import { validateMicrosoftClientId } from '../../lib/oauth/microsoft';
import { MICROSOFT_ORIGINS } from '../../lib/oauth/microsoft-config';
import { loadReconnectAccounts, onKeyChange } from '../../lib/storage';

interface Props {
  accounts: Account[];
  clientId: string;
  onChangeClientId: (value: string) => void;
}

export function Accounts({ accounts, clientId, onChangeClientId }: Props) {
  const [reconnect, setReconnect] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const redirect = browser.identity.getRedirectURL();

  useEffect(() => {
    void loadReconnectAccounts().then(setReconnect);
    return onKeyChange<string[]>('oauthReconnect', (ids) => setReconnect(ids ?? []));
  }, []);

  const run = async (action: () => Promise<void>, success: string) => {
    setPending(true);
    setFeedback(undefined);
    try {
      await action();
      setFeedback({ text: success });
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : String(error), error: true });
    } finally {
      setPending(false);
    }
  };

  const connect = (accountId?: string) => run(async () => {
    const id = clientId.trim().toLowerCase();
    validateMicrosoftClientId(id);
    // Call directly from the click handler, before awaiting other work.
    const granted = await browser.permissions.request({ origins: MICROSOFT_ORIGINS });
    if (!granted) throw new Error('Allow access to Microsoft sign-in and Graph to connect.');
    await send({ type: 'connect-microsoft', clientId: id, accountId });
    onChangeClientId(id);
  }, 'Microsoft account connected.');

  return (
    <section>
      <h2>Accounts</h2>
      <label className="field">
        <span className="label">Microsoft Application (client) ID</span>
        <input value={clientId} onChange={(e) => onChangeClientId(e.target.value)} disabled={pending} />
      </label>
      <label className="field">
        <span className="label">OAuth redirect URI</span>
        <input value={redirect} readOnly />
      </label>
      <div className="account-actions">
        <button onClick={() => void run(() => navigator.clipboard.writeText(redirect), 'Redirect URI copied.')} disabled={pending}>
          Copy
        </button>
        <button onClick={() => void connect()} disabled={pending || !clientId.trim()}>
          Connect Microsoft account
        </button>
      </div>
      {accounts.filter((account) => account.provider === 'microsoft').map((account) => {
        const needsReconnect = reconnect.includes(account.accountId);
        return (
          <div className="source account-row" key={account.accountId}>
            <div>
              <div>{account.label}</div>
              {account.tenantId && <div className="muted small">Tenant {account.tenantId}</div>}
              <div className={needsReconnect ? 'error small' : 'muted small'}>
                {needsReconnect ? 'Needs reconnect' : 'Connected'}
              </div>
            </div>
            <div className="account-actions">
              {needsReconnect && (
                <button onClick={() => void connect(account.accountId)} disabled={pending || !clientId.trim()}>Reconnect</button>
              )}
              <button onClick={() => void run(
                () => send({ type: 'disconnect-account', accountId: account.accountId }), 'Microsoft account disconnected.',
              )} disabled={pending}>Disconnect</button>
            </div>
          </div>
        );
      })}
      {feedback && (
        <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'error small' : 'muted small'}>
          {feedback.text}
        </p>
      )}
    </section>
  );
}
