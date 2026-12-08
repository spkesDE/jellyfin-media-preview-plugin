/**
 * What this browser's own media stack can decode. Some embedded engines (QtWebEngine builds
 * without proprietary codecs, as in older Jellyfin Media Player versions) cannot play H.264
 * at all, so every server transcode or remux to H.264 MP4 fails there after the server has
 * already started ffmpeg.
 */
const H264_MP4_TYPE = 'video/mp4; codecs="avc1.42E01E"';

let probe: HTMLVideoElement | null = null;

export function canPlayMediaType(type: string): boolean {
  try {
    if (!probe) {
      probe = document.createElement('video');
    }
    return probe.canPlayType(type) !== '';
  } catch {
    return false;
  }
}

/** True when the browser can play H.264 in MP4, the format of every preview transcode. */
export function canPlayH264(): boolean {
  return canPlayMediaType(H264_MP4_TYPE);
}
