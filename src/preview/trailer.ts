import { config } from '../config';
import { PREVIEW_SOURCE_TRAILER, SUPPORTED_TYPES } from '../constants';
import { buildApiUrl, getApiContextKey, getCurrentUserId, getGlobalApiClient } from '../core/apiClient';
import { debugLog } from '../core/logger';
import { getScopedPreviewCacheKey, missingTrailerCache, trailerInfoCache } from '../core/storage';
import { postJson, requestJson } from '../core/request';
import { extractYouTubeVideoId } from '../trailerOverlay/youtube';
import type { JellyfinItem, JellyfinMediaSource, JellyfinRemoteTrailer } from '../types/jellyfin';
import type { AspectRatio, TrailerCandidate, TrailerInfo, TrailerPreview } from '../types/preview';
import { canPlayH264 } from './mediaSupport';

const SUPPORTED_VIDEO_CONTAINERS = new Set(['mp4', 'm4v', 'webm', 'ogg', 'ogv', 'mov']);
const UNAVAILABLE_TRAILER_CACHE_WAIT_MS = 1500;
const UNAVAILABLE_TRAILER_CACHE_REFRESH_MS = 5 * 60 * 1000;
const UNAVAILABLE_TRAILER_CACHE_RETRY_MS = 30 * 1000;
const MISSING_TRAILER_CACHE_COOLDOWN_MS = 10 * 60 * 1000;
const serverUnavailableYouTubeVideoIds = new Set<string>();
const locallyUnavailableYouTubeVideoIds = new Map<string, number>();
const locallyUnavailableTrailerCandidates = new Map<string, number>();
let unavailableYouTubeVideoIdsRequest: Promise<void> | null = null;
let unavailableYouTubeVideoIdsLastAttemptAt = 0;
let unavailableYouTubeVideoIdsLastLoadedAt = 0;
let unavailableYouTubeVideoIdsGeneration = 0;

interface UnavailableTrailerListResponse {
  videoIds?: unknown;
  VideoIds?: unknown;
}

function isMissingTrailerCached(cacheKey: string): boolean {
  const cachedAt = missingTrailerCache.get(cacheKey);
  if (!cachedAt) {
    return false;
  }

  if (Date.now() - cachedAt < MISSING_TRAILER_CACHE_COOLDOWN_MS) {
    return true;
  }

  missingTrailerCache.delete(cacheKey);
  return false;
}

function loadUnavailableYouTubeVideoIds(): Promise<void> {
  if (!config.unavailableTrailerCacheEnabled) {
    serverUnavailableYouTubeVideoIds.clear();
    return Promise.resolve();
  }

  if (unavailableYouTubeVideoIdsRequest) {
    return waitForUnavailableTrailerCache(unavailableYouTubeVideoIdsRequest);
  }

  const now = Date.now();
  if (
    unavailableYouTubeVideoIdsLastLoadedAt &&
    now - unavailableYouTubeVideoIdsLastLoadedAt < UNAVAILABLE_TRAILER_CACHE_REFRESH_MS
  ) {
    return Promise.resolve();
  }

  if (
    unavailableYouTubeVideoIdsLastAttemptAt &&
    now - unavailableYouTubeVideoIdsLastAttemptAt < UNAVAILABLE_TRAILER_CACHE_RETRY_MS
  ) {
    return Promise.resolve();
  }

  unavailableYouTubeVideoIdsLastAttemptAt = now;
  const generation = unavailableYouTubeVideoIdsGeneration;
  const loadRequest = requestJson<UnavailableTrailerListResponse>('media-preview/unavailable-trailers')
    .then((response) => {
      const videoIds = response?.videoIds ?? response?.VideoIds;
      if (!Array.isArray(videoIds)) {
        throw new Error('The persistent unavailable trailer cache response is invalid.');
      }

      if (generation !== unavailableYouTubeVideoIdsGeneration) {
        return;
      }

      serverUnavailableYouTubeVideoIds.clear();
      videoIds.forEach((videoId) => {
        if (typeof videoId === 'string') {
          serverUnavailableYouTubeVideoIds.add(videoId);
        }
      });
      unavailableYouTubeVideoIdsLastLoadedAt = Date.now();
    })
    .catch((error) => {
      if (generation === unavailableYouTubeVideoIdsGeneration) {
        debugLog('Failed to load the persistent unavailable trailer cache.', error);
      }
    })
    .finally(() => {
      if (unavailableYouTubeVideoIdsRequest === loadRequest) {
        unavailableYouTubeVideoIdsRequest = null;
      }
    });

  unavailableYouTubeVideoIdsRequest = loadRequest;
  return waitForUnavailableTrailerCache(loadRequest);
}

