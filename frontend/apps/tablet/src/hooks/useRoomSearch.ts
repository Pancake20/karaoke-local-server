import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, DEFAULT_RETRY_AFTER_SECONDS, errorMessage } from '@karaoke/api-client';
import { validateYouTubeQuery } from '@karaoke/shared';
import type {
  RoomCatalogItem,
  RoomCatalogMeta,
  RoomCatalogSort,
  YouTubeSearchResult,
} from '@karaoke/shared';
import { api } from '../api';
import { isAbortError } from '../errors';

const PER_PAGE = 24;
const SEARCH_DEBOUNCE_MS = 300;
const YOUTUBE_AUTO_SEARCH_IDLE_MS = 1000;
const YOUTUBE_AUTO_MIN_LENGTH = 3;
const YOUTUBE_RESULT_LIMIT = 8;

function normalizeQueryKey(query: string): string {
  return query.trim().toLowerCase();
}

function isRateLimitError(error: unknown): boolean {
  return (
    error instanceof ApiError && (error.status === 429 || error.code === 'too_many_requests')
  );
}

function retryAfterSecondsFor(error: unknown): number {
  if (
    error instanceof ApiError &&
    typeof error.retryAfter === 'number' &&
    Number.isFinite(error.retryAfter)
  ) {
    return Math.max(1, Math.ceil(error.retryAfter));
  }
  return DEFAULT_RETRY_AFTER_SECONDS;
}

export interface UseRoomSearchOptions {
  ready: boolean;
  canControl: boolean;
  hasActiveSession: boolean;
  onAuthFailure: (caught: unknown) => boolean;
}

