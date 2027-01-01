import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { APPEARANCE_CACHE_KEY, DENSITY_ROW_HEIGHT } from '@shared/appearance'
import { DEFAULT_AUDIO_SETTINGS } from '@shared/audio'
import type {
  AppPaths,
  AppSettings,
  CrashReportsStatus,
  DeepPartial,
  EngineStatus,
  OnlinePlaylist,
  PoTokenStatus,
  ReplayGainStatus,
  RepeatMode,
  RuntimeInfo,
  SidecarProgress,
  Track,
  UpdateStatus,
  YouTubeSearchResult
} from '@shared/types'
import { onlineEntryToTrack, type PlayingList } from '@shared/online'
import {
  LIBRARY_QUEUE_SOURCE,
  YOUTUBE_QUEUE_SOURCE,
  tagQueueTracks,
  type QueueTrack
} from '@shared/queue'
import { youtubeWatchUrl } from '@shared/youtube'
import { api, messageOf } from './api'
import { FolderIcon } from './components/Icons'
import { HomeView } from './components/HomeView'
import { LibraryView } from './components/LibraryView'
import { MiniPlayer } from './components/MiniPlayer'
import { NowPlayingView } from './components/NowPlayingView'
import { OnlineView, type OnlineTab } from './components/OnlineView'
import { PlayerBar } from './components/PlayerBar'
import { PlaylistsView } from './components/PlaylistsView'
import { QueueView } from './components/QueueView'
import { SavesPanel } from './components/SavesPanel'
import { SearchView, type SearchSelectionItem } from './components/SearchView'
import { SettingsView, type SettingsTabId } from './components/SettingsView'
import { Sidebar, type ViewName } from './components/Sidebar'
import { TextFieldMenuHost } from './components/TextFieldMenu'
import { useDownloads } from './hooks/useDownloads'
import { useFileDrop } from './hooks/useFileDrop'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { useLibrary } from './hooks/useLibrary'
import { useMediaSession } from './hooks/useMediaSession'
import { useOnline } from './hooks/useOnline'
import { usePlaybackPersistence } from './hooks/usePlaybackPersistence'
import { usePlayer } from './hooks/usePlayer'
import { usePlaylists } from './hooks/usePlaylists'
import { useSettings } from './hooks/useSettings'

/** Volume is written on this trailing edge so dragging the slider is not 60 writes. */
const VOLUME_PERSIST_DELAY_MS = 400

/** Long enough for the player window's exit animation to be seen. */
const NOW_PLAYING_EXIT_MS = 180

/** Settings is deliberately not a restorable "last view". */
const LAST_VIEW_KEY = 'player:last-view'
/** YouTube remembers which of Links, Saved and Cache was open. */
const LAST_ONLINE_TAB_KEY = 'player:last-online-tab'
const SAVED_VIEWS: ViewName[] = ['home', 'library', 'search', 'online', 'playlists', 'queue']

function savedView(value: string | null): ViewName | null {
  return value !== null && SAVED_VIEWS.includes(value as ViewName) ? (value as ViewName) : null
}

/**
 * The short, support-friendly half of the diagnostics bundle. Cookies, history,
 * account details and library file paths are deliberately absent; the main
 * process adds the platform information and the recent log.
 */
function diagnosticsSummary(
  runtimeInfo: RuntimeInfo | null,
  engineStatus: EngineStatus | null,
  paths: AppPaths | null,
  settings: AppSettings | null
): string {
  return [
    `Suura ${runtimeInfo?.appVersion ?? 'unknown'}`,
    `Electron ${runtimeInfo?.electron ?? 'unknown'}`,
    `Chromium ${runtimeInfo?.chromium ?? 'unknown'}`,
    `Node ${runtimeInfo?.node ?? 'unknown'}`,
    `yt-dlp ${engineStatus?.ytDlp.version ?? 'not checked'}`,
    `ffmpeg ${engineStatus?.ffmpeg.version ?? 'not checked'}`,
    `Database ${paths?.database ?? 'unknown'}`,
    `Config ${paths?.config ?? 'unknown'}`,
    `Logs ${paths?.logs ?? 'unknown'}`,
    `Library folders ${settings?.libraryFolders.length ?? 0}`,
    `User agent ${navigator.userAgent}`
  ].join('\n')
}