function waitForUnavailableTrailerCache(request: Promise<void>): Promise<void> {
  return Promise.race([
    request,
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, UNAVAILABLE_TRAILER_CACHE_WAIT_MS);
    })
  ]);
}

function getUnavailableTrailerLifetimeMs(): number {
  return Math.max(1, Number(config.unavailableTrailerRetryDays) || 30) * 24 * 60 * 60 * 1000;
}

function isYouTubeTrailerUnavailable(videoId: string): boolean {
  const localExpiration = locallyUnavailableYouTubeVideoIds.get(videoId);
  if (localExpiration !== undefined) {
    if (localExpiration > Date.now()) {
      return true;
    }

    locallyUnavailableYouTubeVideoIds.delete(videoId);
  }

  return serverUnavailableYouTubeVideoIds.has(videoId);
}

export function clearUnavailableTrailerCacheState(): void {
  unavailableYouTubeVideoIdsGeneration += 1;
  unavailableYouTubeVideoIdsRequest = null;
  unavailableYouTubeVideoIdsLastAttemptAt = 0;
  unavailableYouTubeVideoIdsLastLoadedAt = 0;
  serverUnavailableYouTubeVideoIds.clear();
  locallyUnavailableYouTubeVideoIds.clear();
  locallyUnavailableTrailerCandidates.clear();
}

function getTrailerCandidateKey(itemId: string, candidate: TrailerCandidate): string {
  return `${itemId}|${candidate.provider}|${candidate.youtubeId || candidate.src || candidate.embedUrl || candidate.title}`;
}

export function markVideoTrailerUnavailable(itemId: string, candidate: TrailerCandidate): void {
  locallyUnavailableTrailerCandidates.set(getTrailerCandidateKey(itemId, candidate), Date.now() + 5 * 60 * 1000);
}

export function markYouTubeTrailerUnavailable(
  videoId: string | null | undefined,
  itemId: string | null | undefined,
  errorCode: number
): void {
  if (!videoId) {
    return;
  }

  const isNew = !isYouTubeTrailerUnavailable(videoId);
  locallyUnavailableYouTubeVideoIds.set(
    videoId,
    config.unavailableTrailerCacheEnabled ? Date.now() + getUnavailableTrailerLifetimeMs() : Number.POSITIVE_INFINITY
  );
  if (!isNew || !itemId || !config.unavailableTrailerCacheEnabled) {
    return;
  }

  void postJson('media-preview/unavailable-trailers/report', {
    itemId,
    videoId,
    errorCode
  }).catch((error) => {
    debugLog('Failed to persist an unavailable YouTube trailer.', { itemId, videoId, errorCode }, error);
  });
}

export function extractItemList(payload: unknown): JellyfinItem[] {
  if (Array.isArray(payload)) {
    return payload as JellyfinItem[];
  }

  if (
    payload &&
    typeof payload === 'object' &&
    'Items' in payload &&
    Array.isArray((payload as { Items?: unknown[] }).Items)
  ) {
    return (payload as { Items: JellyfinItem[] }).Items;
  }

  return [];
}

export function getMediaSourceContainer(mediaSource: JellyfinMediaSource | null | undefined): string | null {
  if (!mediaSource?.Container) {
    return null;
  }

  return String(mediaSource.Container).split(',')[0].trim().toLowerCase() || null;
}

export function isSupportedVideoContainer(container: string | null | undefined): boolean {
  return SUPPORTED_VIDEO_CONTAINERS.has(container || '');
}

async function loadLocalTrailerCandidates(itemId: string, localTrailerCount: number): Promise<TrailerCandidate[]> {
  if (localTrailerCount <= 0) {
    return [];
  }

  try {
    const payload = await requestJson<unknown>(`Items/${encodeURIComponent(itemId)}/LocalTrailers`);
    return extractItemList(payload).map(normalizeLocalTrailerCandidate).filter(Boolean) as TrailerCandidate[];
  } catch (error) {
    debugLog('Failed to load local trailers.', itemId, error);
    return [];
  }
}

export function getMediaSourceAspectRatio(mediaSource: JellyfinMediaSource | null | undefined): AspectRatio {
  const streams = Array.isArray(mediaSource?.MediaStreams) ? mediaSource.MediaStreams : [];
  const videoStream = streams.find((stream) => {
    return !!stream && (stream.Type === 'Video' || stream.Type === 1) && stream.Width && stream.Height;
  });

  if (videoStream?.Width && videoStream.Height) {
    return {
      width: Number(videoStream.Width),
      height: Number(videoStream.Height)
    };
  }

  return {
    width: 16,
    height: 9
  };
}

