// Where a stream's notes, journal and archive live. One resolver, `streamPaths`, for every site; nothing else builds these paths.
//   on (the only layout written since 0.7.0): `.stint/<stream>/{notes.md, journal.md, archive/, work/}`
//   off (legacy, read only): flat files, `.stint/<stream>-notes.md`, `.stint/<stream>-journal.md`, `.stint/archive/`
// Code never moves, deletes or rewrites a flat file; reads look at both layouts (see readNotes here, readJournal in checkpoint.ts).
// The 0.6 opt-in (userConfig `lifecycle`, marker file `.stint/lifecycle`) is gone: a leftover option or marker is never read.

import type { EngineInterface } from 'claude-code'

export type Mode = 'off' | 'on'

export const NOTES_DIR = '.stint'
export const ARCHIVE_DIR = 'archive'
export const WORK_DIR = 'work'
// Stream names the per-stream layout cannot hold: `archive` is the flat layout's archive folder, `work` is reserved for the stream's scratch folder.
export const LAYOUT_RESERVED = ['archive', 'work']

const trim = (root: string) => root.replace(/\/+$/, '')

export type StreamPaths = {
  // The folder holding the stream's files.
  dir: string
  notes: string
  journal: string
  archive: string
  // The stream's scratch folder `<dir>/work` (absolute, no trailing slash). Only the lifecycle block and the sweep/promote read it; the flat layout has no such folder in use.
  work: string
  // Relative to the root, as shown to the user: `.stint/<stream>-notes.md` or `.stint/<stream>/notes.md`.
  rel: string
  // The notes file as named inside `.stint/` : `<stream>-notes.md` or `<stream>/notes.md`.
  name: string
}

export function streamPaths(root: string, stream: string, mode: Mode): StreamPaths {
  const base = `${trim(root)}/${NOTES_DIR}`
  if (mode === 'on') {
    const dir = `${base}/${stream}`
    return { dir, notes: `${dir}/notes.md`, journal: `${dir}/journal.md`, archive: `${dir}/${ARCHIVE_DIR}`, work: `${dir}/${WORK_DIR}`, rel: `${NOTES_DIR}/${stream}/notes.md`, name: `${stream}/notes.md` }
  }
  return { dir: base, notes: `${base}/${stream}-notes.md`, journal: `${base}/${stream}-journal.md`, archive: `${base}/${ARCHIVE_DIR}`, work: `${base}/${stream}/${WORK_DIR}`, rel: `${NOTES_DIR}/${stream}-notes.md`, name: `${stream}-notes.md` }
}

export const otherMode = (mode: Mode): Mode => (mode === 'on' ? 'off' : 'on')

// The refusal text when `stream` cannot exist under `mode`; null = fine.
export function forbiddenStream(stream: string, mode: Mode): string | null {
  if (mode === 'on' && LAYOUT_RESERVED.includes(stream)) return `"${stream}" is reserved by the per-stream layout: pick another stream name (/rename)`
  return null
}

// Names of the directories of `.stint/` that can be streams of the per-stream layout (the caller still checks they hold a notes.md).
export function streamDirNames(names: string[], valid: (name: string) => boolean): string[] {
  return names.filter(name => valid(name) && !LAYOUT_RESERVED.includes(name)).sort()
}

// ---------- layout in force ----------

// The layout written for a project root: always the per-stream one. Kept async and per root so the call sites stay as they are.
export async function modeOf(_$: EngineInterface, _root: string): Promise<Mode> {
  return 'on'
}

// ---------- notes: newest `saved:` across both layouts ----------

const savedMs = (text: string): number => {
  const m = text.match(/^saved: (\S+)/m)
  const ms = m ? Date.parse(m[1] as string) : Number.NaN
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms
}

// The notes of a stream in the layout of `mode`, or the other layout's when its `saved:` is strictly newer. A read error of the layout in force propagates; the other layout's is ignored.
export async function readNotes($: EngineInterface, root: string, stream: string, mode: Mode): Promise<string | null> {
  const own = streamPaths(root, stream, mode).notes
  const ownText = (await $.fs.exists(own)) ? await $.fs.read(own) : null
  const other = streamPaths(root, stream, otherMode(mode)).notes
  let otherText: string | null = null
  try {
    otherText = (await $.fs.exists(other)) ? await $.fs.read(other) : null
  } catch {
    otherText = null
  }
  if (otherText === null) return ownText
  if (ownText === null) return otherText
  return savedMs(otherText) > savedMs(ownText) ? otherText : ownText
}
