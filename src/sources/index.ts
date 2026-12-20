import { STORE_BUILD } from '../core/store-build';
import { githubNotificationsSource } from './github-notifications';
import { gmailSource } from './gmail';
import { googleCalendarSource } from './google-calendar';
import { icsSource } from './ics';
import type { SourceIntegration } from './integration';
import { m365CalendarSource } from './m365-calendar';
import { m365MailSource } from './m365-mail';
import { paymentsDueSource } from './payments-due';
import { remindersSource } from './reminders';
import { rssSource } from './rss';
import { teamsChatsSource } from './teams-chats';
import { weatherSource } from './weather';

/**
 * Every available source. Adding one = one file + one line here.
 * See CONTRIBUTING.md → "Adding a source".
 * IDs come from saved settings, so lookups must only see registered keys.
 */
export const sources: Record<string, SourceIntegration<any>> = Object.assign(Object.create(null), {
  [icsSource.id]: icsSource,
  [weatherSource.id]: weatherSource,
  [remindersSource.id]: remindersSource,
  [rssSource.id]: rssSource,
  [m365CalendarSource.id]: m365CalendarSource,
  [m365MailSource.id]: m365MailSource,
  [teamsChatsSource.id]: teamsChatsSource,
  ...(STORE_BUILD ? {} : { [gmailSource.id]: gmailSource, [googleCalendarSource.id]: googleCalendarSource }),
  [githubNotificationsSource.id]: githubNotificationsSource,
  [paymentsDueSource.id]: paymentsDueSource,
} satisfies Record<string, SourceIntegration<any>>);
