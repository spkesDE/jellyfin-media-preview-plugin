import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCardImageElement } from '../../src/cards/discovery';
import { replaceChildNodes } from '../../src/core/dom';
import { sizeEmbedToCover } from '../../src/detailPreview/detailPreview';

// webOS 6 runs Chromium 79 and Jellyfin Media Player 1.x runs Chromium 83.

describe('replaceChildNodes', () => {
  it('replaces every existing child', () => {
    const parent = document.createElement('div');
    parent.innerHTML = '<span>old</span> text <b>more</b>';
    const icon = document.createElement('i');

    replaceChildNodes(parent, icon);

    expect(Array.from(parent.childNodes)).toEqual([icon]);
  });

  it('empties the element when no nodes are given', () => {
    const parent = document.createElement('div');
    parent.innerHTML = '<span>old</span>';

    replaceChildNodes(parent);

    expect(parent.childNodes.length).toBe(0);
  });
});

describe('card image fallback selector', () => {
  it('skips the overlay details link and picks the image container', () => {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <a class="cardImageContainer" href="#/details?id=0123456789abcdef0123456789abcdef"></a>
      <div class="cardImageContainer" id="real"></div>
    `;

    expect(getCardImageElement(card)?.id).toBe('real');
  });

  it('accepts an image container link that is not a details link', () => {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = '<a class="cardImageContainer" id="link" href="#/list"></a>';

    expect(getCardImageElement(card)?.id).toBe('link');
  });
});

describe('sizeEmbedToCover', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function setup(width: number, height: number) {
    const root = document.createElement('div');
    root.getBoundingClientRect = () => ({ width, height }) as DOMRect;
    const iframe = document.createElement('iframe');
    let callback: ResizeObserverCallback = () => undefined;
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          callback = cb;
        }
        observe() {}
        disconnect = disconnect;
      }
    );
    return { root, iframe, resize: () => callback([], {} as ResizeObserver), disconnect };
  }

  it('covers a wide backdrop from script without container queries', () => {
    vi.stubGlobal('CSS', { supports: () => false });
    const { root, iframe, resize, disconnect } = setup(1600, 600);

    const cleanup = sizeEmbedToCover(root, iframe);
    resize();

    expect(iframe.style.width).toBe('1600px');
    expect(iframe.style.height).toBe('900px');
    cleanup();
    expect(disconnect).toHaveBeenCalled();
  });

  it('covers a tall backdrop from script without container queries', () => {
    vi.stubGlobal('CSS', { supports: () => false });
    const { root, iframe, resize } = setup(900, 900);

    sizeEmbedToCover(root, iframe);
    resize();

    expect(iframe.style.width).toBe('1600px');
    expect(iframe.style.height).toBe('900px');
  });

  it('leaves sizing to CSS when container queries are supported', () => {
    vi.stubGlobal('CSS', { supports: () => true });
    const { root, iframe } = setup(1600, 600);

    sizeEmbedToCover(root, iframe);

    expect(iframe.style.width).toBe('');
  });
});
