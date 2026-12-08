import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../src/config';
import { getOrCreateCardState } from '../../src/cards/state';
import { showPreviewFrameLayer } from '../../src/cards/lifecycle';

const originalTransition = {
  previewTransitionMode: config.previewTransitionMode,
  previewTransitionDurationMs: config.previewTransitionDurationMs
};

function createHiddenFrame(): HTMLDivElement {
  const frame = document.createElement('div');
  frame.style.display = 'none';
  frame.style.visibility = 'hidden';
  frame.style.opacity = '0';
  return frame;
}

describe('preview frame fade', () => {
  let frameRequests: FrameRequestCallback[];

  beforeEach(() => {
    config.previewTransitionMode = 'fade';
    config.previewTransitionDurationMs = 180;
    frameRequests = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frameRequests.push(callback);
      return frameRequests.length;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.assign(config, originalTransition);
  });

  function flushFrames(): void {
    frameRequests.splice(0).forEach((callback) => callback(0));
  }

  it('fades the layer in when it appears', () => {
    const state = getOrCreateCardState(document.createElement('div'));
    const frame = createHiddenFrame();

    showPreviewFrameLayer(state, frame);

    expect(frame.style.opacity).toBe('0');
    flushFrames();
    expect(frame.style.opacity).toBe('1');
    expect(frame.style.transition).toContain('opacity 180ms');
  });

  it('keeps a visible layer opaque when the next trickplay frame is shown', () => {
    const state = getOrCreateCardState(document.createElement('div'));
    const frame = createHiddenFrame();
    showPreviewFrameLayer(state, frame);
    flushFrames();

    showPreviewFrameLayer(state, frame);

    expect(frame.style.opacity).toBe('1');
    expect(frameRequests).toHaveLength(0);
  });

  it('fades in again after the layer was hidden', () => {
    const state = getOrCreateCardState(document.createElement('div'));
    const frame = createHiddenFrame();
    showPreviewFrameLayer(state, frame);
    flushFrames();
    frame.style.visibility = 'hidden';
    frame.style.opacity = '0';

    showPreviewFrameLayer(state, frame);

    expect(frame.style.opacity).toBe('0');
    expect(frameRequests).toHaveLength(1);
  });
});
