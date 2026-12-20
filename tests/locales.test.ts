import { describe, expect, it } from 'vitest';
import { english, russian, textFor } from '../src/i18n/text';
import enManifest from '../src/public/_locales/en/messages.json';
import ruManifest from '../src/public/_locales/ru/messages.json';

describe('interface translations', () => {
  it('keeps the same locale keys and interpolates translated phrases', () => {
    expect(Object.keys(english).sort()).toEqual(Object.keys(russian).sort());
    expect(Object.keys(enManifest).sort()).toEqual(Object.keys(ruManifest).sort());
    expect(textFor('ru')('Downlink will retry at {time}.', { time: '21:00' })).toBe('Следующая попытка в 21:00.');
    expect(textFor('pl')('Save and generate now')).toBe('Save and generate now');
  });
});
