import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../src/config';
import { applyTrailerPreview } from '../../src/preview/renderTrailer';
import { runtimeState } from '../../src/runtime';
import type { VideoPreview } from '../../src/types/preview';

const ITEM_ID = '0123456789abcdef0123456789abcdef';
const originalAudio = {
  trailerAudioEnabled: config.trailerAudioEnabled,
  trailerVolumePercent: config.trailerVolumePercent
};
const originalActivation = runtimeState.pageHasUserActivation;

function createCard(): HTMLElement {
  const card = document.createElement('div');
  card.className = 'card';
  card.dataset.id = ITEM_ID;
  card.innerHTML = '<div class="cardContent"><div class="cardImageContainer coveredImage"></div></div>';
  document.body.appendChild(card);
  return card;
}

function createPreview(source: 'direct-play' | 'trailer'): VideoPreview {
  return {
    source,
    itemId: ITEM_ID,
    trailer: {
      provider: source === 'direct-play' ? 'direct-play' : 'local-trailer',
      kind: 'video',
      title: 'Preview',
      src: `https://jellyfin.example/Videos/${ITEM_ID}/stream.mp4?source=${source}`,
      aspectRatio: { width: 16, height: 9 }
    },
    info: { frameWidth: 16, frameHeight: 9 }
  } as VideoPreview;
}

function renderVideo(source: 'direct-play' | 'trailer'): HTMLVideoElement {
  const card = createCard();
  applyTrailerPreview(card, createPreview(source));
  const video = card.querySelector('video');
  expect(video).not.toBeNull();
  return video as HTMLVideoElement;
}

describe('preview audio', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 320,
      height: 180,
      top: 0,
      left: 0,
      right: 320,
      bottom: 180,
      x: 0,
      y: 0,
      toJSON: () => ({})
    } as DOMRect);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    runtimeState.pageHasUserActivation = true;
    config.trailerAudioEnabled = true;
    config.trailerVolumePercent = 60;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.assign(config, originalAudio);
    runtimeState.pageHasUserActivation = originalActivation;
  });

  it('starts Direct Play with the saved sound setting', () => {
    const video = renderVideo('direct-play');

    expect(video.muted).toBe(false);
    expect(video.volume).toBeCloseTo(0.6);
  });

  it('treats Direct Play and trailers alike', () => {
    const directPlay = renderVideo('direct-play');
    const trailer = renderVideo('trailer');

    expect([directPlay.muted, directPlay.volume]).toEqual([trailer.muted, trailer.volume]);
  });

  it('plays muted when the browser blocks playback with sound', async () => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValueOnce(new DOMException('blocked', 'NotAllowedError'))
      .mockResolvedValue(undefined);

    const video = renderVideo('direct-play');
    await vi.waitFor(() => expect(play).toHaveBeenCalledTimes(2));

    expect(video.muted).toBe(true);
    expect(config.trailerAudioEnabled).toBe(true);
  });

  it('does not retry muted for other playback errors', async () => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValue(new DOMException('aborted', 'AbortError'));

    const video = renderVideo('direct-play');
    await Promise.resolve();
    await Promise.resolve();

    expect(play).toHaveBeenCalledTimes(1);
    expect(video.muted).toBe(false);
  });

  it('keeps Direct Play muted when the saved setting is muted', () => {
    config.trailerAudioEnabled = false;

    const video = renderVideo('direct-play');

    expect(video.muted).toBe(true);
  });
});