export function getTrailerPreviewPixelSize(aspectRatio: AspectRatio | null | undefined): AspectRatio {
  const width = Math.max(320, Math.min(960, config.trickplayWidth * 2));
  const safeAspectRatio = aspectRatio?.width && aspectRatio?.height ? aspectRatio : { width: 16, height: 9 };

  return {
    width,
    height: Math.max(180, Math.round((width * safeAspectRatio.height) / safeAspectRatio.width))
  };
}

export function buildLocalTrailerStreamUrl(
  itemId: string,
  mediaSource: JellyfinMediaSource | null | undefined
): string | null {
  const container = getMediaSourceContainer(mediaSource);
  if (!container || !isSupportedVideoContainer(container)) {
    return null;
  }

  return buildApiUrl(`Videos/${encodeURIComponent(itemId)}/stream.${encodeURIComponent(container)}`, {
    Static: 'true',
    mediaSourceId: mediaSource?.Id
  });
}

export function buildLocalTrailerTranscodeUrl(
  itemId: string,
  mediaSource: JellyfinMediaSource | null | undefined,
  aspectRatio: AspectRatio
): string | null {
  // The transcode is H.264 MP4, which some embedded engines cannot play at all.
  if (!canPlayH264()) {
    return null;
  }
  const previewSize = getTrailerPreviewPixelSize(aspectRatio);
  return buildApiUrl(`Videos/${encodeURIComponent(itemId)}/stream.mp4`, {
    mediaSourceId: mediaSource?.Id,
    VideoCodec: 'h264',
    AudioCodec: 'aac',
    Width: previewSize.width,
    Height: previewSize.height
  });
}

export function normalizeRemoteTrailerCandidate(
  remoteTrailer: JellyfinRemoteTrailer | null | undefined
): TrailerCandidate | null {
  if (!remoteTrailer?.Url) {
    return null;
  }

  const youtubeId = extractYouTubeVideoId(remoteTrailer.Url);
  if (youtubeId) {
    return {
      provider: 'youtube',
      kind: 'iframe',
      title: remoteTrailer.Name || 'Remote Trailer',
      youtubeId,
      aspectRatio: {
        width: 16,
        height: 9
      }
    };
  }

  try {
    const parsedUrl = new URL(remoteTrailer.Url, window.location.origin);
    const extension = parsedUrl.pathname.split('.').pop()?.toLowerCase() || '';
    if (isSupportedVideoContainer(extension)) {
      return {
        provider: 'remote-video',
        kind: 'video',
        title: remoteTrailer.Name || 'Remote Trailer',
        src: parsedUrl.toString(),
        aspectRatio: {
          width: 16,
          height: 9
        }
      };
    }
  } catch (error) {
    debugLog('Failed to parse remote trailer URL.', remoteTrailer.Url, error);
  }

  return null;
}

export function normalizeLocalTrailerCandidate(trailerItem: JellyfinItem | null | undefined): TrailerCandidate | null {
  if (!trailerItem?.Id) {
    return null;
  }

  const mediaSources = Array.isArray(trailerItem.MediaSources) ? trailerItem.MediaSources : [];
  const playableMediaSource = mediaSources.find((mediaSource) => {
    return (
      !!buildLocalTrailerStreamUrl(trailerItem.Id!, mediaSource) ||
      !!buildLocalTrailerTranscodeUrl(trailerItem.Id!, mediaSource, getMediaSourceAspectRatio(mediaSource))
    );
  });

  if (!playableMediaSource) {
    return null;
  }

  const aspectRatio = getMediaSourceAspectRatio(playableMediaSource);
  const directSrc = buildLocalTrailerStreamUrl(trailerItem.Id, playableMediaSource);
  const transcodeSrc = buildLocalTrailerTranscodeUrl(trailerItem.Id, playableMediaSource, aspectRatio);

  return {
    provider: 'local-trailer',
    kind: 'video',
    title: trailerItem.Name || 'Local Trailer',
    src: directSrc || transcodeSrc || undefined,
    fallbackSrc: directSrc && transcodeSrc && directSrc !== transcodeSrc ? transcodeSrc : null,
    aspectRatio
  };
}

export function isLocalTrailerCandidate(candidate: TrailerCandidate | null | undefined): boolean {
  return candidate?.provider === 'local-trailer';
}

