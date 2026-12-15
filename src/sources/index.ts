import type { Source } from '../core/types';
import { gmailSource } from './gmail';
import { googleCalendarSource } from './google-calendar';
import { icsSource } from './ics';
import { m365CalendarSource } from './m365-calendar';
import { m365MailSource } from './m365-mail';
import { remindersSource } from './reminders';
import { teamsChatsSource } from './teams-chats';
import { weatherSource } from './weather';

/**
 * Every available source. Adding one = one file + one line here.
 * See CONTRIBUTING.md → "Adding a source".
 */
export const sources: Record<string, Source<any>> = {
  [icsSource.id]: icsSource,
  [weatherSource.id]: weatherSource,
  [remindersSource.id]: remindersSource,
  [m365CalendarSource.id]: m365CalendarSource,
  [m365MailSource.id]: m365MailSource,
  [teamsChatsSource.id]: teamsChatsSource,
  [gmailSource.id]: gmailSource,
  [googleCalendarSource.id]: googleCalendarSource,
};
