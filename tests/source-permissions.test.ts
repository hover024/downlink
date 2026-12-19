import { describe, expect, it, vi } from 'vitest';
import { runPipeline } from '../src/core/pipeline';
import { defaultSettings } from '../src/core/settings';
import type { SourceInstance } from '../src/core/types';
import { sources } from '../src/sources';
import type { SourceIntegration } from '../src/sources/integration';
import { modelData, sourcePermissions } from '../src/sources/permissions';

const source: SourceIntegration = {
  id: 'fixture-messages',
  name: 'Example messages',
  description: 'Fixture',
  defaultPrivacy: 'redacted',
  defaultConfig: { host: 'messages.example.test' },
  settings: [],
  requiredOrigins: ({ host }) => [`https://${host}/*`],
  dataPermissions: { collect: ['authenticationInfo'], modelWhenFull: ['personalCommunications'] },
  collect: async () => [],
};

const instance: SourceInstance = {
  instanceId: 'messages-1',
  sourceId: source.id,
  label: source.name,
  enabled: true,
  privacy: 'full',
  config: {},
};

describe('source integration permissions', () => {
  it('resolves collection requirements from module metadata and saved config', () => {
    expect(sourcePermissions(source, {})).toEqual({
      origins: ['https://messages.example.test/*'],
      data: ['authenticationInfo'],
    });
    expect(sourcePermissions(source, { host: 'custom.example.test' }).origins).toEqual(['https://custom.example.test/*']);
  });

  it('requests a new module’s data category only when it is enabled with full sharing', () => {
    const registry = { [source.id]: source };
    const base = defaultSettings();
    expect(modelData({ ...base, sources: [instance, instance] }, registry)).toEqual([
      'locationInfo', 'personallyIdentifyingInfo', 'personalCommunications',
    ]);
    for (const disabled of [
      { ...instance, enabled: false },
      { ...instance, privacy: 'redacted' as const },
      { ...instance, privacy: 'local' as const },
    ]) {
      expect(modelData({ ...base, sources: [disabled] }, registry)).toEqual(modelData(base, registry));
    }
  });

  it('does not call a collector when its declared access is denied', async () => {
    const collect = vi.fn(source.collect);
    const registry = { [source.id]: { ...source, collect } };
    const brief = await runPipeline({ ...defaultSettings(), sources: [instance] }, {
      sources: registry,
      providers: {},
      fetch: vi.fn(),
      allowSource: async (id, config) => {
        expect(sourcePermissions(registry[id]!, config).data).toEqual(['authenticationInfo']);
        throw new Error('Permission denied');
      },
    });
    expect(collect).not.toHaveBeenCalled();
    expect(brief.errors).toEqual([{ instanceId: instance.instanceId, label: instance.label, message: 'Permission denied' }]);
  });

  it('ignores unregistered source IDs that match object prototype properties', () => {
    const saved = { ...defaultSettings(), sources: [{ ...instance, sourceId: 'toString' }] };
    expect(sources[saved.sources[0]!.sourceId]).toBeUndefined();
    expect(modelData(saved, { [source.id]: source })).toEqual(modelData(defaultSettings(), sources));
  });
});
