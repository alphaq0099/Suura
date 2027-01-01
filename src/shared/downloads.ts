import type { DownloadStatus } from './types'

/**
 * True while a download is actively consuming a worker slot or finishing on disk.
 *
 * Excludes `paused` (idle on disk) and terminal states (`saved`, `failed`,
 * `cancelled`, `removed`), so row Save buttons never show a spinner or stay
 * disabled when a download is paused or its saved file has been deleted.
 */
export function isDownloadInFlight(status: DownloadStatus | undefined): boolean {
  return (
    status === 'queued' ||
    status === 'downloading' ||
    status === 'finishing' ||
    status === 'indexing'
  )
}

/**
 * True while a download entry is still live in the Downloads panel (including
 * paused entries that can be resumed or cancelled).
 */
export function isDownloadActive(status: DownloadStatus | undefined): boolean {
  return isDownloadInFlight(status) || status === 'paused'
}

/** True for terminal states that can be retried or saved again. */
export function isDownloadRetryable(status: DownloadStatus | undefined): boolean {
  return status === 'failed' || status === 'cancelled' || status === 'removed'
}
