import type { EmbedErrorCode, SavedFile, SavedFiles } from '../embed/embed'

export type { SavedFile, SavedFiles }

export const SET = 'embedded:set'
export const RENAME = 'embedded:rename'
export const KEPT_ELSEWHERE = 'kept:elsewhere'
export const OPEN_RECENT = 'embedded:open-recent'
export const FORGET = 'application-menu:forget'
export const CONNECT_AGENT = 'application-menu:connect-agent'
export const DOCUMENT_NAME = 'agent:document-name'
export const DOCUMENT_REPLACED = 'agent:document-replaced'

/** Messages between the page (the renderer) and the worker (the main process). */
export type ToWorker =
  | {
      type: 'open'
      name: string
      bytes: ArrayBuffer | null
      language: string
      systemLocale?: string
      embedded?: boolean
      connectsAgents?: boolean
      kept?: Record<string, string | null>
      recentFiles?: string[]
    }
  | { type: 'invoke'; id: number; channel: string; args: unknown[] }
  | { type: 'send'; channel: string; args: unknown[] }
  | { type: 'file'; path: string; file: File }
  | { type: 'media'; id: number; url: string }
  | { type: 'answer'; id: number; value: unknown }
  | { type: 'agent'; id: number; command: string; input?: unknown }
  | { type: 'window-open-result'; id: number; ok: boolean; port?: MessagePort }
  | { type: 'window-closed'; id: number }

export type Refusal = Extract<
  EmbedErrorCode,
  'unsupported-type' | 'damaged' | 'too-large' | 'password-protected' | 'canceled'
>

export interface OpenFailure {
  reason?: Refusal
  file: string
  title: string
  detail: string
}

/** What only a window can do for the main process. */
export type Question =
  'message' | 'open' | 'save' | 'external' | 'video-poster' | 'keep' | 'kept-files' | 'agent'

export type CommandInPage = 'selection' | 'goTo' | 'undo' | 'openText' | 'run'
export type AnswersToAgent = Partial<Record<CommandInPage, (input: unknown) => Promise<unknown>>>

export type ToPage =
  | { type: 'ready' }
  | { type: 'opened' }
  | { type: 'given-document-read' }
  | { type: 'failed'; message: string }
  | ({ type: 'open-failed' } & OpenFailure)
  | { type: 'result'; id: number; value?: unknown; error?: string }
  | { type: 'event'; channel: string; args: unknown[] }
  | { type: 'media'; id: number; body: Uint8Array | null; mime: string }
  | { type: 'ask'; id: number; what: Question; options: unknown }
  | ({ type: 'saved'; id: number } & (SavedFile | SavedFiles))
  | { type: 'unsaved'; unsaved: boolean }
  | { type: 'agent-result'; id: number; value?: unknown; error?: string }
  | { type: 'spell-word'; word: string; known: boolean; persist?: boolean }
  | { type: 'open-window'; id: number; url: string; width?: number; height?: number }
  | { type: 'close-window'; id: number }
  | { type: 'focus-window'; id?: number }

export type PageRole = 'cut' | 'copy' | 'paste' | 'selectAll' | 'togglefullscreen'
export type MenuAction = { role: PageRole } | { id: number }
export type MenuEntry =
  | { type: 'separator' }
  | { type: 'submenu'; label: string; enabled?: boolean; entries: MenuEntry[] }
  | {
      type: 'command'
      label: string
      enabled: boolean
      checked?: boolean
      accelerator?: string
      action: MenuAction
    }
