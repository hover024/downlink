import type { BackgroundTheme } from '../core/background-theme';

export interface PhotoPlace {
  name: string;
  category: string;
  themes: readonly BackgroundTheme[];
}

/** Collections with identifiable places and photos suitable for a wide background. */
export const PHOTO_PLACES: readonly PhotoPlace[] = [
  { name: 'Iceland', category: 'Featured pictures of landscapes in Iceland', themes: ['mountains', 'coast'] },
  { name: 'Norway', category: 'Featured pictures of landscapes in Norway', themes: ['mountains', 'coast'] },
  { name: 'Canada', category: 'Featured pictures of landscapes in Canada', themes: ['mountains', 'countryside'] },
  { name: 'Türkiye', category: 'Featured pictures of landscapes in Turkey', themes: ['mountains', 'countryside'] },
  { name: 'Poland', category: 'Featured pictures of landscapes in Poland', themes: ['countryside'] },
  { name: 'Poland', category: 'Snowy landscapes in Poland', themes: ['snow'] },
  { name: 'Norway', category: 'Winter landscapes in Norway', themes: ['snow'] },
  { name: 'Iceland', category: 'Snow in Iceland', themes: ['snow'] },
  { name: 'France', category: 'Fog in France', themes: ['mist'] },
  { name: 'Switzerland', category: 'Fog in Switzerland', themes: ['mist'] },
  { name: 'Estonia', category: 'Fog in Estonia', themes: ['mist'] },
  { name: 'Portugal', category: 'Aerial photographs of coasts of Portugal', themes: ['coast'] },
  { name: 'Sydney', category: 'Cityscapes of Sydney', themes: ['city'] },
  { name: 'Singapore', category: 'Night in Singapore', themes: ['city', 'night'] },
  { name: 'Hong Kong', category: 'Hong Kong night skylines', themes: ['city', 'night'] },
  { name: 'New York City', category: 'Skyline of New York City', themes: ['city'] },
];
