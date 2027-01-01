import { randomUUID } from 'node:crypto'
import { renameSync, rmSync } from 'node:fs'
import { rename, rm } from 'node:fs/promises'

/**
 * Replaces `destination` with `source` without leaving a window where neither
 * file exists.
 *
 * Windows refuses `rename` over an existing file in some situations (or while
 * antivirus briefly scans it). Instead of deleting `destination` first — which
 * would destroy the live file if the second rename also fails — the old file
 * is moved aside to a unique backup path and restored if the swap fails.
 */
export function atomicReplaceFileSync(source: string, destination: string): void {
  try {
    renameSync(source, destination)
    return
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'EEXIST' && code !== 'EPERM' && code !== 'EBUSY') throw error
  }

  const backup = `${destination}.${process.pid}.${randomUUID()}.bak`
  let movedAside = false
  try {
    renameSync(destination, backup)
    movedAside = true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'ENOENT') throw error
  }
  try {
    renameSync(source, destination)
  } catch (error) {
    if (movedAside) {
      try {
        renameSync(backup, destination)
      } catch {
        // The backup file remains on disk beside `destination`.
      }
    }
    throw error
  }
  if (movedAside) {
    try {
      rmSync(backup, { force: true })
    } catch {
      // Destination already holds the new bytes; ignore transient AV locks on backup cleanup.
    }
  }
}

/** Async counterpart to `atomicReplaceFileSync`. */
export async function atomicReplaceFile(source: string, destination: string): Promise<void> {
  try {
    await rename(source, destination)
    return
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'EEXIST' && code !== 'EPERM' && code !== 'EBUSY') throw error
  }

  const backup = `${destination}.${process.pid}.${randomUUID()}.bak`
  let movedAside = false
  try {
    await rename(destination, backup)
    movedAside = true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'ENOENT') throw error
  }
  try {
    await rename(source, destination)
  } catch (error) {
    if (movedAside) {
      try {
        await rename(backup, destination)
      } catch {
        // The backup file remains on disk beside `destination`.
      }
    }
    throw error
  }
  if (movedAside) {
    try {
      await rm(backup, { force: true })
    } catch {
      // Destination already holds the new bytes; ignore transient AV locks on backup cleanup.
    }
  }
}
