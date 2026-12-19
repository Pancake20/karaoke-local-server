import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage } from '@karaoke/api-client';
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
const YOUTUBE_RESULT_LIMIT = 8;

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
  const youtubeAbortRef = useRef<AbortController | null>(null);

  const authRef = useRef(onAuthFailure);
  useEffect(() => {
    authRef.current = onAuthFailure;
  }, [onAuthFailure]);

  const resetYouTube = useCallback(() => {
    youtubeAbortRef.current?.abort();
    youtubeAbortRef.current = null;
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
      if (trimmed === '') {
        resetYouTube();
        setDebouncedQuery('');
        return;
      }
      if (youtubeForQuery !== null && youtubeForQuery !== trimmed) resetYouTube();
    },
    [resetYouTube, youtubeForQuery],
  );

  useEffect(() => {
    if (input.trim() === '') return;
    const timer = setTimeout(() => setDebouncedQuery(input.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input]);

  useEffect(() => {
    if (youtubeForQuery !== null && youtubeForQuery !== debouncedQuery) resetYouTube();
  }, [debouncedQuery, youtubeForQuery, resetYouTube]);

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
      if (!canControl || !hasActiveSession) return;
      if (Object.keys(validateYouTubeQuery(query)).length > 0) return;

      youtubeAbortRef.current?.abort();
      const controller = new AbortController();
      youtubeAbortRef.current = controller;
      setYoutubeForQuery(query);
      setYoutubeSearching(true);
      setYoutubeError(null);
      setYoutubeResults(null);

      try {
        const found = await api.searchYouTube(query, YOUTUBE_RESULT_LIMIT, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setYoutubeResults(found);
      } catch (caught) {
        if (controller.signal.aborted || isAbortError(caught)) return;
        if (!authRef.current(caught)) setYoutubeError(errorMessage(caught));
      } finally {
        if (youtubeAbortRef.current === controller) setYoutubeSearching(false);
      }
    },
    [canControl, hasActiveSession],
  );

  const submit = useCallback(() => {
    const validation = validateYouTubeQuery(input);
    setQueryError(validation.query);
    if (validation.query) return;

    const query = input.trim();
    setDebouncedQuery(query);
    if (!canControl || !hasActiveSession) return;
    void runYouTubeSearch(query);
  }, [input, canControl, hasActiveSession, runYouTubeSearch]);

  const debouncedQueryValid = useMemo(
    () =>
      debouncedQuery !== '' && Object.keys(validateYouTubeQuery(debouncedQuery)).length === 0,
    [debouncedQuery],
  );

  useEffect(() => {
    if (!ready || !canControl || !hasActiveSession) return;
    if (!debouncedQueryValid) return;
    if (catalogLoading || catalogError) return;
    if (catalogResultQuery !== debouncedQuery) return;
    if (catalogItems.length > 0) return;
    if (youtubeSearching || youtubeForQuery !== null) return;
    void runYouTubeSearch(debouncedQuery);
  }, [
    ready,
    canControl,
    hasActiveSession,
    debouncedQuery,
    debouncedQueryValid,
    catalogLoading,
    catalogError,
    catalogResultQuery,
    catalogItems.length,
    youtubeSearching,
    youtubeForQuery,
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
  }, [
    catalogLoading,
    catalogLoadingMore,
    catalogMeta,
    catalogPage,
    debouncedQuery,
    sort,
    loadCatalog,
  ]);

  const retryCatalog = useCallback(() => {
    void loadCatalog(1, debouncedQuery, sort, false);
  }, [loadCatalog, debouncedQuery, sort]);

  const retryYouTube = useCallback(() => {
    void runYouTubeSearch(debouncedQuery);
  }, [runYouTubeSearch, debouncedQuery]);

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
