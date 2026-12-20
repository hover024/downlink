# Repository instructions

## Branches and pull requests

- Make every change on a separate branch and submit it through a pull request targeting `main`. Never commit or push directly to `main`, including for version bumps, release files, or documentation.
- Keep each pull request focused on one topic. Open pull requests against `main` only.
- Before opening a pull request, run `npm run typecheck`, `npm test`, `npm run build`, and `npm run build:firefox`.
- Describe what changed, the decisions and their rationale, the checks run, what requires a real account to verify, and the steps for the user to check manually.

## Data access and architecture

- Request only read-only OAuth scopes. Use GET for provider data APIs through the guard in `src/lib/read-only-fetch.ts`. Add every new provider data API host to `PROTECTED_HOSTS` and test that the guard rejects writes to it.
- Never change the state of emails, messages, or notifications, including read status, labels, and archiving.
- Keep real client IDs, tokens, email addresses, and personal data out of code, fixtures, screenshots, and commits.
- Keep `src/core` independent of `browser.*`. Make only backward-compatible changes to the public interfaces in `src/core/types.ts` and explain them in the pull request.
