import { useEffect, useState } from 'react';
import { requestDataPermissions } from '../../lib/data-consent';
import { GITHUB_DATA, GITHUB_ORIGINS, GITHUB_VERIFY } from '../../lib/oauth/github-config';
import { sendGithub, type GithubConnectionStatus } from '../../lib/oauth/github-messages';

const publicClientId = import.meta.env.WXT_PUBLIC_GITHUB_CLIENT_ID?.trim() ?? '';

interface Props {
  dataPermissions: boolean;
  added: boolean;
  onAdd: () => void;
  onBack: () => void;
}

export function GithubConnection({ dataPermissions, added, onAdd, onBack }: Props) {
  const [status, setStatus] = useState<GithubConnectionStatus>();
  const [clientId, setClientId] = useState(publicClientId);
  const [pending, setPending] = useState(false);
  const [pollPaused, setPollPaused] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const attempt = status?.attempt;

  useEffect(() => {
    let active = true;
    void sendGithub({ type: 'github-status' }).then((current) => {
      if (!active) return;
      setStatus(current);
      setClientId(publicClientId || current.clientId || '');
    }, (failure: Error) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!attempt || pending || pollPaused) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const next = await sendGithub({ type: 'github-poll', attemptId: attempt.id });
        if (active) {
          setStatus(next);
          if (!next.attempt && !next.connected) setError('This GitHub sign-in code expired. Start again.');
        }
      } catch (failure) {
        const current = await sendGithub({ type: 'github-status' }).catch(() => undefined);
        if (!active) return;
        if (current) setStatus(current);
        setError(failure instanceof Error ? failure.message : 'GitHub sign-in was interrupted.');
        setPollPaused(current === undefined || current.attempt !== undefined);
      }
    }, Math.max(100, Math.min(attempt.nextPollAt, attempt.expiresAt) - Date.now()));
    return () => { active = false; window.clearTimeout(timer); };
  }, [attempt, pending, pollPaused]);

  const run = async (action: () => Promise<GithubConnectionStatus>) => {
    setPending(true);
    setError('');
    setCopied(false);
    try {
      setStatus(await action());
      setPollPaused(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'GitHub could not complete the request.');
    } finally {
      setPending(false);
    }
  };

  const requestAccess = async () => {
    const granted = await requestDataPermissions({ origins: GITHUB_ORIGINS }, GITHUB_DATA, dataPermissions);
    if (!granted) throw new Error('Allow access to GitHub to read notifications.');
  };

  const connect = () => run(async () => {
    await requestAccess();
    return sendGithub({ type: 'github-start', clientId: clientId.trim() });
  });

  return (
    <>
      <p>Read unread review requests and mentions from one GitHub account. GitHub’s notifications permission also permits writes. Downlink only reads.</p>
      {attempt ? (
        <>
          <p>Open GitHub and enter <strong>{attempt.userCode}</strong>. Return here after authorizing.</p>
          <div className="account-actions">
            <a href={GITHUB_VERIFY} target="_blank" rel="noreferrer">Open GitHub</a>
            <button disabled={pending} onClick={() => void navigator.clipboard.writeText(attempt.userCode)
              .then(() => setCopied(true), () => setError('Select the displayed code to copy it.'))}>{copied ? 'Copied' : 'Copy code'}</button>
            {pollPaused && <button onClick={() => void run(() => sendGithub({ type: 'github-status' }))}>Resume checking</button>}
            <button disabled={pending} onClick={() => void run(() => sendGithub({ type: 'github-cancel', attemptId: attempt.id }))}>Cancel sign-in</button>
          </div>
        </>
      ) : status?.connected ? (
        <>
          <p role="status">{status.accessGranted ? 'GitHub connected.' : 'GitHub is connected. Downlink needs browser access to read notifications.'}</p>
          <div className="account-actions">
            {!status.accessGranted && (
              <button className="primary" disabled={pending} onClick={() => void run(async () => {
                await requestAccess();
                return sendGithub({ type: 'github-status' });
              })}>Restore GitHub access</button>
            )}
            {status.accessGranted && !added && <button className="primary" disabled={pending} onClick={onAdd}>Add GitHub Notifications</button>}
            <button disabled={pending} onClick={() => void run(() => sendGithub({ type: 'github-disconnect' }))}>Disconnect GitHub</button>
          </div>
        </>
      ) : (
        <>
          {!publicClientId && (
            <label className="field">
              <span className="label">GitHub OAuth App Client ID</span>
              <input value={clientId} onChange={(event) => setClientId(event.target.value)} disabled={pending} autoComplete="off" />
              <span className="help">
                Use the public Client ID of an OAuth App with Device Flow enabled.{' '}
                <a href="https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app" target="_blank" rel="noreferrer">Create a GitHub OAuth App</a>
              </span>
            </label>
          )}
          <div className="account-actions">
            <button className="primary" disabled={pending || !status || !clientId.trim()} onClick={() => void connect()}>
              {status?.needsReconnect ? 'Reconnect GitHub' : 'Sign in with GitHub'}
            </button>
          </div>
        </>
      )}
      {error && <p className="small error" role="alert">{error}</p>}
      <button disabled={pending} onClick={onBack}>Back</button>
    </>
  );
}
