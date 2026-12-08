import { afterEach } from 'vitest';
import { clearPreviewCaches } from '../../src/core/storage';

// happy-dom cannot play anything and answers '' for every type. Report the H.264/AAC support
// every desktop browser has, so the tests exercise the normal path; tests for engines without
// H.264 override this with vi.spyOn.
HTMLMediaElement.prototype.canPlayType = function canPlayType(type: string): CanPlayTypeResult {
  return /avc1|mp4a/.test(type) ? 'probably' : '';
};

afterEach(() => {
  clearPreviewCaches();
  document.body.replaceChildren();
});
