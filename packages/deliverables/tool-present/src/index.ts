/** Scoped tool that declares filesystem deliveries in their owning Session. */
import { basename, isAbsolute } from 'node:path'
import type { AttachmentStore, FileAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type {} from '@deepseek-ai/dsh-working-directory'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { FsError, type FileSystem } from '@deepseek-ai/dsh-fs'
import { ToolArgsError, ToolContextUnavailableError, defineTool, type ToolExecution } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-agent'
import type { Session } from '@deepseek-ai/dsh-session'
import type { PresentedFile } from './types.ts'

/** Stable Loader identity. */
export const name = 'tool-present'

/** Per-call delivery limit. */
export interface Config {
  /** Maximum number of files in one call. */
  maxFiles: number
  /** Opt in to immutable delivery of regular files from the Session directory. */
  snapshot?: false | {
    /** Absolute deployment directory from which this tool can seal files. */
    directory: string
    /** Maximum combined source bytes in one call. */
    maxTotalBytes: number
  }
}

/** Validated delivery limit. */
export const Config: z<Config> = z.object({
  maxFiles: z.number().default(8),
  snapshot: z.union([
    z.const(false),
    z.object({ directory: z.string().required(), maxTotalBytes: z.number().required() }),
  ]).default(false),
})

/** Services used by the scoped delivery tool. */
export const inject = ['tools', 'fs', 'agents', 'workingDirectory']

/**
 * Register present with durable file references in its tool result.
 * @param ctx - agent-scoped services.
 * @param config - the delivery limits and optional snapshot configuration.
 */
export function apply(ctx: Context, config: Config): void {
  if (!Number.isSafeInteger(config.maxFiles) || config.maxFiles < 1) {
    throw new Error('present requires a positive integer maxFiles')
  }
  const snapshot = config.snapshot
  if (!snapshot) {
    registerPresent(ctx, config.maxFiles)
    return
  }
  const maxSnapshotBytes = 64 * 1024 * 1024
  if (!Number.isSafeInteger(snapshot.maxTotalBytes) || snapshot.maxTotalBytes < 1 || snapshot.maxTotalBytes > maxSnapshotBytes) {
    throw new Error(`present snapshot.maxTotalBytes must be a positive integer at most ${maxSnapshotBytes}`)
  }
  if (!isAbsolute(snapshot.directory)) throw new Error('present snapshot.directory must be absolute')
  const read = ctx.fs.readBytesAtVersion?.bind(ctx.fs)
  if (ctx.get('attachments') === undefined || read === undefined) {
    throw new Error('present snapshot mode requires attachment storage and a filesystem that reads at the requested version')
  }
  ctx.inject(['attachments'], (scope) => {
    registerPresent(scope, config.maxFiles, { ...snapshot, attachments: scope.attachments, read })
  })
}

interface SnapshotPreparation {
  directory: string
  maxTotalBytes: number
  attachments: AttachmentStore
  read: NonNullable<FileSystem['readBytesAtVersion']>
}

function registerPresent(ctx: Context, maxFiles: number, snapshot?: SnapshotPreparation): void {
  const fs = ctx.fs
  const pending = new WeakMap<ToolExecution, {
    session: Session
    turn: number
    files: PresentedFile[]
    snapshots?: FileAttachmentRef[]
  }>()
  ctx.tools.register(defineTool({
    name: 'present',
    description: 'Declare existing files as final deliverables for the user. '
      + 'Hosts may show presented files only after your turn ends, so call it once the files are final. '
      + 'If the user needs to review files earlier, such as before a tool call that waits for their answer, link them in your message instead. '
      + 'Use it when the user needs a separate file, especially Office documents, spreadsheets, and slide decks; '
      + 'prefer your final response when that suffices. '
      + (snapshot === undefined
        ? 'The user opens the current files; their contents are not copied.'
        : 'The host saves the declared version of each file from the configured delivery directory.'),
    parameters: {
      files: {
        type: 'array', required: true,
        // 4 is the recommended per-call count; `maxFiles` is the enforced ceiling above it.
        description: 'Usually the 1-2 most important deliverables; at most 4 per call.',
        items: {
          type: 'object', additionalProperties: false,
          properties: {
            path: { type: 'string', required: true, description: 'Path of an existing regular file. Relative paths use the Session working directory.' },
            description: { type: 'string', description: 'Brief description for the user.' },
          },
        },
      },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          turn: { type: 'integer', required: true },
          files: {
            type: 'array', required: true,
            items: {
              type: 'object', additionalProperties: false,
              properties: {
                path: { type: 'string', required: true },
                description: { type: 'string' },
              },
            },
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.files.map(file => `Presented ${file.path}`).join('\n') }],
    },
    async execute(args, exec) {
      if (exec.agent === undefined) throw new ToolContextUnavailableError('present requires an agent Session')
      const boundary = ctx.agents.turnBoundaryOf(exec.agent.session)
      if (boundary.openTurnStartSeq === null) throw new ToolContextUnavailableError('present requires an open turn')
      if (args.files.length === 0 || args.files.length > maxFiles) throw new ToolArgsError([`present accepts 1 to ${maxFiles} files`])
      const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
      const options = { cwd, signal: exec.signal }
      const sourceRoot = snapshot === undefined ? undefined : await fs.resolve(snapshot.directory, options)
      if (sourceRoot !== undefined && (await fs.stat(sourceRoot, exec.signal))?.type !== 'directory') {
        throw new ToolContextUnavailableError('present snapshot requires an existing publication directory')
      }
      const files: PresentedFile[] = []
      const snapshotInputs: { name: string; data: Uint8Array }[] = []
      let availableBytes = snapshot?.maxTotalBytes ?? 0
      for (const file of args.files) {
        if (file.path.trim().length === 0) throw new ToolArgsError(['present requires a non-empty file path'])
        const entry = await fs.lstat(file.path, { cwd }, exec.signal)
        if (entry !== undefined && entry.type !== 'file') throw new FsError(`Cannot present ${file.path}: not a regular file`, 'FS_NOT_REGULAR_FILE')
        const target = await fs.resolve(file.path, options)
        if (sourceRoot !== undefined && !fs.contains(sourceRoot, target)) {
          throw new FsError(`Cannot present ${file.path}: save the file inside the configured delivery directory`, 'FS_PERMISSION_DENIED')
        }
        const info = await fs.stat(target, exec.signal)
        if (info === undefined) throw new FsError(`Cannot present ${file.path}: file not found. Check the path, create the file if needed, and retry.`, 'FS_NOT_FOUND')
        if (info.type !== 'file') throw new FsError(`Cannot present ${file.path}: not a regular file`, 'FS_NOT_REGULAR_FILE')
        const path = fs.processPath(target)
        if (snapshot !== undefined) {
          if (entry?.version !== info.version) {
            throw new FsError(`Cannot present ${file.path}: the file changed during validation`, 'FS_STALE_VERSION')
          }
          const data = await snapshot.read(target, entry.version, exec.signal, availableBytes)
          availableBytes -= data.byteLength
          snapshotInputs.push({ name: basename(path), data })
        }
        files.push({ ...file, path })
      }
      const snapshots: FileAttachmentRef[] = []
      if (snapshot !== undefined) {
        for (const input of snapshotInputs) {
          exec.signal.throwIfAborted()
          snapshots.push(await snapshot.attachments.saveFile(input))
        }
      }
      exec.signal.throwIfAborted()
      pending.set(exec, {
        session: exec.agent.session, turn: boundary.lastTurn, files,
        ...(snapshot === undefined ? {} : { snapshots }),
      })
      return { turn: boundary.lastTurn, files }
    },
  }))
  ctx.on('tools/result', (exec, result) => {
    const delivery = pending.get(exec)
    pending.delete(exec)
    if (delivery === undefined || result.isError) return
    const { session, turn, files, snapshots } = delivery
    session.append('deliverables/presented', {
      turn, callId: exec.callId, files,
      ...(snapshots === undefined ? {} : { snapshots }),
    })
  })
}
