import type { DisplayService } from '@service/display';
import type { StorageService } from '@service/storage';
import { describe, expect, it } from '@jest/globals';
import { SettingsService } from '@service/settings';

/** Read the settings a chart would find on a subsequent visit. */
function load(general: Record<string, unknown>): SettingsService {
  const storage: StorageService = {
    load: <T>(): T => ({ general } as T),
    save: () => {},
    remove: () => {},
  };
  return new SettingsService(storage, {} as DisplayService);
}

describe('saved scatter depth settings', () => {
  it('upgrades older settings without turning depth back on after a count of zero', () => {
    const echoes = { echoCount: 0, echoVolume: 35, echoDuration: 0.25 };
    const service = load(echoes);

    expect(service.loadSettings().general).toMatchObject({ scatterDepthMode: 'spatial', ...echoes });
    service.dispose();
  });

  it.each(['echo', 'off', 'spatial'])('keeps a saved choice of %s until reset', (scatterDepthMode) => {
    const service = load({ scatterDepthMode });

    expect(service.loadSettings().general.scatterDepthMode).toBe(scatterDepthMode);
    expect(service.resetSettings().general.scatterDepthMode).toBe('spatial');
    service.dispose();
  });

  it('selects the default for an unrecognised depth mode', () => {
    const service = load({ scatterDepthMode: 'unknown' });

    expect(service.loadSettings().general.scatterDepthMode).toBe('spatial');
    service.dispose();
  });
});
