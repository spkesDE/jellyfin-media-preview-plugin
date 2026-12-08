import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../src/config';
import { buildPreviewDeviceProfile, createDirectPlayCandidate } from '../../src/preview/directPlay';
import { canPlayH264 } from '../../src/preview/mediaSupport';
import { buildLocalTrailerTranscodeUrl, normalizeLocalTrailerCandidate } from '../../src/preview/trailer';

// Embedded engines such as QtWebEngine in older Jellyfin Media Player builds ship without
// proprietary codecs: canPlayType answers '' for H.264 and AAC, only WebM codecs remain.
function simulateEngineWithoutH264(): void {
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((type: string) =>
    /webm/.test(type) ? 'probably' : ''
  );
}

const originalSettings = {
  directPlayPreviewEnabled: config.directPlayPreviewEnabled,
  directPlayTranscodeFallbackEnabled: config.directPlayTranscodeFallbackEnabled
};

describe('engines without H.264', () => {
  beforeEach(() => {
    Object.assign(config, originalSettings, {
      directPlayPreviewEnabled: true,
      directPlayTranscodeFallbackEnabled: true
    });
    window.ApiClient = {
      getUrl(path: string, query?: Record<string, unknown>) {
        const url = new URL(`https://jellyfin.example/${path}`);
        Object.entries(query || {}).forEach(([key, value]) => {
          if (value !== null && value !== undefined) {
            url.searchParams.set(key, String(value));
          }
        });
        return url.toString();
      }
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.assign(config, originalSettings);
    delete window.ApiClient;
  });

  it('detects H.264 support from canPlayType', () => {
    expect(canPlayH264()).toBe(true);
    simulateEngineWithoutH264();
    expect(canPlayH264()).toBe(false);
  });

  it('starts no Direct Play transcode for a file the browser cannot play as is', () => {
    simulateEngineWithoutH264();

    expect(
      createDirectPlayCandidate({ Id: 'movie', RunTimeTicks: 6_000_000_000 }, { Id: 'source', Container: 'mkv' })
    ).toBeNull();
  });

  it('still tries a static file and drops only the transcode fallback', () => {
    simulateEngineWithoutH264();

    const candidate = createDirectPlayCandidate(
      { Id: 'movie', RunTimeTicks: 6_000_000_000 },
      { Id: 'source', Container: 'webm' }
    );

    expect(candidate?.src).toContain('/Videos/movie/stream.webm');
    expect(candidate?.fallbackSrc).toBeNull();
  });

  it('keeps the transcode fallback where H.264 plays', () => {
    const candidate = createDirectPlayCandidate(
      { Id: 'movie', RunTimeTicks: 6_000_000_000 },
      { Id: 'source', Container: 'mkv' }
    );

    expect(candidate?.src).toContain('/Videos/movie/stream.mp4');
  });

  it('never claims MP4 support with an empty codec list', () => {
    simulateEngineWithoutH264();

    const profile = buildPreviewDeviceProfile() as {
      DirectPlayProfiles: Array<{ Container: string; VideoCodec: string }>;
      TranscodingProfiles: unknown[];
    };

    expect(profile.DirectPlayProfiles.map((entry) => entry.Container)).toEqual(['webm']);
    expect(profile.DirectPlayProfiles.every((entry) => entry.VideoCodec)).toBe(true);
    expect(profile.TranscodingProfiles).toEqual([]);
  });

  it('skips the local trailer transcode but keeps a static trailer', () => {
    simulateEngineWithoutH264();

    expect(
      buildLocalTrailerTranscodeUrl('trailer', { Id: 'source', Container: 'mkv' }, { width: 16, height: 9 })
    ).toBeNull();
    expect(
      normalizeLocalTrailerCandidate({ Id: 'trailer', MediaSources: [{ Id: 'source', Container: 'mkv' }] })
    ).toBeNull();

    const staticTrailer = normalizeLocalTrailerCandidate({
      Id: 'trailer',
      MediaSources: [{ Id: 'source', Container: 'webm' }]
    });
    expect(staticTrailer?.src).toContain('/Videos/trailer/stream.webm');
    expect(staticTrailer?.fallbackSrc).toBeNull();
  });
});
