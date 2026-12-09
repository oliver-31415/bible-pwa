import type { Highlight, Passage, Tag } from '../types'
import { BibleFormatError } from './epub'

export { BibleFormatError }

export const BACKUP_FORMAT = 'bible-app-study'
export const BACKUP_VERSION = 1

/** A passage together with the backup tag ids linked to it. */
export interface BackupPassage extends Passage {
  tagIds: number[]
}

/** The owner's study data (topics, notes, highlights). Scripture is never included. */
export interface BackupData {
  tags: Tag[]
  passages: BackupPassage[]
  highlights: Highlight[]
}

/**
 * Exports the owner's study data (topics, notes, highlights) as JSON in the Android app's exact format.
 * Scripture is never included: Bibles can be re-imported, but this data can't be recreated.
 */
export function exportBackup(data: BackupData, exportedAt: number = Date.now()): string {
  const payload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    tags: data.tags.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      description: t.description,
      createdAt: t.createdAt,
      lastUsedAt: t.lastUsedAt,
    })),
    passages: data.passages.map((p) => ({
      id: p.id,
      book: p.book,
      chapter: p.chapter,
      verseStart: p.verseStart,
      verseEnd: p.verseEnd,
      note: p.note,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      tags: [...p.tagIds],
    })),
    highlights: data.highlights.map((h) => ({
      book: h.book,
      chapter: h.chapter,
      verse: h.verse,
      color: h.color,
      createdAt: h.createdAt,
    })),
  }
  return JSON.stringify(payload, null, 2)
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function reqInt(o: Record<string, unknown>, key: string): number {
  const v = o[key]
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new BibleFormatError(`Backup is missing a valid "${key}" number.`)
  }
  return Math.trunc(v)
}

function optInt(o: Record<string, unknown>, key: string, fallback = 0): number {
  const v = o[key]
  return typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fallback
}

function reqString(o: Record<string, unknown>, key: string): string {
  const v = o[key]
  if (typeof v !== 'string') {
    throw new BibleFormatError(`Backup is missing a valid "${key}" string.`)
  }
  return v
}

function optString(o: Record<string, unknown>, key: string, fallback = ''): string {
  const v = o[key]
  return typeof v === 'string' ? v : fallback
}

/**
 * Validates a backup JSON string and returns its parsed tags, passages (with tag ids) and highlights.
 * Throws `BibleFormatError` if the text isn't a valid backup made by this app.
 */
export function parseBackup(text: string, now: number = Date.now()): BackupData {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new BibleFormatError("That isn't a backup made by this app.")
  }
  if (!isRecord(raw) || raw.format !== BACKUP_FORMAT) {
    throw new BibleFormatError("That isn't a backup made by this app.")
  }

  const tags: Tag[] = []
  if (Array.isArray(raw.tags)) {
    for (const item of raw.tags) {
      if (!isRecord(item)) throw new BibleFormatError('Backup contains an invalid tag entry.')
      tags.push({
        id: reqInt(item, 'id'),
        name: reqString(item, 'name').trim(),
        color: optInt(item, 'color', 0),
        description: optString(item, 'description', ''),
        createdAt: optInt(item, 'createdAt', now),
        lastUsedAt: optInt(item, 'lastUsedAt', now),
      })
    }
  }

  const passages: BackupPassage[] = []
  if (Array.isArray(raw.passages)) {
    for (const item of raw.passages) {
      if (!isRecord(item)) throw new BibleFormatError('Backup contains an invalid passage entry.')
      const rawTags = Array.isArray(item.tags) ? item.tags : []
      const tagIds: number[] = []
      for (const tid of rawTags) {
        if (typeof tid === 'number' && Number.isFinite(tid)) tagIds.push(Math.trunc(tid))
      }
      passages.push({
        id: optInt(item, 'id', 0),
        book: reqInt(item, 'book'),
        chapter: reqInt(item, 'chapter'),
        verseStart: reqInt(item, 'verseStart'),
        verseEnd: reqInt(item, 'verseEnd'),
        note: optString(item, 'note', ''),
        createdAt: optInt(item, 'createdAt', now),
        updatedAt: optInt(item, 'updatedAt', now),
        tagIds,
      })
    }
  }

  const highlights: Highlight[] = []
  if (Array.isArray(raw.highlights)) {
    for (const item of raw.highlights) {
      if (!isRecord(item)) throw new BibleFormatError('Backup contains an invalid highlight entry.')
      highlights.push({
        book: reqInt(item, 'book'),
        chapter: reqInt(item, 'chapter'),
        verse: reqInt(item, 'verse'),
        color: reqInt(item, 'color'),
        createdAt: optInt(item, 'createdAt', 0),
      })
    }
  }

  return { tags, passages, highlights }
}