export function isTrailerCandidateAllowed(candidate: TrailerCandidate | null | undefined, itemId?: string): boolean {
  if (!candidate) {
    return false;
  }

  if (isLocalTrailerCandidate(candidate)) {
    // Local files can fail transiently because of a codec or transcode error.
    // Skip a failed candidate briefly so recovery can advance to the next one.
    if (!itemId) {
      return true;
    }
  }

  if (itemId) {
    const candidateKey = getTrailerCandidateKey(itemId, candidate);
    const retryAt = locallyUnavailableTrailerCandidates.get(candidateKey);
    if (retryAt && retryAt > Date.now()) {
      return false;
    }
    if (retryAt) {
      locallyUnavailableTrailerCandidates.delete(candidateKey);
    }
  }

  if (candidate.provider === 'youtube' && candidate.youtubeId) {
    return !isYouTubeTrailerUnavailable(candidate.youtubeId);
  }

  return true;
}

export function getTrailerInfo(itemId: string | null | undefined): Promise<TrailerInfo | null> {
  if (!itemId) {
    return Promise.resolve(null);
  }

  const apiClient = getGlobalApiClient();
  const userId = getCurrentUserId(apiClient);
  const contextKey = getApiContextKey(apiClient, userId);
  if (!apiClient || !userId || !contextKey) {
    debugLog('Skipping trailer fetch because ApiClient or user id is missing.', itemId);
    return Promise.resolve(null);
  }
  const cacheKey = getScopedPreviewCacheKey(contextKey, itemId);

  if (isMissingTrailerCached(cacheKey)) {
    debugLog('Skipping trailer fetch because a recent lookup found no usable candidates.', itemId);
    return Promise.resolve(null);
  }

  if (trailerInfoCache.has(cacheKey)) {
    return trailerInfoCache.get(cacheKey)!;
  }

  const request = requestJson<JellyfinItem>(`Users/${encodeURIComponent(userId)}/Items/${encodeURIComponent(itemId)}`, {
    Fields: 'LocalTrailerCount,RemoteTrailers'
  })
    .then(async (item) => {
      if (!item || !SUPPORTED_TYPES.has(item.Type || '')) {
        return null;
      }

      const localCandidates = await loadLocalTrailerCandidates(itemId, Number(item.LocalTrailerCount) || 0);
      const remoteCandidates = Array.isArray(item.RemoteTrailers)
        ? (item.RemoteTrailers.map(normalizeRemoteTrailerCandidate).filter(Boolean) as TrailerCandidate[])
        : [];

      const candidates = localCandidates.concat(remoteCandidates);
      if (!candidates.length) {
        debugLog('No usable trailer candidates found.', {
          itemId,
          localTrailerCount: item.LocalTrailerCount || 0,
          remoteTrailerCount: Array.isArray(item.RemoteTrailers) ? item.RemoteTrailers.length : 0
        });
        return null;
      }

      const trailerInfo: TrailerInfo = {
        itemId,
        candidates
      };
      missingTrailerCache.delete(cacheKey);
      debugLog('Resolved trailer candidates.', trailerInfo);
      return trailerInfo;
    })
    .catch((error) => {
      debugLog('Failed to resolve trailer info for item.', itemId, error);
      trailerInfoCache.delete(cacheKey);
      return null;
    });

  trailerInfoCache.set(cacheKey, request);
  return request.then((result) => {
    if (!result) {
      trailerInfoCache.delete(cacheKey);
      missingTrailerCache.set(cacheKey, Date.now());
    }

    return result;
  });
}

export function getTrailerPreview(
  itemId: string,
  source: 'any' | 'local' | 'remote' = 'any'
): Promise<TrailerPreview | null> {
  return Promise.all([getTrailerInfo(itemId), loadUnavailableYouTubeVideoIds()]).then(([info]) => {
    if (!info?.candidates?.length) {
      return null;
    }

    const candidate = info.candidates.find((entry) => {
      const matchesSource =
        source === 'any' ||
        (source === 'local' && entry.provider === 'local-trailer') ||
        (source === 'remote' && entry.provider !== 'local-trailer');
      return matchesSource && isTrailerCandidateAllowed(entry, itemId);
    });
    if (!candidate) {
      return null;
    }

    return {
      source: PREVIEW_SOURCE_TRAILER,
      itemId,
      trailer: candidate,
      info: {
        frameWidth: candidate.aspectRatio.width,
        frameHeight: candidate.aspectRatio.height
      }
    };
  });
}
