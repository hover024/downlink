import { useEffect, useId, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import type { Account, Source, SourceInstance } from '../../core/types';
import { send } from '../../lib/messages';
import { validateMicrosoftClientId } from '../../lib/oauth/microsoft';
import { MICROSOFT_ORIGINS } from '../../lib/oauth/microsoft-config';
import { loadReconnectAccounts, onKeyChange } from '../../lib/storage';
import { getMicrosoftSources, standaloneSources, type MicrosoftSourceId } from './integration-sources';

interface Props {
  accounts: Account[];
  instances: SourceInstance[];
  clientId: string;
  onChangeClientId: (value: string) => void;
  onAddSource: (source: Source) => void;
  onAddMicrosoft: (accountId: string, selected: MicrosoftSourceId[]) => void;
}

type Step = 'catalogue' | 'microsoft' | 'sign-in';
type Feedback = { text: string; error?: boolean };

function Notice({ feedback }: { feedback: Feedback | undefined }) {
  if (!feedback) return null;
  return (
    <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'error small' : 'muted small'}>
      {feedback.text}
    </p>
  );
}

export function Integrations({ accounts, instances, clientId, onChangeClientId, onAddSource, onAddMicrosoft }: Props) {
  const [reconnect, setReconnect] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const [dialogFeedback, setDialogFeedback] = useState<Feedback>();
  const [step, setStep] = useState<Step>('catalogue');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [reconnectAccount, setReconnectAccount] = useState<Account>();
  const [clientDraft, setClientDraft] = useState('');
  const [unselected, setUnselected] = useState<MicrosoftSourceId[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const title = useId();
  const redirect = browser.identity.getRedirectURL();
  const microsoftAccounts = accounts.filter((account) => account.provider === 'microsoft');
  const connected = microsoftAccounts.filter((account) => !reconnect.includes(account.accountId));
  const selectedAccount = connected.find((account) => account.accountId === selectedAccountId);
  const services = selectedAccount ? getMicrosoftSources(instances, selectedAccount.accountId) : [];
  const toAdd = services.filter(({ id, added }) => !added && !unselected.includes(id)).map(({ id }) => id);

  useEffect(() => {
    void loadReconnectAccounts().then(setReconnect);
    return onKeyChange<string[]>('oauthReconnect', (ids) => setReconnect(ids ?? []));
  }, []);

  useEffect(() => {
    if (dialog.current?.open) heading.current?.focus();
  }, [step]);

  const chooseAccount = (accountId: string) => {
    setSelectedAccountId(accountId);
    setUnselected([]);
  };

  const show = (next: Step) => {
    setFeedback(undefined);
    setDialogFeedback(undefined);
    setStep(next);
    dialog.current?.showModal();
  };

  const openSignIn = (account?: Account) => {
    setClientDraft(clientId);
    setReconnectAccount(account);
    setDialogFeedback(undefined);
    setStep('sign-in');
  };

  const openMicrosoft = () => {
    if (!connected.length) {
      openSignIn(microsoftAccounts.find((account) => reconnect.includes(account.accountId)));
      return;
    }
    chooseAccount(connected[0]!.accountId);
    setStep('microsoft');
  };

  const finish = (text: string) => {
    dialog.current?.close();
    setFeedback({ text });
  };

  const run = async (action: () => Promise<void>, report: (next: Feedback | undefined) => void) => {
    setPending(true);
    report(undefined);
    try {
      await action();
    } catch (error) {
      report({ text: error instanceof Error ? error.message : String(error), error: true });
    } finally {
      setPending(false);
    }
  };

  const connect = () => run(async () => {
    const id = clientDraft.trim().toLowerCase();
    validateMicrosoftClientId(id);
    // Permission prompts must begin in the click handler.
    const granted = await browser.permissions.request({ origins: MICROSOFT_ORIGINS });
    if (!granted) throw new Error('Allow access to Microsoft sign-in and Graph to connect.');
    const accountId = await send({ type: 'connect-microsoft', clientId: id, accountId: reconnectAccount?.accountId });
    onChangeClientId(id);
    chooseAccount(accountId);
    setStep('microsoft');
    setDialogFeedback({ text: 'Microsoft account connected.' });
  }, setDialogFeedback);

  return (
    <section id="integrations">
      <div className="integration-header">
        <h2>Integrations</h2>
        <button className="primary" onClick={() => show('catalogue')} disabled={pending}>+ Integration</button>
      </div>
      {microsoftAccounts.map((account) => {
        const needsReconnect = reconnect.includes(account.accountId);
        return (
          <div className="source account-row" key={account.accountId}>
            <div className="account-details">
              <strong>{account.label}</strong>
              <div className={needsReconnect ? 'error small' : 'muted small'}>
                Microsoft 365 · {needsReconnect ? 'Needs reconnect' : 'Connected'}
              </div>
              {account.tenantId && <div className="muted small">Tenant {account.tenantId}</div>}
            </div>
            <div className="account-actions">
              {needsReconnect ? (
                <button onClick={() => { show('sign-in'); openSignIn(account); }} disabled={pending}>Reconnect</button>
              ) : (
                <button onClick={() => { chooseAccount(account.accountId); show('microsoft'); }} disabled={pending}>Add services</button>
              )}
              <button onClick={() => void run(async () => {
                await send({ type: 'disconnect-account', accountId: account.accountId });
                setFeedback({ text: 'Microsoft account disconnected.' });
              }, setFeedback)} disabled={pending}>Disconnect</button>
            </div>
          </div>
        );
      })}
      <Notice feedback={feedback} />

      <dialog ref={dialog} className="integration-dialog" aria-labelledby={title} onCancel={(event) => {
        if (pending) event.preventDefault();
      }}>
        <div className="integration-header">
          <h3 id={title} ref={heading} tabIndex={-1}>
            {step === 'catalogue' ? 'Add integration' : step === 'microsoft' ? 'Microsoft 365' : 'Microsoft sign-in'}
          </h3>
          <button onClick={() => dialog.current?.close()} disabled={pending}>Close</button>
        </div>

        {step === 'catalogue' && (
          <div className="integration-catalogue">
            <button className="integration-option" onClick={openMicrosoft}>
              <strong>Microsoft 365</strong>
              <span>Teams chats, Outlook Inbox and Outlook Calendar</span>
            </button>
            <div className="integration-option integration-unavailable">
              <strong>Gmail</strong>
              <span>Google account connection is unavailable.</span>
            </div>
            {standaloneSources.map((source) => (
              <button className="integration-option" key={source.id} onClick={() => {
                onAddSource(source);
                finish(`${source.name} added. Choose Save to enable it.`);
              }}>
                <strong>{source.name}</strong>
                <span>{source.description}</span>
              </button>
            ))}
          </div>
        )}

        {step === 'microsoft' && (
          <>
            <label className="field">
              <span className="label">Account</span>
              <select value={selectedAccountId} onChange={(event) => chooseAccount(event.target.value)}>
                {!selectedAccount && <option value={selectedAccountId}>Select an account</option>}
                {connected.map((account) => (
                  <option key={account.accountId} value={account.accountId}>
                    {account.tenantId ? `${account.label} (${account.tenantId})` : account.label}
                  </option>
                ))}
              </select>
            </label>
            {selectedAccount && (
              <fieldset className="integration-services">
                <legend>Services</legend>
                {services.map(({ id, label, added }) => (
                  <label key={id}>
                    <input type="checkbox" checked={added || !unselected.includes(id)} disabled={added} onChange={(event) => {
                      const checked = event.target.checked;
                      setUnselected((current) => checked ? current.filter((value) => value !== id) : [...current, id]);
                    }} />
                    {label}
                    {added && <span className="muted small">Added</span>}
                  </label>
                ))}
              </fieldset>
            )}
            <div className="account-actions">
              <button className="primary" disabled={!selectedAccount || !toAdd.length} onClick={() => {
                if (!selectedAccount || !toAdd.length) return;
                onAddMicrosoft(selectedAccount.accountId, toAdd);
                finish('Microsoft services added. Choose Save to enable them.');
              }}>Add selected services</button>
              <button onClick={() => openSignIn()}>Connect another account</button>
              <button onClick={() => { setStep('catalogue'); setDialogFeedback(undefined); }}>Back</button>
            </div>
          </>
        )}

        {step === 'sign-in' && (
          <>
            {reconnectAccount && <p>Reconnect {reconnectAccount.label}</p>}
            <label className="field">
              <span className="label">Microsoft Entra application (client) ID</span>
              <input value={clientDraft} onChange={(event) => setClientDraft(event.target.value)} disabled={pending} />
            </label>
            <label className="field">
              <span className="label">OAuth redirect URI</span>
              <input value={redirect} readOnly />
            </label>
            <p className="small muted">
              <a href="https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app" target="_blank" rel="noreferrer">Register an app in Microsoft Entra</a>
            </p>
            {clientId && clientDraft.trim().toLowerCase() !== clientId && (
              <p className="small muted">Changing the application ID requires reconnecting the other Microsoft accounts.</p>
            )}
            <div className="account-actions">
              <button className="primary" onClick={() => void connect()} disabled={pending || !clientDraft.trim()}>
                {reconnectAccount ? 'Reconnect account' : 'Sign in with Microsoft'}
              </button>
              <button onClick={() => void run(async () => {
                await navigator.clipboard.writeText(redirect);
                setDialogFeedback({ text: 'Redirect URI copied.' });
              }, setDialogFeedback)} disabled={pending}>Copy redirect URI</button>
              <button onClick={() => {
                if (connected.length) openMicrosoft();
                else setStep('catalogue');
                setDialogFeedback(undefined);
              }} disabled={pending}>Back</button>
            </div>
            {reconnectAccount && <p className="small"><button className="link" onClick={() => openSignIn()} disabled={pending}>Connect a different account</button></p>}
          </>
        )}
        <Notice feedback={dialogFeedback} />
      </dialog>
    </section>
  );
}
