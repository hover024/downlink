import { STORE_BUILD } from '../../core/store-build';
import { useText } from '../../i18n/language';
import { useEffect, useId, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { accountData } from '../../core/data-permissions';
import type { Account, Source, SourceConfig, SourceInstance } from '../../core/types';
import { requestDataPermissions } from '../../lib/data-consent';
import { send } from '../../lib/messages';
import { GOOGLE_ORIGINS } from '../../lib/oauth/google-config';
import { validateMicrosoftClientId } from '../../lib/oauth/microsoft';
import { MICROSOFT_ORIGINS } from '../../lib/oauth/microsoft-config';
import { loadReconnectAccounts, onKeyChange } from '../../lib/storage';
import { githubNotificationsSource } from '../../sources/github-notifications';
import { paymentsDueSource } from '../../sources/payments-due';
import { GithubConnection } from './GithubConnection';
import { getAccountServices, standaloneSources } from './integration-sources';

interface Props {
  dataPermissions: boolean;
  accounts: Account[];
  instances: SourceInstance[];
  clientId: string;
  onAddSource: <C extends SourceConfig>(source: Source<C>, config?: SourceConfig, enabled?: boolean) => void;
  onAddMicrosoft: (accountId: string, selected: string[]) => void;
  onAddGoogle: (accountId: string) => void;
}

type Step = 'catalogue' | 'microsoft' | 'sign-in' | 'gmail' | 'github' | 'payments';
const TITLES: Record<Step, string> = {
  catalogue: 'Add integration', microsoft: 'Microsoft 365', 'sign-in': 'Microsoft sign-in', gmail: 'Google', github: 'GitHub',
  payments: paymentsDueSource.name,
};
type Feedback = { text: string; error?: boolean };

function GmailSetupLink() {
  return (
    <a href="https://github.com/hover024/downlink/blob/main/docs/setup-gmail.md" target="_blank" rel="noreferrer">
      Google helper setup guide
    </a>
  );
}

function Notice({ feedback }: { feedback: Feedback | undefined }) {
  if (!feedback) return null;
  return (
    <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'error small' : 'muted small'}>
      {feedback.text}
    </p>
  );
}

