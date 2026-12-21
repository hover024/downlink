# Changelog

This project follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.3.1]

### Added

- OpenAI and Claude model pickers, a list of compatible models available to an OpenAI project, and a sample brief test.
- Catch-up generation when the browser starts, gains focus, or opens the brief after missing its scheduled run.

### Fixed

- Use the current completion token parameter for the official OpenAI API and keep the existing request format for compatible servers.
- Preserve filenames and readable names when shortening addresses in summaries, and recognize inline Polish refund notices.
- Retry temporary source and model failures while preventing overlapping catch-up runs.

## [0.3.0]

### Added

- English and Russian interface translations, localized time formats and a first-run offline demo.
- Separate Chrome and Firefox store packages, package checks in CI, and a release guide.
- Tests for refresh recovery, settings migrations and Microsoft identity claims.

### Changed

- Settings migration preserves saved credentials, connected accounts and source privacy.
- The brief groups warnings and settings collapses source cards, with unsaved-change and disconnect confirmation.
- Payments due uses shared source hooks. New payment sources default to **Send times only**.
- Protected provider reads use a common fetch guard, and brief text and links are checked before rendering.

### Fixed

- Invoice totals take precedence over subtotals and fees. Zero balances and refunds stay out of payment candidates.
- Truncated output retries at most once with a larger limit. A maximum-size request fails without a duplicate call.
- RSS rejects incomplete documents, Teams filters system and bot messages, and retries preserve the last successful brief.

## [0.2.0]

### Added

- Daily browser brief with an offline demo, Microsoft 365 sources and a macOS Google helper.
- GitHub and RSS sources, weekly inbox context, payment detection, and fitness cards.
- Multiple layouts, daily Wikimedia backgrounds, and hourly weather.

[0.3.1]: https://github.com/hover024/downlink/compare/66bea5b...main
[0.3.0]: https://github.com/hover024/downlink/compare/9260f9b...66bea5b
[0.2.0]: https://github.com/hover024/downlink/tree/9260f9b