export function useRoomSearch({
  ready,
  canControl,
  hasActiveSession,
  onAuthFailure,
}: UseRoomSearchOptions) {
  const [input, setInputState] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [idleQuery, setIdleQuery] = useState('');
  const [queryError, setQueryError] = useState<string | undefined>(undefined);
  const [sort, setSort] = useState<RoomCatalogSort>('recent');

  const [catalogItems, setCatalogItems] = useState<RoomCatalogItem[]>([]);
  const [catalogMeta, setCatalogMeta] = useState<RoomCatalogMeta | null>(null);
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogLoadingMore, setCatalogLoadingMore] = useState(false);
  const [catalogError, setCatalogError] = useState<unknown>(null);
  const [catalogResultQuery, setCatalogResultQuery] = useState<string | null>(null);
  const catalogAbortRef = useRef<AbortController | null>(null);
  const catalogSeqRef = useRef(0);

  const [youtubeResults, setYoutubeResults] = useState<YouTubeSearchResult[] | null>(null);
  const [youtubeSearching, setYoutubeSearching] = useState(false);
  const [youtubeError, setYoutubeError] = useState<string | null>(null);
  const [youtubeForQuery, setYoutubeForQuery] = useState<string | null>(null);
  const [youtubeCooldownUntil, setYoutubeCooldownUntil] = useState<number | null>(null);
  const [youtubeCooldownSeconds, setYoutubeCooldownSeconds] = useState(0);
  const youtubeAbortRef = useRef<AbortController | null>(null);
  const youtubeInFlightRef = useRef<string | null>(null);
  const youtubeResultsQueryRef = useRef<string | null>(null);
  const youtubeAutoAttemptedRef = useRef<Set<string>>(new Set());
  const youtubeCooldownUntilRef = useRef<number | null>(null);
  const inputTrimmedRef = useRef('');

  const authRef = useRef(onAuthFailure);
  useEffect(() => {
    authRef.current = onAuthFailure;
  }, [onAuthFailure]);

  const resetYouTube = useCallback(() => {
    youtubeAbortRef.current?.abort();
    youtubeAbortRef.current = null;
    youtubeInFlightRef.current = null;
    youtubeResultsQueryRef.current = null;
    setYoutubeSearching(false);
    setYoutubeResults(null);
    setYoutubeError(null);
    setYoutubeForQuery(null);
  }, []);

  const setInput = useCallback(
    (value: string) => {
      setInputState(value);
      setQueryError(undefined);
      const trimmed = value.trim();
      const previousTrimmed = inputTrimmedRef.current;
      inputTrimmedRef.current = trimmed;

      if (trimmed === '') {
        resetYouTube();
        setDebouncedQuery('');
        setIdleQuery('');
        return;
      }

      if (previousTrimmed === trimmed) return;

      // Supersede any in-flight YouTube request for the previous query while
      // keeping previously loaded results visible until the new query resolves.
      if (youtubeInFlightRef.current !== null) {
        const controller = youtubeAbortRef.current;
        youtubeAbortRef.current = null;
        youtubeInFlightRef.current = null;
        controller?.abort();
        setYoutubeSearching(false);
      }
      setYoutubeError(null);
      setYoutubeForQuery(null);
    },
    [resetYouTube],
  );

  useEffect(() => {
    if (input.trim() === '') return;
    const timer = setTimeout(() => setDebouncedQuery(input.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input]);

  useEffect(() => {
    const trimmed = input.trim();
    if (trimmed === '') {
      setIdleQuery('');
      return;
    }
    const timer = setTimeout(() => setIdleQuery(trimmed), YOUTUBE_AUTO_SEARCH_IDLE_MS);
    return () => clearTimeout(timer);
  }, [input]);

  useEffect(() => {
    if (youtubeCooldownUntil === null) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((youtubeCooldownUntil - Date.now()) / 1000));
      setYoutubeCooldownSeconds(remaining);
      if (remaining <= 0) {
        youtubeCooldownUntilRef.current = null;
        setYoutubeCooldownUntil(null);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [youtubeCooldownUntil]);

  const loadCatalog = useCallback(
    async (
      pageNumber: number,
      query: string,
      sortValue: RoomCatalogSort,
      append: boolean,
    ) => {
      catalogAbortRef.current?.abort();
      const controller = new AbortController();
      catalogAbortRef.current = controller;
      const seq = catalogSeqRef.current + 1;
      catalogSeqRef.current = seq;

      if (append) {
        setCatalogLoadingMore(true);
      } else {
        setCatalogLoading(true);
      }
      setCatalogError(null);

      try {
        const response = await api.getRoomCatalog(
          {
            page: pageNumber,
            per_page: PER_PAGE,
            sort: sortValue,
            ...(query ? { q: query } : {}),
          },
          { signal: controller.signal },
        );
        if (seq !== catalogSeqRef.current || controller.signal.aborted) return;
        setCatalogItems((previous) => (append ? [...previous, ...response.items] : response.items));
        setCatalogMeta(response.meta);
        setCatalogPage(response.meta?.page ?? pageNumber);
        setCatalogResultQuery(query);
      } catch (caught) {
        if (seq !== catalogSeqRef.current || controller.signal.aborted || isAbortError(caught)) {
          return;
        }
        if (authRef.current(caught)) return;
        setCatalogError(caught);
        setCatalogResultQuery(null);
        if (!append) {
          setCatalogItems([]);
          setCatalogMeta(null);
        }
      } finally {
        if (seq === catalogSeqRef.current) {
          setCatalogLoading(false);
          setCatalogLoadingMore(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!ready) return;
    void loadCatalog(1, debouncedQuery, sort, false);
  }, [ready, debouncedQuery, sort, loadCatalog]);

  const runYouTubeSearch = useCallback(
    async (rawQuery: string) => {
      const query = rawQuery.trim();
      if (!ready || !canControl || !hasActiveSession) return;
      if (Object.keys(validateYouTubeQuery(query)).length > 0) return;

      const key = normalizeQueryKey(query);
      youtubeAutoAttemptedRef.current.add(key);

      const cooldownUntil = youtubeCooldownUntilRef.current;
      if (cooldownUntil !== null && Date.now() < cooldownUntil) return;
      if (youtubeInFlightRef.current === key) return;
      if (youtubeResultsQueryRef.current === key) return;

      youtubeAbortRef.current?.abort();
      const controller = new AbortController();
      youtubeAbortRef.current = controller;
      youtubeInFlightRef.current = key;
      setYoutubeForQuery(query);
      setYoutubeSearching(true);
      setYoutubeError(null);

      try {
        const found = await api.searchYouTube(query, YOUTUBE_RESULT_LIMIT, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        youtubeResultsQueryRef.current = key;
        setYoutubeResults(found);
      } catch (caught) {
        if (controller.signal.aborted || isAbortError(caught)) return;
        youtubeResultsQueryRef.current = null;
        setYoutubeResults(null);
        if (authRef.current(caught)) return;
        if (isRateLimitError(caught)) {
          const seconds = retryAfterSecondsFor(caught);
          const until = Date.now() + seconds * 1000;
          youtubeCooldownUntilRef.current = until;
          setYoutubeCooldownUntil(until);
          setYoutubeCooldownSeconds(seconds);
        }
        setYoutubeError(errorMessage(caught));
      } finally {
        if (youtubeAbortRef.current === controller) {
          youtubeInFlightRef.current = null;
          setYoutubeSearching(false);
        }
      }
    },
    [ready, canControl, hasActiveSession],
  );

  const submit = useCallback(() => {
    const validation = validateYouTubeQuery(input);
    setQueryError(validation.query);
    if (validation.query) return;

    const query = input.trim();
    setDebouncedQuery(query);
    void runYouTubeSearch(query);
  }, [input, runYouTubeSearch]);

  useEffect(() => {
    if (!ready || !canControl || !hasActiveSession) return;
    const query = idleQuery.trim();
    if (query.length < YOUTUBE_AUTO_MIN_LENGTH) return;
    if (Object.keys(validateYouTubeQuery(query)).length > 0) return;
    if (debouncedQuery.trim() !== query) return;
    if (catalogLoading || catalogError) return;
    if (catalogResultQuery !== query) return;
    if (catalogItems.length > 0) return;

    const key = normalizeQueryKey(query);
    if (youtubeAutoAttemptedRef.current.has(key)) return;
    if (youtubeInFlightRef.current === key) return;
    if (youtubeResultsQueryRef.current === key) return;

    const cooldownUntil = youtubeCooldownUntilRef.current;
    if (cooldownUntil !== null && Date.now() < cooldownUntil) {
      // Do not auto-retry once the cooldown expires.
      youtubeAutoAttemptedRef.current.add(key);
      return;
    }

    void runYouTubeSearch(query);
  }, [
    ready,
    canControl,
    hasActiveSession,
    idleQuery,
    debouncedQuery,
    catalogLoading,
    catalogError,
    catalogResultQuery,
    catalogItems.length,
    runYouTubeSearch,
  ]);

  useEffect(
    () => () => {
      catalogAbortRef.current?.abort();
      youtubeAbortRef.current?.abort();
    },
    [],
  );

  const loadMore = useCallback(() => {
    if (catalogLoading || catalogLoadingMore || !catalogMeta?.has_more) return;
    void loadCatalog(catalogPage + 1, debouncedQuery, sort, true);
  }, [catalogLoading, catalogLoadingMore, catalogMeta, catalogPage, debouncedQuery, sort, loadCatalog]);

  const retryCatalog = useCallback(() => {
    void loadCatalog(1, debouncedQuery, sort, false);
  }, [loadCatalog, debouncedQuery, sort]);

  const retryYouTube = useCallback(() => {
    void runYouTubeSearch(youtubeForQuery ?? debouncedQuery);
  }, [runYouTubeSearch, youtubeForQuery, debouncedQuery]);

  const catalogVideoIds = useMemo(
    () => new Set(catalogItems.map((item) => item.video_id)),
    [catalogItems],
  );

  return {
    input,
    debouncedQuery,
    queryError,
    sort,
    setInput,
    setSort,
    submit,
    catalog: {
      items: catalogItems,
      meta: catalogMeta,
      loading: catalogLoading,
      loadingMore: catalogLoadingMore,
      error: catalogError,
    },
    loadMore,
    retryCatalog,
    youtube: {
      results: youtubeResults,
      searching: youtubeSearching,
      error: youtubeError,
      cooldownSeconds: youtubeCooldownSeconds,
      visible:
        youtubeForQuery !== null ||
        youtubeSearching ||
        youtubeError !== null ||
        youtubeResults !== null,
    },
    retryYouTube,
    catalogVideoIds,
  };
}
