import type { Settings } from './settings';

export const optionalDataTypes = [
  'authenticationInfo',
  'locationInfo',
  'personalCommunications',
  'personallyIdentifyingInfo',
] as const;

export type DataType = typeof optionalDataTypes[number];

export const accountData = ['authenticationInfo', 'personallyIdentifyingInfo'] satisfies DataType[];
export const weatherData = ['locationInfo'] satisfies DataType[];
export const garminData = ['authenticationInfo', 'locationInfo'] satisfies DataType[];
export function sourceData(sourceId: string): DataType[] {
  if (sourceId === 'ics') return accountData;
  if (sourceId === 'weather') return weatherData;
  return [];
}

export const modelData = (settings: Settings): DataType[] => [
  'locationInfo', // The prompt includes the configured location or local time zone.
  'personallyIdentifyingInfo', // The persona and full source fields may identify people.
  ...(settings.provider.apiKey ? ['authenticationInfo'] as const : []),
  ...(settings.sources.some((source) => source.enabled && source.privacy === 'full'
    && ['gmail', 'google-calendar', 'm365-mail', 'm365-calendar', 'teams-chats', 'ics'].includes(source.sourceId))
    ? ['personalCommunications'] as const : []),
];
