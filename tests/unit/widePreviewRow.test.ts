import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../src/config';
import { getOrCreateCardState } from '../../src/cards/state';
import { expandPortraitCardForPreview } from '../../src/cards/widePreview';

// Geometry measured in a Jellyfin home video folder where the last card wrapped:
// five portrait cards of 147.22 px with a 14.88 px gap in a container whose clientWidth
// reports 808 px while it is 807.9375 px wide.
const CARD_WIDTH = 147.22;
const GAP = 14.88;
const CONTAINER_WIDTH = 807.9375;
const CONTAINER_CLIENT_WIDTH = 808;
const HOST_WIDTH = 134;
const SCALABLE_HEIGHT = 203;

const originalLayout = {
  portraitCardExpansionMode: config.portraitCardExpansionMode,
  portraitCardExpansionLayoutMode: config.portraitCardExpansionLayoutMode,
  portraitCardCompressionMode: config.portraitCardCompressionMode,
  portraitCardRowLockEnabled: config.portraitCardRowLockEnabled
};

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top } as DOMRect;
}

const ROW_HEIGHT = 284;
const CARDS_PER_ROW = 5;
// Width of a full row before any preview widens: Jellyfin leaves the rest of the container empty.
const FULL_ROW_WIDTH = CARDS_PER_ROW * CARD_WIDTH + (CARDS_PER_ROW - 1) * GAP;

function createRow(count: number) {
  const container = document.createElement('div');
  container.className = 'vertical-wrap itemsContainer';
  container.style.display = 'flex';
  container.style.flexDirection = 'row';
  container.style.flexWrap = 'wrap';
  container.style.columnGap = `${GAP}px`;
  Object.defineProperty(container, 'clientWidth', { value: CONTAINER_CLIENT_WIDTH });
  container.getBoundingClientRect = () => rect(28.5, 143.77, CONTAINER_WIDTH, 269);

  const cards = Array.from({ length: count }, (_, index) => {
    const card = document.createElement('div');
    card.className = 'card portraitCard';
    card.dataset.id = `${index}`.padStart(32, '0');
    card.innerHTML = `
      <div class="cardBox">
        <div class="cardScalable">
          <div class="cardPadder cardPadder-portrait"></div>
          <div class="cardContent"><div class="cardImageContainer coveredImage"></div></div>
        </div>
      </div>`;
    const column = index % CARDS_PER_ROW;
    const row = Math.floor(index / CARDS_PER_ROW);
    card.getBoundingClientRect = () =>
      rect(28.5 + column * (CARD_WIDTH + GAP), 143.77 + row * ROW_HEIGHT, CARD_WIDTH, 269);
    Object.defineProperty(card.querySelector('.cardScalable'), 'offsetHeight', { value: SCALABLE_HEIGHT });
    Object.defineProperty(card.querySelector('.cardImageContainer'), 'offsetWidth', { value: HOST_WIDTH });
    container.appendChild(card);
    return card;
  });

  document.body.appendChild(container);
  return { container, cards };
}

function expand(card: HTMLElement) {
  const state = getOrCreateCardState(card);
  state.rootHost = card.querySelector<HTMLElement>('.cardImageContainer');
  return expandPortraitCardForPreview(card, state);
}

function rowWidth(cards: HTMLElement[]): number {
  const widths = cards.map((card) => {
    const own =
      card.style.getPropertyValue('--jmp-wide-preview-card-width') ||
      card.style.getPropertyValue('--jmp-wide-preview-row-card-width');
    return own ? Number.parseFloat(own) : CARD_WIDTH;
  });
  return widths.reduce((sum, width) => sum + width, 0) + GAP * (cards.length - 1);
}

describe('wide preview row compression', () => {
  beforeEach(() => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(875);
    config.portraitCardExpansionMode = '16:9';
    config.portraitCardExpansionLayoutMode = 'compress';
    config.portraitCardCompressionMode = 'distance';
    config.portraitCardRowLockEnabled = true;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.assign(config, originalLayout);
  });

  it('keeps a fully compressed row inside the real container width', () => {
    const { cards } = createRow(5);

    expect(expand(cards[2])).not.toBeNull();

    expect(rowWidth(cards)).toBeLessThanOrEqual(CONTAINER_WIDTH);
  });

  it('keeps a widened full row aligned with the other rows', () => {
    const { cards } = createRow(10);

    expand(cards[7]);

    expect(rowWidth(cards.slice(5, 10))).toBeLessThanOrEqual(FULL_ROW_WIDTH + 0.01);
  });

  it('lets a shorter last row grow into free space up to the full row edge', () => {
    const { cards } = createRow(7);

    expand(cards[5]);

    const lastRow = cards.slice(5, 7);
    expect(rowWidth(lastRow)).toBeLessThanOrEqual(FULL_ROW_WIDTH + 0.01);
    expect(Number.parseFloat(cards[6].style.getPropertyValue('--jmp-wide-preview-row-card-width'))).toBeCloseTo(
      CARD_WIDTH
    );
  });

  it('still widens the hovered card', () => {
    const { cards } = createRow(5);

    expand(cards[2]);

    expect(Number.parseFloat(cards[2].style.getPropertyValue('--jmp-wide-preview-card-width'))).toBeGreaterThan(
      CARD_WIDTH + 150
    );
  });
});