export function Integrations({ dataPermissions, accounts, instances, clientId, onAddSource, onAddMicrosoft, onAddGoogle }: Props) {
  const [reconnect, setReconnect] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const [dialogFeedback, setDialogFeedback] = useState<Feedback>();
  const [step, setStep] = useState<Step>('catalogue');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [reconnectAccount, setReconnectAccount] = useState<Account>();
  const [clientDraft, setClientDraft] = useState('');
  const [unselected, setUnselected] = useState<string[]>([]);
  const [mac, setMac] = useState(false);
  const t = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const title = useId();
  const redirect = browser.identity.getRedirectURL();
  const microsoftAccounts = accounts.filter((account) => account.provider === 'microsoft');
  const gmail = STORE_BUILD ? undefined : accounts.find((account) => account.provider === 'google');
  const gmailNeedsReconnect = gmail !== undefined && reconnect.includes(gmail.accountId);
  const googleAdded = gmail !== undefined && getAccountServices(instances, 'google', gmail.accountId).every(({ added }) => added);
  const connected = microsoftAccounts.filter((account) => !reconnect.includes(account.accountId));
  const selectedAccount = connected.find((account) => account.accountId === selectedAccountId);
  const services = selectedAccount ? getAccountServices(instances, 'microsoft', selectedAccount.accountId) : [];
  const toAdd = services.filter(({ id, added }) => !added && !unselected.includes(id)).map(({ id }) => id);
  const paymentAccounts = accounts.filter(({ accountId, provider }) => (!STORE_BUILD || provider === 'microsoft') && !reconnect.includes(accountId)
    && !instances.some((instance) => instance.sourceId === paymentsDueSource.id && instance.config.account === accountId));

  useEffect(() => {
    void loadReconnectAccounts().then(setReconnect);
    if (!STORE_BUILD) void browser.runtime.getPlatformInfo().then(({ os }) => setMac(os === 'mac'));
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
    const granted = await requestDataPermissions({ origins: MICROSOFT_ORIGINS }, accountData, dataPermissions);
    if (!granted) throw new Error('Allow access to Microsoft sign-in and Graph to connect.');
    const accountId = await send({ type: 'connect-microsoft', clientId: id, accountId: reconnectAccount?.accountId });
    chooseAccount(accountId);
    setStep('microsoft');
    setDialogFeedback({ text: 'Microsoft account connected.' });
  }, setDialogFeedback);

  const connectGoogle = () => run(async () => {
    const granted = await requestDataPermissions({ permissions: ['nativeMessaging'], origins: GOOGLE_ORIGINS }, accountData, dataPermissions);
    if (!granted) throw new Error('Allow access to the Downlink helper and Google APIs to connect.');
    const accountId = await send({ type: 'connect-google', accountId: gmail?.accountId });
    onAddGoogle(accountId);
    finish(googleAdded ? t('Google account reconnected.') : t('Google sources added. Choose Save to enable them.'));
  }, setDialogFeedback);

  return (
    <section id="integrations">
      <div className="integration-header">
        <h2>{t("Integrations")}</h2>
        <button className="primary" onClick={() => show('catalogue')} disabled={pending}>{t("+ Integration")}</button>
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
                <button onClick={() => { show('sign-in'); openSignIn(account); }} disabled={pending}>{t("Reconnect")}</button>
              ) : (
                <button onClick={() => { chooseAccount(account.accountId); show('microsoft'); }} disabled={pending}>{t("Add services")}</button>
              )}
              <button onClick={() => void run(async () => {
                if (!window.confirm(t('Disconnect account {name}?', { name: account.label }))) return;
                await send({ type: 'disconnect-account', accountId: account.accountId });
                setFeedback({ text: 'Microsoft account disconnected.' });
              }, setFeedback)} disabled={pending}>{t("Disconnect")}</button>
            </div>
          </div>
        );
      })}
      {!STORE_BUILD && gmail && (
        <div className="source account-row">
          <div className="account-details">
            <strong>{gmail.label}</strong>
            <div className={gmailNeedsReconnect ? 'error small' : 'muted small'}>
              Google · {t(gmailNeedsReconnect ? 'Needs reconnect' : 'Connected')}
            </div>
          </div>
          <div className="account-actions">
            <button onClick={() => show('gmail')} disabled={pending}>{t(gmailNeedsReconnect ? 'Reconnect' : 'Manage Google')}</button>
          </div>
        </div>
      )}
      <Notice feedback={feedback} />

      <dialog ref={dialog} className="integration-dialog" aria-labelledby={title} onClose={() => setStep('catalogue')} onCancel={(event) => {
        if (pending) event.preventDefault();
      }}>
        <div className="integration-header">
          <h3 id={title} ref={heading} tabIndex={-1}>
            {t(TITLES[step])}
          </h3>
          <button onClick={() => dialog.current?.close()} disabled={pending}>{t("Close")}</button>
        </div>

        {step === 'catalogue' && (
          <div className="integration-catalogue">
            <button className="integration-option" onClick={openMicrosoft}>
              <strong>Microsoft 365</strong>
              <span>{t("Teams chats, Outlook Inbox and Outlook Calendar")}</span>
            </button>
            {!STORE_BUILD && <button className="integration-option" onClick={() => setStep('gmail')} disabled={!mac}>
              <strong>Google</strong>
              <span>{t(mac ? 'Gmail Inbox for the last seven days and today’s Google Calendar' : 'Requires the macOS helper')}</span>
            </button>}
            {!STORE_BUILD && !mac && <div className="small"><GmailSetupLink /></div>}
            <button className="integration-option" onClick={() => setStep('github')}>
              <strong>GitHub</strong>
              <span>{t(githubNotificationsSource.description)}</span>
            </button>
            <button className="integration-option" onClick={() => {
              chooseAccount(paymentAccounts[0]?.accountId ?? '');
              setStep('payments');
            }}>
              <strong>{t(paymentsDueSource.name)} {STORE_BUILD && <span className="tag">{t('Experimental')}</span>}</strong>
              <span>{t(paymentsDueSource.description)}</span>
            </button>
            {standaloneSources.map((source) => (
              <button className="integration-option" key={source.id} onClick={() => {
                onAddSource(source);
                finish(t('{name} added. Choose Save to enable it.', { name: t(source.name) }));
              }}>
                <strong>{t(source.name)}</strong>
                <span>{t(source.description)}</span>
              </button>
            ))}
          </div>
        )}

        {step === 'github' && (
          <GithubConnection
            dataPermissions={dataPermissions}
            added={instances.some((instance) => instance.sourceId === githubNotificationsSource.id)}
            onAdd={() => {
              onAddSource(githubNotificationsSource);
              finish(t('GitHub Notifications added. Choose Save to enable it.'));
            }}
            onBack={() => setStep('catalogue')}
          />
        )}

        {step === 'payments' && (
          <>
            <p className="small muted">{t("Select a personal mailbox. Downlink reads matching messages and shares excerpts and payment fields only when permitted.")}</p>
            {paymentAccounts.length ? (
              <label className="field">
                <span className="label">{t("Account")}</span>
                <select value={selectedAccountId} onChange={(event) => chooseAccount(event.target.value)}>
                  {paymentAccounts.map((account) => (
                    <option key={account.accountId} value={account.accountId}>
                      {account.provider === 'google' ? 'Gmail' : 'Microsoft 365'} · {account.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : <p className="small muted">{t(STORE_BUILD ? "Connect Microsoft 365 to add a payment source." : "Connect Gmail or Microsoft 365 to add a payment source.")}</p>}
            <div className="account-actions">
              <button className="primary" disabled={!paymentAccounts.some(({ accountId }) => accountId === selectedAccountId)} onClick={() => {
                onAddSource(paymentsDueSource, { account: selectedAccountId }, !STORE_BUILD);
                finish(t('{name} added. Choose Save to enable it.', { name: t(paymentsDueSource.name) }));
              }}>{t("Add source")}</button>
              <button onClick={() => setStep('catalogue')}>{t("Back")}</button>
            </div>
          </>
        )}

        {!STORE_BUILD && step === 'gmail' && (
          <>
            {gmail && <p>{gmail.label}</p>}
            <p>{t("Connect one account to read Gmail Inbox messages from the last seven days and today’s events from your primary Google Calendar. Requires the macOS helper.")}</p>
            <p className="small"><GmailSetupLink /></p>
            <div className="account-actions">
              {(!gmail || gmailNeedsReconnect) && (
                <button className="primary" disabled={pending || !mac} onClick={() => void connectGoogle()}>
                  {t(pending ? 'Waiting for Google…' : gmail ? 'Reconnect Google' : 'Sign in with Google')}
                </button>
              )}
              {gmail && !gmailNeedsReconnect && !googleAdded && (
                <button className="primary" disabled={pending} onClick={() => {
                  onAddGoogle(gmail.accountId);
                  finish(t('Google sources added. Choose Save to enable them.'));
                }}>{t("Add Google sources")}</button>
              )}
              {gmail && (
                <button disabled={pending} onClick={() => void run(async () => {
                  if (!window.confirm(t('Disconnect account {name}?', { name: gmail.label }))) return;
                  await send({ type: 'disconnect-account', accountId: gmail.accountId });
                  finish(t('Google account disconnected.'));
                }, setDialogFeedback)}>{t("Disconnect")}</button>
              )}
              <button disabled={pending} onClick={() => { setStep('catalogue'); setDialogFeedback(undefined); }}>{t("Back")}</button>
            </div>
          </>
        )}

        {step === 'microsoft' && (
          <>
            <label className="field">
              <span className="label">{t("Account")}</span>
              <select value={selectedAccountId} onChange={(event) => chooseAccount(event.target.value)}>
                {!selectedAccount && <option value={selectedAccountId}>{t("Select an account")}</option>}
                {connected.map((account) => (
                  <option key={account.accountId} value={account.accountId}>
                    {account.tenantId ? `${account.label} (${account.tenantId})` : account.label}
                  </option>
                ))}
              </select>
            </label>
            {selectedAccount && (
              <fieldset className="integration-services">
                <legend>{t("Services")}</legend>
                {services.map(({ id, label, added }) => (
                  <label key={id}>
                    <input type="checkbox" checked={added || !unselected.includes(id)} disabled={added} onChange={(event) => {
                      const checked = event.target.checked;
                      setUnselected((current) => checked ? current.filter((value) => value !== id) : [...current, id]);
                    }} />
                    {label}
                    {added && <span className="muted small">{t("Added")}</span>}
                  </label>
                ))}
              </fieldset>
            )}
            <div className="account-actions">
              <button className="primary" disabled={!selectedAccount || !toAdd.length} onClick={() => {
                if (!selectedAccount || !toAdd.length) return;
                onAddMicrosoft(selectedAccount.accountId, toAdd);
                finish(t('Microsoft services added. Choose Save to enable them.'));
              }}>{t("Add selected services")}</button>
              <button onClick={() => openSignIn()}>{t("Connect another account")}</button>
              <button onClick={() => { setStep('catalogue'); setDialogFeedback(undefined); }}>{t("Back")}</button>
            </div>
          </>
        )}

        {step === 'sign-in' && (
          <>
            {reconnectAccount && <p>Reconnect {reconnectAccount.label}</p>}
            <p className="small muted">{t("Sign in to grant read-only access to your Microsoft 365 Inbox, Calendar and Teams chats.")}</p>
            <label className="field">
              <span className="label">{t("Microsoft Entra application (client) ID")}</span>
              <input value={clientDraft} onChange={(event) => setClientDraft(event.target.value)} disabled={pending} />
            </label>
            <label className="field">
              <span className="label">{t("OAuth redirect URI")}</span>
              <input value={redirect} readOnly />
            </label>
            <p className="small muted">
              <a href="https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app" target="_blank" rel="noreferrer">{t("Register an app in Microsoft Entra")}</a>
            </p>
            {clientId && clientDraft.trim().toLowerCase() !== clientId && (
              <p className="small muted">{t("Changing the application ID requires reconnecting the other Microsoft accounts.")}</p>
            )}
            <div className="account-actions">
              <button className="primary" onClick={() => void connect()} disabled={pending || !clientDraft.trim()}>
                {reconnectAccount ? 'Reconnect account' : t('Sign in with Microsoft')}
              </button>
              <button onClick={() => void run(async () => {
                await navigator.clipboard.writeText(redirect);
                setDialogFeedback({ text: 'Redirect URI copied.' });
              }, setDialogFeedback)} disabled={pending}>{t("Copy redirect URI")}</button>
              <button onClick={() => {
                if (connected.length) openMicrosoft();
                else setStep('catalogue');
                setDialogFeedback(undefined);
              }} disabled={pending}>{t("Back")}</button>
            </div>
            {reconnectAccount && <p className="small"><button className="link" onClick={() => openSignIn()} disabled={pending}>{t("Connect a different account")}</button></p>}
          </>
        )}
        <Notice feedback={dialogFeedback} />
      </dialog>
    </section>
  );
}
