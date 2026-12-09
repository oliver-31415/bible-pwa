import { describe, expect, it } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BibleFormatError,
  exportBackup,
  parseBackup,
  type BackupData,
} from './backup'

describe('backup', () => {
  it('exports the exact Android JSON format and round-trips cleanly', () => {
    const data: BackupData = {
      tags: [
        {
          id: 1,
          name: 'Grace',
          color: -12627531,
          description: 'Unmerited favor',
          createdAt: 1700000000000,
          lastUsedAt: 1700000001000,
        },
        {
          id: 2,
          name: 'Hope',
          color: -3556816,
          description: '',
          createdAt: 1700000002000,
          lastUsedAt: 1700000002000,
        },
      ],
      passages: [
        {
          id: 10,
          book: 45,
          chapter: 5,
          verseStart: 1,
          verseEnd: 5,
          note: 'Compare Rom 8:28',
          createdAt: 1700000003000,
          updatedAt: 1700000004000,
          tagIds: [1, 2],
        },
        {
          id: 11,
          book: 0,
          chapter: 0,
          verseStart: 0,
          verseEnd: 0,
          note: 'Standalone note',
          createdAt: 1700000005000,
          updatedAt: 1700000005000,
          tagIds: [],
        },
      ],
      highlights: [
        {
          book: 43,
          chapter: 3,
          verse: 16,
          color: -256,
          createdAt: 1700000006000,
        },
      ],
    }

    const json = exportBackup(data, 1700000099999)
    const raw = JSON.parse(json) as Record<string, unknown>
    expect(raw.format).toBe(BACKUP_FORMAT)
    expect(raw.version).toBe(BACKUP_VERSION)
    expect(raw.exportedAt).toBe(1700000099999)
    expect((raw.passages as Array<Record<string, unknown>>)[0].tags).toEqual([1, 2])

    const parsed = parseBackup(json)
    expect(parsed).toEqual(data)
  })

  it('fills optional defaults when importing minimal Android JSON', () => {
    const minimal = JSON.stringify({
      format: 'bible-app-study',
      version: 1,
      tags: [{ id: 1, name: '  Faith  ' }],
      passages: [{ book: 58, chapter: 11, verseStart: 1, verseEnd: 1, tags: [1] }],
      highlights: [{ book: 58, chapter: 11, verse: 1, color: -16711936 }],
    })
    const parsed = parseBackup(minimal, 12345)
    expect(parsed.tags[0]).toEqual({
      id: 1,
      name: 'Faith',
      color: 0,
      description: '',
      createdAt: 12345,
      lastUsedAt: 12345,
    })
    expect(parsed.passages[0]).toEqual({
      id: 0,
      book: 58,
      chapter: 11,
      verseStart: 1,
      verseEnd: 1,
      note: '',
      createdAt: 12345,
      updatedAt: 12345,
      tagIds: [1],
    })
    expect(parsed.highlights[0]).toEqual({
      book: 58,
      chapter: 11,
      verse: 1,
      color: -16711936,
      createdAt: 0,
    })
  })

  it('rejects non-backup JSON and malformed entries', () => {
    expect(() => parseBackup('not json')).toThrow(BibleFormatError)
    expect(() => parseBackup('{}')).toThrow(BibleFormatError)
    expect(() => parseBackup(JSON.stringify({ format: 'other' }))).toThrow(BibleFormatError)
    expect(() =>
      parseBackup(JSON.stringify({ format: 'bible-app-study', tags: [{ id: 1 }] })),
    ).toThrow(BibleFormatError)
  })
})
