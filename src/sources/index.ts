import type { Source } from '../core/types';
import { icsSource } from './ics';
import { remindersSource } from './reminders';
import { weatherSource } from './weather';

/**
 * Every available source. Adding one = one file + one line here.
 * See CONTRIBUTING.md → "Adding a source".
 */
export const sources: Record<string, Source<any>> = {
  [icsSource.id]: icsSource,
  [weatherSource.id]: weatherSource,
  [remindersSource.id]: remindersSource,
};
