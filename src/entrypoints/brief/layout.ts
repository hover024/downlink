import { STORAGE_KEYS } from '../../lib/storage-keys';
import { browser } from 'wxt/browser';

export const BRIEF_LAYOUT_KEY = STORAGE_KEYS.briefLayout;
export const BRIEF_LAYOUTS = { cards: 'Cards', journal: 'Journal', dashboard: 'Dashboard' } as const;
export type BriefLayout = keyof typeof BRIEF_LAYOUTS;

export function normalizeBriefLayout(value: unknown): BriefLayout {
  return value === 'journal' || value === 'dashboard' ? value : 'cards';
}

export async function loadBriefLayout(): Promise<BriefLayout> {
  return normalizeBriefLayout((await browser.storage.local.get(BRIEF_LAYOUT_KEY))[BRIEF_LAYOUT_KEY]);
}

export async function saveBriefLayout(value: BriefLayout): Promise<void> {
  await browser.storage.local.set({ [BRIEF_LAYOUT_KEY]: value });
}