export function App() {
  const [view, setView] = useState<ViewName>('home')
  /**
   * The tab Settings should open on, set by another view that sends the user
   * there for one control. Cleared as soon as Settings has mounted, so the
   * sidebar still opens General.
   */
  const [settingsTab, setSettingsTab] = useState<SettingsTabId | null>(null)
  /** Which YouTube surface is showing: link history, saved files or cache. */
  const [onlineTab, setOnlineTab] = useState<OnlineTab>('links')
  /** Whether the full-window player is covering the app. */
  const [nowPlaying, setNowPlaying] = useState(false)
  /** Set while the player window's exit animation plays, before it unmounts. */
  const [nowPlayingClosing, setNowPlayingClosing] = useState(false)
  /** Compact layout. The window bounds are owned by the main process. */
  const [miniPlayer, setMiniPlayer] = useState(false)
  const miniPlayerRef = useRef(false)
  /** The playback equalizer, opened from the player bar or Settings. */
  const [equalizerOpen, setEqualizerOpen] = useState(false)
  const equalizerOpenerRef = useRef<HTMLElement | null>(null)
  const [paths, setPaths] = useState<AppPaths | null>(null)
  const [runtimeInfo, setRuntimeInfo] = useState<RuntimeInfo | null>(null)
  const [crashReports, setCrashReports] = useState<CrashReportsStatus | null>(null)
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null)
  const [engineLoading, setEngineLoading] = useState(false)
  const engineAttemptedRef = useRef(false)
  const [sidecarProgress, setSidecarProgress] = useState<SidecarProgress | null>(null)
  const [sidecarInstalling, setSidecarInstalling] = useState(false)
  const [sidecarNote, setSidecarNote] = useState<string | null>(null)
  const [sidecarError, setSidecarError] = useState<string | null>(null)
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null)
  const [replayGainStatus, setReplayGainStatus] = useState<ReplayGainStatus | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [dismissedSettingsError, setDismissedSettingsError] = useState<string | null>(null)
  /**
   * The imported list whose tracks are playing, if any.
   *
   * It lives here rather than in the YouTube view because that view unmounts on a
   * view switch: a strip that vanished the moment the user looked at Playlists
   * would not be an indicator of anything.
   */
  const [playingList, setPlayingList] = useState<PlayingList | null>(null)

  const { settings, error: settingsError, update, reload } = useSettings()

  // Apply the saved startup view once settings arrive. `last` reads the view
  // stored on the previous visit; Settings itself is never a startup target.
  const startupAppliedRef = useRef(false)
  useEffect(() => {
    if (startupAppliedRef.current || !settings) return
    startupAppliedRef.current = true
    if (settings.startup.view === 'last') {
      try {
        const saved = localStorage.getItem(LAST_VIEW_KEY)
        // Builds before the merge stored the now-retired Downloads screen. It
        // has no view any more, so land on the surface that replaced it.
        if (saved === 'downloads') {
          setView('online')
          setOnlineTab('saved')
        } else {
          const remembered = savedView(saved)
          if (remembered) {
            setView(remembered)
            if (remembered === 'online') {
              const rememberedTab = localStorage.getItem(LAST_ONLINE_TAB_KEY)
              if (rememberedTab === 'links' || rememberedTab === 'saved' || rememberedTab === 'cache') {
                setOnlineTab(rememberedTab)
              }
            }
          }
        }
      } catch {
        // A disabled localStorage simply means no remembered view.
      }
      return
    }
    setView(settings.startup.view)
  }, [settings])

  // Remember the view for the next launch. Until settings have arrived the
  // effect sees the pre-settings 'library' frame, not a choice the user made;
  // it must not overwrite the remembered view with that frame.
  useEffect(() => {
    if (!startupAppliedRef.current) return
    if (view === 'settings') return
    try {
      localStorage.setItem(LAST_VIEW_KEY, view)
      if (view === 'online') localStorage.setItem(LAST_ONLINE_TAB_KEY, onlineTab)
    } catch {
      // A full or disabled localStorage must not break navigation.
    }
  }, [view, onlineTab])

  // Settings opens on the tab another view asked for, then forgets the request
  // so a later visit from the sidebar starts at General. The tab is read only
  // when SettingsView mounts, so clearing it here does not move the user.
  useEffect(() => {
    if (view === 'settings' && settingsTab !== null) setSettingsTab(null)
  }, [view, settingsTab])

  // Theme is applied as data attributes on <html> rather than on `.app` so the
  // page background, native scrollbars and `color-scheme` change with it. The
  // OS query is live because "Follow Windows" has to react without a restart.
  const [systemTheme, setSystemTheme] = useState<'dark' | 'light'>(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  )
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const updateSystemTheme = (): void => setSystemTheme(query.matches ? 'dark' : 'light')
    updateSystemTheme()
    query.addEventListener('change', updateSystemTheme)
    return () => query.removeEventListener('change', updateSystemTheme)
  }, [])

  const resolvedTheme: 'dark' | 'light' = !settings
    ? 'dark'
    : settings.theme === 'system'
      ? systemTheme
      : settings.theme

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = resolvedTheme
    if (!settings) return
    root.dataset.accent = settings.visuals.accent
    root.dataset.density = settings.visuals.density
    root.dataset.surface = settings.visuals.surface
    root.dataset.motion = settings.visuals.motion
    root.dataset.textSize = settings.visuals.textSize
    root.dataset.lyricsAlign = settings.visuals.lyricsAlign
    // The settings live in the main process and arrive one IPC round-trip after
    // the first paint. Caching the resolved palette here lets main.tsx paint the
    // right background immediately next launch instead of flashing dark.
    try {
      localStorage.setItem(
        APPEARANCE_CACHE_KEY,
        JSON.stringify({
          mode: settings.theme,
          theme: resolvedTheme,
          accent: settings.visuals.accent,
          density: settings.visuals.density,
          surface: settings.visuals.surface,
          motion: settings.visuals.motion,
          textSize: settings.visuals.textSize,
          lyricsAlign: settings.visuals.lyricsAlign
        })
      )
    } catch {
      // A full or disabled localStorage is not a reason to break a settings view.
    }
  }, [
    resolvedTheme,
    settings?.visuals.accent,
    settings?.visuals.density,
    settings?.visuals.surface,
    settings?.visuals.motion,
    settings?.visuals.textSize,
    settings?.visuals.lyricsAlign
  ])

  const library = useLibrary()
  const playlists = usePlaylists()
  const online = useOnline()
  const downloads = useDownloads()
  const {
    tracks,
    total,
    stats,
    scanning,
    scan,
    refresh,
    progress,
    search,
    setSearch,
    filter: libraryFilter,
    setFilter: setLibraryFilter,
    sort,
    direction,
    toggleSort,
    selectedIds,
    select,
    selectAll,
    selectMany,
    clearSelection,
    loadMore,
    loadingMore,
    error: libraryError
  } = library

  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const showingStreams = libraryFilter === 'streams'

  /**
   * The YouTube history as library rows.
   *
   * Filtering happens here rather than in the database because the history is
   * already fully loaded (it is a few hundred links, not a music library). The
   * same search box then means the same thing on both chips: it narrows what is
   * on screen instead of switching to a different search.
   */
  const streamTracks = useMemo(() => {
    const term = search.trim().toLowerCase()
    const entries = term
      ? online.entries.filter((entry) => {
          return (
            entry.title.toLowerCase().includes(term) ||
            (entry.artist ?? '').toLowerCase().includes(term) ||
            (entry.album ?? '').toLowerCase().includes(term) ||
            entry.videoId.toLowerCase().includes(term)
          )
        })
      : online.entries
    return entries.map(onlineEntryToTrack)
  }, [online.entries, search])

  const visibleTracks = showingStreams ? streamTracks : tracks
  const visibleTotal = showingStreams ? streamTracks.length : total

  // The YouTube history is the one list that can move without this window doing
  // anything: playing a row resolves in the main process, which lifts it. So it
  // is re-read on entry as well as on the change event, otherwise the order the
  // user left behind could still be on screen when they come back.
  useEffect(() => {
    // The YouTube chip is the same history as the YouTube view, so entering it
    // re-reads the list for the same reason the view does. Without this a link
    // resolved in the main process while another view was open would be missing.
    if (view === 'online' || (view === 'library' && libraryFilter === 'streams')) {
      void online.refresh()
    }
  }, [view, libraryFilter, online.refresh])

  // Closing is a two-step state rather than a plain toggle: the element has to
  // stay mounted for the length of the exit animation or it simply vanishes.
  const nowPlayingExitTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (nowPlayingExitTimer.current) clearTimeout(nowPlayingExitTimer.current)
    },
    []
  )

  const openNowPlaying = useCallback((): void => {
    if (nowPlayingExitTimer.current) {
      clearTimeout(nowPlayingExitTimer.current)
      nowPlayingExitTimer.current = null
    }
    setNowPlayingClosing(false)
    setNowPlaying(true)
  }, [])

  const closeNowPlaying = useCallback((): void => {
    if (!nowPlaying || nowPlayingClosing) return
    setNowPlayingClosing(true)
    nowPlayingExitTimer.current = setTimeout(() => {
      nowPlayingExitTimer.current = null
      setNowPlaying(false)
      setNowPlayingClosing(false)
    }, NOW_PLAYING_EXIT_MS)
  }, [nowPlaying, nowPlayingClosing])

  /**
   * Switches between the full UI and the compact one.
   *
   * The renderer changes immediately and asks main to resize. The native path is
   * intentionally separate: the window has to get a smaller minimum size before
   * it can shrink, and only main can do that.
   */
  const setMiniMode = useCallback(
    (enabled: boolean): void => {
      if (miniPlayerRef.current === enabled) return
      miniPlayerRef.current = enabled
      setMiniPlayer(enabled)
      if (enabled) closeNowPlaying()
      void api.setMiniPlayer(enabled).catch((cause: unknown) => {
        setActionError(messageOf(cause))
        miniPlayerRef.current = !enabled
        setMiniPlayer(!enabled)
      })
    },
    [closeNowPlaying]
  )

  const toggleMini = useCallback((): void => {
    setMiniMode(!miniPlayerRef.current)
  }, [setMiniMode])

  // A renderer reload (development, or a crash recovery) starts with false, but
  // the native window may still be compact. Only a true answer is applied: a
  // false request racing a user click must not undo it.
  useEffect(() => {
    let cancelled = false
    void api
      .isMiniPlayer()
      .then((active) => {
        if (cancelled || !active || miniPlayerRef.current) return
        miniPlayerRef.current = true
        setMiniPlayer(true)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  const volumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleVolumeChange = useCallback((volume: number): void => {
    if (volumeTimerRef.current) clearTimeout(volumeTimerRef.current)
    volumeTimerRef.current = setTimeout(() => {
      void api.updateSettings({ volume }).catch(() => undefined)
    }, VOLUME_PERSIST_DELAY_MS)
  }, [])

  const handleReport = useCallback((trackId: number, playedMs: number, completed: boolean): void => {
    void api.reportPlayback(trackId, playedMs, completed).catch(() => undefined)
  }, [])

  const player = usePlayer({
    initialVolume: settings?.volume ?? 0.8,
    audioSettings: settings?.audio ?? DEFAULT_AUDIO_SETTINGS,
    repeat: settings?.repeat ?? 'off',
    shuffle: settings?.shuffle ?? false,
    prefetchNext: settings?.engine.prefetchNext ?? true,
    onVolumeChange: handleVolumeChange,
    onReport: handleReport
  })
  const { toggle, next, previous, stop } = player

  // Windows SMTC (volume flyout and media overlay) via Chromium's Media Session.
  // The separate taskbar thumbnail toolbar is rebuilt from the same two facts.
  useMediaSession({
    track: player.current,
    isPlaying: player.isPlaying,
    positionMs: player.positionMs,
    durationMs: player.durationMs,
    onPlay: toggle,
    onPause: toggle,
    onNext: next,
    onPrevious: previous,
    onSeek: player.seek,
    onStop: stop
  })

  useEffect(() => {
    void api
      .setTaskbarState({
        hasTrack: Boolean(player.current),
        isPlaying: player.isPlaying,
        trackId: player.current?.sourceKind === 'local' ? player.current.id : null
      })
      .catch(() => undefined)
  }, [player.current?.id, player.current?.sourceKind, player.isPlaying])

  // A deferred tag write finishes after the editor has closed. A success is
  // already announced by `libraryChanged`; a failure has no dialog left, so it
  // goes to the same action banner the other background errors use.
  useEffect(() => {
    const token = api.on('pendingWriteChanged', (notice) => {
      if (notice.kind === 'tags' && !notice.ok) {
        setActionError(notice.message ?? 'The tags could not be written to the file.')
      }
    })
    return () => api.off(token)
  }, [])

  // Carries the queue across restarts. Bound to the player rather than to the
  // view, so it keeps working from any screen.
  usePlaybackPersistence(player, settings?.startup.resumePlayback)

  useEffect(() => {
    void api
      .getPaths()
      .then(setPaths)
      .catch(() => undefined)
    void api
      .getRuntimeInfo()
      .then(setRuntimeInfo)
      .catch(() => undefined)
  }, [])

  // Reserved channel from M2 (media keys, tray menu). The main process now
  // registers the Windows media keys and forwards them here, so the plumbing is
  // live rather than reserved.
  useEffect(() => {
    const token = api.on('playerCommand', (command) => {
      if (command.type === 'play-pause') toggle()
      else if (command.type === 'next') next()
      else if (command.type === 'prev') previous()
      else if (command.type === 'stop') stop()
      else if (command.type === 'mini-player') toggleMini()
    })
    return () => api.off(token)
  }, [toggle, next, previous, stop, toggleMini])

  useKeyboardShortcuts({
    toggle,
    next,
    previous,
    seekBy: (deltaMs) => player.seek(player.positionMs + deltaMs),
    setVolume: player.setVolume,
    volume: () => player.volume,
    onEscape: () => {
      if (miniPlayerRef.current) {
        setMiniMode(false)
        return
      }
      closeNowPlaying()
    },
    focusSearch: () => {
      setView('library')
      // The library view has to be mounted before its input can take focus.
      window.setTimeout(() => searchInputRef.current?.focus(), 0)
    }
  })

  // Folder changes arrive on the same broadcast as track changes, so the settings
  // snapshot has to be refreshed too. Without this, a folder added through the
  // picker would update the main process while the UI still believed the library
  // was empty, and the track table would never appear.
  useEffect(() => {
    const token = api.on('libraryChanged', () => {
      void reload()
    })
    return () => api.off(token)
  }, [reload])

  const refreshEngine = useCallback(async (force = false): Promise<void> => {
    setEngineLoading(true)
    try {
      setEngineStatus(await api.getEngineStatus(force))
    } catch (cause) {
      setActionError(messageOf(cause))
    } finally {
      setEngineLoading(false)
    }
  }, [])

  /**
   * Downloads the pinned engine once, then refreshes the probe.
   *
   * The result carries a sentence per failure instead of rejecting, so a
   * blocked network leaves the reason next to the button rather than in the
   * global banner.
   */
  const installSidecars = useCallback(async (): Promise<void> => {
    setSidecarInstalling(true)
    setSidecarNote(null)
    setSidecarError(null)
    try {
      const result = await api.installSidecars()
      if (result.failed.length > 0) {
        const partial =
          result.installed.length > 0 ? `Downloaded ${result.installed.join(', ')}. ` : ''
        setSidecarError(`${partial}${result.failed.map((failure) => failure.message).join(' ')}`)
      } else if (result.cancelled) {
        setSidecarNote(
          result.installed.length > 0
            ? `Cancelled after installing ${result.installed.join(', ')}.`
            : 'Download cancelled. Nothing was installed.'
        )
      } else if (result.installed.length === 0) {
        setSidecarNote('The engine files are already current.')
      } else {
        setSidecarNote(`Downloaded ${result.installed.join(', ')}.`)
      }
      await refreshEngine(true)
    } catch (cause) {
      setSidecarError(messageOf(cause))
    } finally {
      setSidecarInstalling(false)
      setSidecarProgress(null)
    }
  }, [refreshEngine])

  const cancelSidecarInstall = useCallback(async (): Promise<void> => {
    try {
      await api.cancelSidecarInstall()
    } catch (cause) {
      setSidecarError(messageOf(cause))
    }
  }, [])

  const startPoToken = useCallback(async (): Promise<PoTokenStatus> => {
    setActionError(null)
    try {
      const status = await api.startPoTokenProvider()
      setEngineStatus((previous) => (previous ? { ...previous, poToken: status } : previous))
      return status
    } catch (cause) {
      setActionError(messageOf(cause))
      throw cause
    }
  }, [])

  const stopPoToken = useCallback(async (): Promise<PoTokenStatus> => {
    setActionError(null)
    try {
      const status = await api.stopPoTokenProvider()
      setEngineStatus((previous) => (previous ? { ...previous, poToken: status } : previous))
      return status
    } catch (cause) {
      setActionError(messageOf(cause))
      throw cause
    }
  }, [])

  const restoreYtDlp = useCallback(async (): Promise<void> => {
    setSidecarNote(null)
    setSidecarError(null)
    try {
      const status = await api.restoreYtDlp()
      setSidecarNote(
        status.version
          ? `Restored the previous yt-dlp (${status.version}).`
          : 'Restored the previous yt-dlp.'
      )
      await refreshEngine(true)
    } catch (cause) {
      setSidecarError(messageOf(cause))
    }
  }, [refreshEngine])

  const checkForUpdates = useCallback(async (): Promise<void> => {
    setActionError(null)
    try {
      setUpdateStatus(await api.checkForUpdates())
    } catch (cause) {
      setActionError(messageOf(cause))
      // Re-read so a failed check does not leave About on "checking".
      void api
        .getUpdateStatus()
        .then(setUpdateStatus)
        .catch(() => undefined)
    }
  }, [])

  const downloadUpdate = useCallback(async (): Promise<void> => {
    setActionError(null)
    try {
      setUpdateStatus(await api.downloadUpdate())
    } catch (cause) {
      setActionError(messageOf(cause))
    }
  }, [])

  const installUpdate = useCallback(async (): Promise<void> => {
    try {
      await api.installUpdate()
    } catch (cause) {
      setActionError(messageOf(cause))
    }
  }, [])

  // The first open reads the saved probe; the Refresh button is the only path
  // that insists on spawning the binaries again. YouTube and Search ask for the
  // probe too because they offer the engine download where the need appears.
  useEffect(() => {
    if (view !== 'settings' && view !== 'online' && view !== 'search') return
    if (engineStatus || engineLoading || engineAttemptedRef.current) return
    engineAttemptedRef.current = true
    void refreshEngine()
  }, [view, engineStatus, engineLoading, refreshEngine])

  // A loudness scan outlives the view that started it. Subscribing here, once,
  // means the progress bar is already current when Settings is reopened.
  useEffect(() => {
    const token = api.on('replayGainProgress', setReplayGainStatus)
    return () => api.off(token)
  }, [])

  useEffect(() => {
    const token = api.on('sidecarProgress', setSidecarProgress)
    return () => api.off(token)
  }, [])

  useEffect(() => {
    const token = api.on('updateChanged', setUpdateStatus)
    return () => api.off(token)
  }, [])

  useEffect(() => {
    if (view !== 'settings') return
    if (updateStatus) return
    void api
      .getUpdateStatus()
      .then(setUpdateStatus)
      .catch(() => undefined)
  }, [view, updateStatus])

  useEffect(() => {
    if (view !== 'settings') return
    void api
      .getReplayGainStatus()
      .then(setReplayGainStatus)
      .catch(() => undefined)
  }, [view])

  const scanReplayGain = useCallback(async (): Promise<void> => {
    setActionError(null)
    try {
      setReplayGainStatus(await api.scanReplayGain())
    } catch (cause) {
      setActionError(messageOf(cause))
      // The service broadcasts a `failed` status, but a scan can fail before its
      // first event (for example when ffmpeg is missing); re-read so the panel
      // shows the reason instead of staying on "starting".
      void api
        .getReplayGainStatus()
        .then(setReplayGainStatus)
        .catch(() => undefined)
    }
  }, [])

  const cancelReplayGain = useCallback((): void => {
    void api.cancelReplayGain().catch(() => undefined)
  }, [])

  // First run (or after a config file reset) should not require clicking Rescan.
  // Later launches follow the General preference; the scan is incremental, so
  // unchanged files are not opened again.
  const autoScanDoneRef = useRef(false)
  useEffect(() => {
    if (autoScanDoneRef.current || !settings || scanning) return
    if (settings.libraryFolders.length === 0) return
    // Wait for the stats call before calling this a first run. Settings often
    // arrive first, and treating the missing stats as "empty library" would
    // scan on every launch even when scan-on-launch is switched off.
    if (!stats) return
    const firstRun = stats.tracks === 0
    if (!firstRun && !settings.startup.scanOnLaunch) return
    autoScanDoneRef.current = true
    void scan()
  }, [settings, scanning, stats, scan])

  const addFolder = useCallback(async (): Promise<void> => {
    setActionError(null)
    try {
      const folder = await api.pickFolder()
      if (!folder) return
      await scan(folder)
    } catch (cause) {
      setActionError(messageOf(cause))
    }
  }, [scan])

  /**
   * Handles paths from an OS drop. Switching to Library first means the scan
   * progress the main process is already broadcasting has somewhere to show;
   * waiting for the full scan before changing view would leave the window
   * looking inert for as long as the import takes.
   */
  const importDroppedPaths = useCallback(
    async (paths: string[]): Promise<void> => {
      setActionError(null)
      setView('library')
      try {
        await api.addDroppedPaths(paths)
        await Promise.all([reload(), refresh()])
      } catch (cause) {
        setActionError(messageOf(cause))
      }
    },
    [reload, refresh]
  )

  const { dragging: fileDragActive } = useFileDrop(importDroppedPaths)

  const removeFolder = useCallback(
    async (folder: string): Promise<void> => {
      setActionError(null)
      try {
        await api.removeLibraryFolder(folder)
        await reload()
        await refresh()
      } catch (cause) {
        setActionError(messageOf(cause))
      }
    },
    [reload, refresh]
  )

  const pickEngineDir = useCallback(async (): Promise<void> => {
    setActionError(null)
    try {
      const folder = await api.pickFolder()
      if (!folder) return
      await update({ engine: { binDir: folder } })
      await refreshEngine()
    } catch (cause) {
      setActionError(messageOf(cause))
    }
  }, [update, refreshEngine])

  const pickDownloadFolder = useCallback(async (): Promise<void> => {
    setActionError(null)
    try {
      const folder = await api.pickFolder()
      if (!folder) return
      await update({ retention: { downloadFolder: folder } })
    } catch (cause) {
      setActionError(messageOf(cause))
    }
  }, [update])

  const pickCookiesFile = useCallback(async (): Promise<void> => {
    setActionError(null)
    try {
      const file = await api.pickCookiesFile()
      if (!file) return
      await update({ engine: { cookiesFile: file } })
    } catch (cause) {
      setActionError(messageOf(cause))
    }
  }, [update])

  const playTrack = useCallback(
    (index: number): void => {
      if (showingStreams) setPlayingList(null)
      const source = showingStreams ? YOUTUBE_QUEUE_SOURCE : LIBRARY_QUEUE_SOURCE
      player.playQueue(tagQueueTracks(visibleTracks, source), index)
    },
    [player, showingStreams, visibleTracks]
  )

  const playSelected = useCallback((): void => {
    const selected = visibleTracks.filter((track) => selectedIds.has(track.id))
    if (selected.length === 0) return
    if (showingStreams) setPlayingList(null)
    const source = showingStreams ? YOUTUBE_QUEUE_SOURCE : LIBRARY_QUEUE_SOURCE
    player.playQueue(tagQueueTracks(selected, source), 0)
  }, [player, selectedIds, showingStreams, visibleTracks])

  /** Home plays a specific local list (an album or an artist), not the library list. */
  const playLocalTracks = useCallback(
    (tracks: Track[], index: number): void => {
      if (tracks.length === 0) return
      setPlayingList(null)
      player.playQueue(tagQueueTracks(tracks, LIBRARY_QUEUE_SOURCE), index)
    },
    [player]
  )

  const queueLocalTracks = useCallback(
    (tracks: Track[]): void => {
      if (tracks.length === 0) return
      player.enqueue(tagQueueTracks(tracks, LIBRARY_QUEUE_SOURCE))
    },
    [player]
  )

  /**
   * Plays an imported list from a Home card.
   *
   * Its rows are YouTube entries, so they queue under the list's name rather
   * than the library's. The list is kept as the playing list too: the Online
   * view marks the card it came from, even after a trip through another view.
   */
  const playImportedTracks = useCallback(
    (tracks: Track[], index: number, playlist: OnlinePlaylist): void => {
      if (tracks.length === 0) return
      setPlayingList({ title: playlist.title, tracks, playlistId: playlist.id })
      player.playQueue(tagQueueTracks(tracks, { kind: 'playlist', label: playlist.title }), index)
    },
    [player]
  )

  const queueImportedTracks = useCallback(
    (tracks: Track[], playlist: OnlinePlaylist): void => {
      if (tracks.length === 0) return
      player.enqueue(tagQueueTracks(tracks, { kind: 'playlist', label: playlist.title }))
    },
    [player]
  )

  /**
   * Plays one Home card.
   *
   * The shelf can now hold a played YouTube song beside local albums and
   * singles, so the queue label follows the track rather than the view. The
   * stream is resolved by its video id, exactly as a row in the YouTube view is.
   */
  const playHomeTrack = useCallback(
    (track: Track): void => {
      setPlayingList(null)
      const source = track.sourceKind === 'youtube' ? YOUTUBE_QUEUE_SOURCE : LIBRARY_QUEUE_SOURCE
      player.playQueue(tagQueueTracks([track], source), 0)
    },
    [player]
  )

  const selectAllVisible = useCallback((): void => {
    if (showingStreams) {
      selectMany(streamTracks.map((track) => track.id))
      return
    }
    selectAll()
  }, [selectAll, selectMany, showingStreams, streamTracks])

  const queueStream = useCallback(
    (track: Track): void => {
      player.enqueue(tagQueueTracks([track], YOUTUBE_QUEUE_SOURCE))
    },
    [player]
  )

  const queueSelected = useCallback((): void => {
    const selected = visibleTracks.filter((track) => selectedIds.has(track.id))
    if (selected.length === 0) return
    const source = showingStreams ? YOUTUBE_QUEUE_SOURCE : LIBRARY_QUEUE_SOURCE
    player.enqueue(tagQueueTracks(selected, source))
  }, [player, selectedIds, showingStreams, visibleTracks])

  const playQueueTracks = useCallback(
    (tracks: QueueTrack[]): void => {
      if (tracks.length === 0) return
      player.playQueue(tracks, 0)
    },
    [player]
  )

  const enqueueTracks = useCallback(
    (tracks: QueueTrack[]): void => {
      if (tracks.length === 0) return
      player.enqueue(tracks)
    },
    [player]
  )

  const removeStream = useCallback(
    async (track: Track): Promise<void> => {
      try {
        await online.remove(-track.id)
        // Keep the rest of a multi-row selection; the row that was forgotten is
        // the only thing that stopped existing.
        selectMany([...selectedIds].filter((id) => id !== track.id))
      } catch (cause) {
        setActionError(messageOf(cause))
      }
    },
    [online, selectedIds, selectMany]
  )

  /**
   * Playing a discovery result is playing a link.
   *
   * It goes through the same `online.addLink` path a pasted URL takes, so the
   * history, the fetch of the thumbnail and the resolve cache all agree with the
   * YouTube view. The resolve is what makes the user wait; the row says so by
   * staying in its busy state until this promise settles.
   */
  const playYouTubeResult = useCallback(
    async (result: YouTubeSearchResult): Promise<void> => {
      const entry = await online.addLink(youtubeWatchUrl(result.videoId))
      setPlayingList(null)
      player.playQueue(tagQueueTracks([onlineEntryToTrack(entry)], YOUTUBE_QUEUE_SOURCE), 0)
    },
    [online, player]
  )

  const queueYouTubeResult = useCallback(
    async (result: YouTubeSearchResult): Promise<void> => {
      const entry = await online.addLink(youtubeWatchUrl(result.videoId))
      player.enqueue(tagQueueTracks([onlineEntryToTrack(entry)], YOUTUBE_QUEUE_SOURCE))
    },
    [online, player]
  )

  /**
   * Search can select local rows, imported YouTube rows and live YouTube rows
   * in one list. Build the queue in row order, resolving only the live results
   * through the add-link path; an imported row already has a database identity,
   * so playing it must not copy the video into history as well.
   */
  const playSearchSelection = useCallback(
    async (items: SearchSelectionItem[]): Promise<void> => {
      const queue: QueueTrack[] = []
      for (const item of items) {
        if (item.kind === 'local') {
          queue.push(...tagQueueTracks([item.track], LIBRARY_QUEUE_SOURCE))
          continue
        }
        if (item.kind === 'imported') {
          queue.push(...tagQueueTracks([item.track], YOUTUBE_QUEUE_SOURCE))
          continue
        }
        const entry = await online.addLink(youtubeWatchUrl(item.result.videoId))
        queue.push(...tagQueueTracks([onlineEntryToTrack(entry)], YOUTUBE_QUEUE_SOURCE))
      }
      if (queue.length === 0) return
      setPlayingList(null)
      player.playQueue(queue, 0)
    },
    [online, player]
  )

  const queueSearchSelection = useCallback(
    async (items: SearchSelectionItem[]): Promise<void> => {
      const queue: QueueTrack[] = []
      for (const item of items) {
        if (item.kind === 'local') {
          queue.push(...tagQueueTracks([item.track], LIBRARY_QUEUE_SOURCE))
          continue
        }
        if (item.kind === 'imported') {
          queue.push(...tagQueueTracks([item.track], YOUTUBE_QUEUE_SOURCE))
          continue
        }
        const entry = await online.addLink(youtubeWatchUrl(item.result.videoId))
        queue.push(...tagQueueTracks([onlineEntryToTrack(entry)], YOUTUBE_QUEUE_SOURCE))
      }
      if (queue.length === 0) return
      player.enqueue(queue)
    },
    [online, player]
  )

  // Repeat cycles off -> all -> one -> off, the order every player uses.
  const cycleRepeat = useCallback((): void => {
    const current = settings?.repeat ?? 'off'
    const nextMode = current === 'off' ? 'all' : current === 'all' ? 'one' : 'off'
    void update({ repeat: nextMode })
  }, [settings?.repeat, update])

  const setRepeat = useCallback(
    (mode: RepeatMode): void => {
      void update({ repeat: mode })
    },
    [update]
  )

  const toggleShuffle = useCallback((): void => {
    void update({ shuffle: !(settings?.shuffle ?? false) })
  }, [settings?.shuffle, update])

  const revealTrack = useCallback(async (trackId: number): Promise<void> => {
    try {
      await api.revealTrack(trackId)
    } catch (cause) {
      setActionError(messageOf(cause))
    }
  }, [])

  const openPath = useCallback(async (target: string): Promise<void> => {
    try {
      await api.openPath(target)
    } catch (cause) {
      setActionError(messageOf(cause))
    }
  }, [])

  const copyDiagnostics = useCallback(async (): Promise<void> => {
    try {
      await api.writeClipboardText(diagnosticsSummary(runtimeInfo, engineStatus, paths, settings))
    } catch (cause) {
      setActionError(messageOf(cause))
      throw cause
    }
  }, [runtimeInfo, engineStatus, paths, settings])

  const saveDiagnostics = useCallback(async (): Promise<string | null> => {
    try {
      return await api.saveDiagnostics(diagnosticsSummary(runtimeInfo, engineStatus, paths, settings))
    } catch (cause) {
      setActionError(messageOf(cause))
      throw cause
    }
  }, [runtimeInfo, engineStatus, paths, settings])

  const refreshCrashReports = useCallback(async (): Promise<CrashReportsStatus> => {
    const status = await api.getCrashReports()
    setCrashReports(status)
    return status
  }, [])

  // Clearing and exporting update the badge through the same refresh, so the
  // card never shows a count that disagrees with the folder.
  const clearCrashReports = useCallback(async (): Promise<number> => {
    const removed = await api.clearCrashReports()
    await refreshCrashReports()
    return removed
  }, [refreshCrashReports])

  const exportCrashReports = useCallback(async (): Promise<string | null> => {
    const file = await api.exportCrashReports()
    await refreshCrashReports()
    return file
  }, [refreshCrashReports])

  // The data-care dialogs own their own error presentation. Letting the rejected
  // IPC promise reach Settings is what puts the message next to the buttons that
  // caused it, instead of in the global action banner.
  const backupData = useCallback(() => api.backupData(), [])
  const restoreData = useCallback(() => api.restoreData(), [])
  const exportLibrary = useCallback(() => api.exportLibraryCsv(), [])
  const findDuplicates = useCallback(() => api.findDuplicates(), [])
  const mergeDuplicates = useCallback(async () => {
    const outcome = await api.mergeDuplicates()
    await refresh()
    return outcome
  }, [refresh])
  const relocateMissing = useCallback(async () => {
    const report = await api.relocateMissing()
    if (report) await refresh()
    return report
  }, [refresh])
  const removeTracks = useCallback(
    async (trackIds: number[]) => {
      const removed = await api.removeTracks(trackIds)
      await refresh()
      return removed
    },
    [refresh]
  )

  const updateSettings = useCallback(
    (patch: DeepPartial<AppSettings>): void => {
      void update(patch)
    },
    [update]
  )

  const setPlaylistIndexWidth = useCallback(
    (width: number): void => updateSettings({ playlists: { indexWidth: width } }),
    [updateSettings]
  )

  const closeEqualizer = useCallback((): void => {
    setEqualizerOpen(false)
    const opener = equalizerOpenerRef.current
    equalizerOpenerRef.current = null
    if (opener?.isConnected) opener.focus()
  }, [])

  /**
   * One panel, two ways in. The opener is remembered so closing with Escape or
   * the close button returns focus where it was, while an outside press keeps
   * the focus the user just moved.
   *
   * The element is taken from the click itself rather than from
   * `document.activeElement`: a button activated by keyboard or a script does
   * not necessarily hold focus, and focus restoration must land on the control
   * the user actually used.
   */
  const toggleEqualizer = useCallback(
    (event?: ReactMouseEvent<HTMLElement>): void => {
      if (equalizerOpen) {
        closeEqualizer()
        return
      }
      const target = event?.currentTarget
      equalizerOpenerRef.current =
        target instanceof HTMLElement
          ? target
          : document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null
      setEqualizerOpen(true)
    },
    [closeEqualizer, equalizerOpen]
  )

  if (!settings) {
    return (
      <div className="boot-screen">
        <h1>Suura</h1>
        <p>{settingsError ?? 'Starting…'}</p>
      </div>
    )
  }

  const combinedError = actionError ?? libraryError
  // The YouTube history is part of Library now, so a failure to read it belongs
  // on that view rather than only in the YouTube view's own banner.
  const libraryViewError = actionError ?? (showingStreams ? online.error : null) ?? libraryError

  return (
    // The artwork preferences are published as data attributes here rather than
    // threaded through every component. The rule is "all cover art", and this is
    // the one place that can say so in a couple of lines of CSS.
    <div
      className={miniPlayer ? 'app mini-player-mode' : 'app'}
      data-artwork-shape={settings.visuals.artworkShape}
      data-artwork-size={settings.visuals.artworkSize}
      data-album-column={settings.visuals.showAlbumColumn ? 'show' : 'hide'}
      data-channel-column={settings.visuals.showChannelColumn ? 'show' : 'hide'}
      data-text-size={settings.visuals.textSize}
      data-icon-set={settings.visuals.iconSet}
      data-player-artwork={settings.visuals.playerArtwork ? 'true' : 'false'}
      data-player-ambience={settings.visuals.playerAmbience ? 'true' : 'false'}
    >
      <Sidebar
        view={view}
        stats={stats}
        queueLength={player.queue.length}
        playlistCount={playlists.playlists.length + playlists.onlinePlaylists.length}
        onlineCount={online.entries.length}
        iconSet={settings.visuals.iconSet}
        onSelect={(next) => {
          // The sidebar entry is the way back to the primary surface; Saved and
          // Cache stay reachable from the header and the Saves dock.
          if (next === 'online') setOnlineTab('links')
          setView(next)
        }}
      />

      {view === 'home' ? (
        <HomeView
          stats={stats}
          progress={progress}
          scanning={scanning}
          error={combinedError}
          playlists={playlists.playlists}
          onlinePlaylists={playlists.onlinePlaylists}
          currentTrackId={player.current?.id ?? null}
          isPlaying={player.isPlaying}
          rowHeight={DENSITY_ROW_HEIGHT[settings.visuals.density]}
          heroSlideSeconds={settings.visuals.heroSlideSeconds}
          downloads={downloads}
          singleClick={settings.interaction.librarySingleClick}
          doubleClick={settings.interaction.libraryDoubleClick}
          onAddFolder={() => void addFolder()}
          onScan={() => void scan()}
          onCancelScan={() => void api.cancelScan()}
          onOpenLibrary={() => setView('library')}
          onOpenPlaylist={(playlistId) => {
            playlists.select(playlistId)
            setView('playlists')
          }}
          onOpenOnlinePlaylist={(playlistId) => {
            playlists.selectOnline(playlistId)
            setView('playlists')
          }}
          onPlayLocal={playLocalTracks}
          onPlayTrack={playHomeTrack}
          onQueueLocal={queueLocalTracks}
          onPlayImported={playImportedTracks}
          onQueueImported={queueImportedTracks}
          onReveal={(trackId) => void revealTrack(trackId)}
          onAddTracksToPlaylist={playlists.addTracks}
          onCreatePlaylist={playlists.create}
        />
      ) : view === 'library' ? (
        <LibraryView
          tracks={visibleTracks}
          total={visibleTotal}
          stats={stats}
          progress={progress}
          scanning={scanning}
          loadingMore={showingStreams ? false : loadingMore}
          search={search}
          error={libraryViewError}
          folders={settings.libraryFolders}
          filter={libraryFilter}
          streamCount={online.entries.length}
          showingStreams={showingStreams}
          streamsLoading={online.loading}
          sort={showingStreams ? null : sort}
          direction={showingStreams ? 'asc' : direction}
          selectedIds={selectedIds}
          currentTrackId={player.current?.id ?? null}
          isPlaying={player.isPlaying}
          rowHeight={DENSITY_ROW_HEIGHT[settings.visuals.density]}
          searchInputRef={searchInputRef}
          onSearchChange={setSearch}
          onToggleSort={toggleSort}
          onAddFolder={() => void addFolder()}
          onScan={() => void scan()}
          onCancelScan={() => void api.cancelScan()}
          onPlay={playTrack}
          onPlaySelected={playSelected}
          onReveal={(trackId) => void revealTrack(trackId)}
          onSelect={select}
          onSelectMany={selectMany}
          onSelectAll={selectAllVisible}
          onClearSelection={clearSelection}
          onRequestMore={showingStreams ? () => undefined : loadMore}
          onFilterChange={setLibraryFilter}
          onOpenYouTube={() => setView('online')}
          onQueueStream={queueStream}
          onQueueSelected={queueSelected}
          onRemoveTracks={removeTracks}
          onRemoveStream={(track) => void removeStream(track)}
          downloads={downloads}
          showAlbumColumn={settings.visuals.showAlbumColumn}
          singleClick={settings.interaction.librarySingleClick}
          doubleClick={settings.interaction.libraryDoubleClick}
          playlists={playlists.playlists}
          onAddTracksToPlaylist={playlists.addTracks}
          onCreatePlaylist={playlists.create}
        />
      ) : view === 'search' ? null : view === 'online' ? (
        <OnlineView
          entries={online.entries}
          onlinePlaylists={playlists.onlinePlaylists}
          loading={online.loading}
          historyError={online.error}
          currentVideoId={player.current?.sourceKind === 'youtube' ? (player.current.sourceId ?? null) : null}
          isPlaying={player.isPlaying}
          playingList={playingList}
          onPlayingListChange={setPlayingList}
          onAddLink={online.addLink}
          onImportList={online.importList}
          onRemove={online.remove}
          onClear={online.clear}
          onPlay={(queue, index) => player.playQueue(queue, index)}
          onQueue={player.enqueue}
          onOpenOnlinePlaylist={(playlistId) => {
            playlists.selectOnline(playlistId)
            setView('playlists')
          }}
          downloads={downloads}
          tab={onlineTab}
          onTabChange={setOnlineTab}
          onRevealTrack={(trackId) => void revealTrack(trackId)}
          onPlaySavedTracks={playLocalTracks}
          onQueueSavedTracks={queueLocalTracks}
          onOpenLibrary={() => setView('library')}
          onOpenSettings={() => setView('settings')}
          onOpenEngineSettings={() => {
            setSettingsTab('streaming')
            setView('settings')
          }}
          onError={setActionError}
          engineStatus={engineStatus}
          sidecarInstalling={sidecarInstalling}
          sidecarProgress={sidecarProgress}
          sidecarNote={sidecarNote}
          sidecarError={sidecarError}
          onInstallSidecars={installSidecars}
          onCancelSidecarInstall={cancelSidecarInstall}
        />
      ) : view === 'playlists' ? (
        <PlaylistsView
          playlists={playlists.playlists}
          selectedId={playlists.selectedId}
          detail={playlists.detail}
          onlinePlaylists={playlists.onlinePlaylists}
          selectedOnlineId={playlists.selectedOnlineId}
          onlineDetail={playlists.onlineDetail}
          loading={playlists.loading}
          error={playlists.error}
          currentTrackId={player.current?.id ?? null}
          isPlaying={player.isPlaying}
          singleClick={settings.interaction.librarySingleClick}
          doubleClick={settings.interaction.libraryDoubleClick}
          rowHeight={DENSITY_ROW_HEIGHT[settings.visuals.density]}
          showChannelColumn={settings.visuals.showChannelColumn}
          showAlbumColumn={settings.visuals.showAlbumColumn}
          playlistArtworkSize={settings.visuals.playlistArtworkSize}
          indexWidth={settings.playlists.indexWidth}
          onIndexWidthChange={setPlaylistIndexWidth}
          onSelect={playlists.select}
          onSelectOnline={playlists.selectOnline}
          onCreate={playlists.create}
          onImportPlaylist={playlists.importPlaylist}
          onExportPlaylist={playlists.exportPlaylist}
          onSendToPhone={playlists.sendToPhone}
          onRename={playlists.rename}
          onDelete={playlists.remove}
          onClear={playlists.clear}
          onRemoveItems={playlists.removeItems}
          onMoveItem={playlists.moveItem}
          onReimportOnline={playlists.reimportOnline}
          onRenameOnline={playlists.renameOnline}
          onDeleteOnline={playlists.deleteOnline}
          onRemoveOnlineItem={playlists.removeOnlineItem}
          onPlay={(queue, index) => player.playQueue(queue, index)}
          onQueue={player.enqueue}
          onPlayingListChange={setPlayingList}
          onReveal={(trackId) => void revealTrack(trackId)}
          downloads={downloads}
        />
      ) : view === 'queue' ? (
        <QueueView
          queue={player.queue}
          index={player.index}
          isPlaying={player.isPlaying}
          repeat={settings.repeat}
          shuffle={settings.shuffle}
          downloads={downloads}
          playlists={playlists.playlists}
          onJump={player.jumpTo}
          onRemove={player.removeAt}
          onMove={player.move}
          onRemovePlayed={player.removePlayed}
          onClear={player.clearQueue}
          onToggleShuffle={toggleShuffle}
          onRepeatChange={setRepeat}
          onAddTracksToPlaylist={playlists.addTracks}
          onCreatePlaylist={playlists.create}
          onBrowseLibrary={() => setView('library')}
          onPlaySelected={playQueueTracks}
          onQueueSelected={enqueueTracks}
        />
      ) : (
        <SettingsView
          settings={settings}
          initialTab={settingsTab ?? undefined}
          paths={paths}
          runtimeInfo={runtimeInfo}
          engineStatus={engineStatus}
          engineLoading={engineLoading}
          sidecarProgress={sidecarProgress}
          sidecarInstalling={sidecarInstalling}
          sidecarNote={sidecarNote}
          sidecarError={sidecarError}
          onInstallSidecars={installSidecars}
          onCancelSidecarInstall={cancelSidecarInstall}
          updateStatus={updateStatus}
          onCheckForUpdates={checkForUpdates}
          onDownloadUpdate={downloadUpdate}
          onInstallUpdate={installUpdate}
          onRestoreYtDlp={restoreYtDlp}
          scanning={scanning}
          error={combinedError}
          onUpdate={updateSettings}
          replayGainStatus={replayGainStatus}
          onScanReplayGain={scanReplayGain}
          onCancelReplayGain={cancelReplayGain}
          onOpenEqualizer={toggleEqualizer}
          onAddFolder={() => void addFolder()}
          onRemoveFolder={(folder) => void removeFolder(folder)}
          onPickEngineDir={() => void pickEngineDir()}
          onPickDownloadFolder={() => void pickDownloadFolder()}
          onPickCookiesFile={() => void pickCookiesFile()}
          onRefreshEngine={() => void refreshEngine(true)}
          onStartPoToken={startPoToken}
          onStopPoToken={stopPoToken}
          onOpenPath={(target) => void openPath(target)}
          onCopyDiagnostics={copyDiagnostics}
          onSaveDiagnostics={saveDiagnostics}
          crashReports={crashReports}
          onRefreshCrashReports={refreshCrashReports}
          onClearCrashReports={clearCrashReports}
          onExportCrashReports={exportCrashReports}
          onBackupData={backupData}
          onRestoreData={restoreData}
          onExportLibrary={exportLibrary}
          missingTracks={stats?.missingTracks ?? 0}
          onFindDuplicates={findDuplicates}
          onMergeDuplicates={mergeDuplicates}
          onRelocateMissing={relocateMissing}
        />
      )}

      {/* Mounted for the whole session so a search survives a trip to another
          view. It is hidden rather than unmounted; a restart still starts empty. */}
      <SearchView
        active={view === 'search'}
        downloads={downloads}
        currentTrackId={player.current?.id ?? null}
        currentVideoId={player.current?.sourceKind === 'youtube' ? (player.current.sourceId ?? null) : null}
        isPlaying={player.isPlaying}
        playlists={playlists.playlists}
        onAddTracksToPlaylist={playlists.addTracks}
        onCreatePlaylist={playlists.create}
        onPlayLocal={(queue) => player.playQueue(tagQueueTracks(queue, LIBRARY_QUEUE_SOURCE), 0)}
        onQueueLocal={(queue) => player.enqueue(tagQueueTracks(queue, LIBRARY_QUEUE_SOURCE))}
        onPlayYouTube={playYouTubeResult}
        onQueueYouTube={queueYouTubeResult}
        onPlaySearchSelection={playSearchSelection}
        onQueueSearchSelection={queueSearchSelection}
        prefetchEnabled={settings?.engine.prefetchNext ?? true}
        engineStatus={engineStatus}
        sidecarInstalling={sidecarInstalling}
        sidecarProgress={sidecarProgress}
        sidecarNote={sidecarNote}
        sidecarError={sidecarError}
        onInstallSidecars={installSidecars}
        onCancelSidecarInstall={cancelSidecarInstall}
        onOpenEngineSettings={() => {
          setSettingsTab('streaming')
          setView('settings')
        }}
      />

      <SavesPanel
        downloads={downloads}
        onReveal={(trackId) => void revealTrack(trackId)}
        onManage={() => {
          setOnlineTab('saved')
          setView('online')
        }}
      />

      <PlayerBar
        current={player.current}
        isPlaying={player.isPlaying}
        isLoading={player.isLoading}
        buffering={player.buffering}
        reconnecting={player.reconnecting}
        positionMs={player.positionMs}
        durationMs={player.durationMs}
        volume={player.volume}
        volumeWheelStep={settings.interaction.volumeWheelStep}
        error={player.error}
        queueIndex={player.index}
        queueLength={player.queue.length}
        repeat={settings.repeat}
        shuffle={settings.shuffle}
        audio={settings.audio}
        equalizerOpen={equalizerOpen}
        onToggle={toggle}
        onNext={next}
        onPrevious={previous}
        onSeek={player.seek}
        onVolume={player.setVolume}
        onCycleRepeat={cycleRepeat}
        onToggleShuffle={toggleShuffle}
        onOpenQueue={() => setView('queue')}
        onOpenNowPlaying={openNowPlaying}
        onEnterMiniPlayer={() => setMiniMode(true)}
        onToggleEqualizer={toggleEqualizer}
        onCloseEqualizer={closeEqualizer}
        onUpdateSettings={updateSettings}
      />

      {miniPlayer ? (
        <MiniPlayer
          current={player.current}
          isPlaying={player.isPlaying}
          isLoading={player.isLoading}
          buffering={player.buffering}
          reconnecting={player.reconnecting}
          positionMs={player.positionMs}
          durationMs={player.durationMs}
          volume={player.volume}
          error={player.error}
          queueIndex={player.index}
          queueLength={player.queue.length}
          onToggle={toggle}
          onNext={next}
          onPrevious={previous}
          onSeek={player.seek}
          onVolume={player.setVolume}
          onExpand={() => setMiniMode(false)}
        />
      ) : null}

      {/* Streamed links live in the YouTube view now, not in a dialog: a resolve
          takes seconds, and a modal is the wrong place to put a collection. */}

      {/* Rendered last so it stacks over the bar it was opened from. The views
          behind it stay mounted, which is what keeps the list scroll position
          and the audio element untouched while it is open. */}
      {nowPlaying && !miniPlayer ? (
        <NowPlayingView
          closing={nowPlayingClosing}
          current={player.current}
          isPlaying={player.isPlaying}
          isLoading={player.isLoading}
          buffering={player.buffering}
          reconnecting={player.reconnecting}
          error={player.error}
          positionMs={player.positionMs}
          durationMs={player.durationMs}
          readPositionMs={player.readPositionMs}
          volume={player.volume}
          volumeWheelStep={settings.interaction.volumeWheelStep}
          queueIndex={player.index}
          queue={player.queue}
          repeat={settings.repeat}
          shuffle={settings.shuffle}
          artworkFit={settings.visuals.artworkFit}
          onToggle={toggle}
          onNext={next}
          onPrevious={previous}
          onSeek={player.seek}
          onVolume={player.setVolume}
          onCycleRepeat={cycleRepeat}
          onRepeatChange={setRepeat}
          onToggleShuffle={toggleShuffle}
          onJumpQueue={player.jumpTo}
          onRemoveQueueItem={player.removeAt}
          onPlaySelected={playQueueTracks}
          onQueueSelected={enqueueTracks}
          onRemovePlayed={player.removePlayed}
          onClearQueue={player.clearQueue}
          onClose={closeNowPlaying}
          downloads={downloads}
          playlists={playlists.playlists}
          onAddTracksToPlaylist={playlists.addTracks}
          onCreatePlaylist={playlists.create}
        />
      ) : null}

      {fileDragActive ? (
        <div className="drop-overlay" role="status" aria-live="polite">
          <div className="drop-card">
            <span className="drop-icon" aria-hidden="true">
              <FolderIcon size={34} />
            </span>
            <strong>Add to your library</strong>
            <span>Drop folders or audio files here. A single file is added with its folder.</span>
          </div>
        </div>
      ) : null}

      {/* Views that do not take an error prop (YouTube/Saved, Playlists, Queue,
          Search) still need global action and settings failures to be visible
          and dismissable instead of disappearing silently. */}
      {(() => {
        const visibleSettingsError =
          settingsError && settingsError !== dismissedSettingsError ? settingsError : null
        const bannerText = actionError ?? visibleSettingsError
        if (!bannerText || view === 'home' || view === 'library' || view === 'settings') return null
        return (
          <div
            role="alert"
            style={{
              position: 'fixed',
              bottom: 84,
              right: 20,
              zIndex: 100,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              maxWidth: 420,
              padding: '10px 14px',
              borderRadius: 10,
              background: 'var(--bg-elevated, #22232c)',
              border: '1px solid var(--danger, #d9534f)',
              color: 'var(--fg, #f4f4f6)',
              boxShadow: '0 8px 24px rgba(0,0,0,0.35)'
            }}
          >
            <span style={{ fontSize: 13 }}>{bannerText}</span>
            <button
              type="button"
              onClick={() => {
                if (actionError) setActionError(null)
                else if (settingsError) setDismissedSettingsError(settingsError)
              }}
              aria-label="Dismiss error"
              style={{
                background: 'transparent',
                border: 'none',
                color: 'inherit',
                cursor: 'pointer',
                fontSize: 16,
                lineHeight: 1,
                padding: 2
              }}
            >
              ×
            </button>
          </div>
        )
      })()}

      {/* One listener covers every text field in the app, dialogs included. */}
      <TextFieldMenuHost />
    </div>
  )
}
