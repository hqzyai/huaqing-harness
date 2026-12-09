import { realpath } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';

const images = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const audio = { '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.webm': 'audio/webm' };
const maxBytes = 10 * 1024 * 1024;

function inside(root, path) {
  const subpath = relative(root, path);
  return subpath !== '..' && !subpath.startsWith('..' + sep) && !isAbsolute(subpath);
}

/** Register local-file tools authenticated by the Runtime's gateway credential. */
export function registerRecognition(ctx, {
  workspace = process.cwd(), request = fetch, only, resolveOptions,
}) {
  const send = async (key, url, signal, body, json = false) => {
    const response = await request(url, {
      ...(body === undefined ? {} : { method: 'POST', body }),
      headers: { Authorization: 'Bearer ' + key, ...(json ? { 'Content-Type': 'application/json' } : {}) },
      redirect: 'error',
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('Recognition service returned HTTP ' + response.status);
    }
    return response.json();
  };

  for (const [kind, description] of [
    ['ocr', 'Extract and return text from an image or supported PDF in the current workspace.'],
    ['asr', 'Transcribe and return text from an audio recording in the current workspace.'],
  ]) {
    if (only !== kind) continue;
    ctx.effect(() => ctx.tools.register({
      name: 'agentos_' + kind,
      description,
      parameters: {
        type: 'object', additionalProperties: false, required: ['file_path'],
        properties: {
          file_path: { type: 'string', description: 'Local input file in the Harness workspace.' },
          model: { type: 'string', description: 'Optional service model ID to use; omit to use the configured default.' },
        },
      },
      output: { schema: { type: 'string' }, render: (_args, text) => [{ type: 'text', text }] },
      async execute(args, exec) {
        if (typeof args?.file_path !== 'string' || !args.file_path.trim()
          || (args.model !== undefined && (typeof args.model !== 'string' || !args.model.trim()))) {
          throw new Error('Provide a workspace file path and, optionally, a model group ID');
        }
        if (exec.environment !== undefined) throw new Error('Recognition requires a local Runtime file');
        const signal = AbortSignal.any([exec.signal, AbortSignal.timeout(120000)]);
        const root = await realpath(workspace);
        const cwd = exec.agent === undefined ? root : await ctx.workingDirectory.ensure(exec.agent, signal);
        const candidate = resolve(cwd, args.file_path);
        if (!inside(root, candidate)) throw new Error('Recognition requires a file inside the Runtime workspace');
        const path = await realpath(candidate);
        if (!inside(root, path)) throw new Error('Recognition requires a file inside the Runtime workspace');
        const suffix = extname(path).toLowerCase();
        const mime = kind === 'ocr' ? images[suffix] ?? (suffix === '.pdf' ? 'application/pdf' : undefined) : audio[suffix];
        if (!mime) throw new Error('Unsupported recognition input format');
        const target = await ctx.fs.resolve(path, { signal });
        if ((await ctx.fs.stat(target, signal))?.type !== 'file') throw new Error('Recognition requires a regular file');
        const bytes = await ctx.fs.readBytes(target, signal, maxBytes);
        if (bytes.length === 0) throw new Error('Recognition input is empty');

        const { base, key, defaultModel, ocrMode } = await resolveOptions();
        const model = args.model ?? defaultModel;
        let native = kind === 'ocr' && ocrMode === 'native';
        if (kind === 'ocr' && ocrMode === 'gateway') {
          const result = await send(key, base.replace(/\/v1$/, '') + '/model/info', signal);
          const modes = new Set(result.data?.filter(row => row.model_name === model)
            .map(row => row.model_info?.mode));
          native = modes.size === 1 && modes.has('ocr');
          if (!native && !(modes.size === 1 && modes.has('chat'))) {
            throw new Error('The gateway must declare the model group as OCR or chat');
          }
        }

        let text;
        if (kind === 'ocr' && !native) {
          if (suffix === '.pdf') throw new Error('PDF input requires a dedicated OCR model group');
          const url = `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
          const result = await send(key, base + '/chat/completions', signal, JSON.stringify({
            model, messages: [{ role: 'user', content: [
              { type: 'text', text: 'Transcribe the visible text verbatim. Return only the transcription.' },
              { type: 'image_url', image_url: { url } },
            ] }],
          }), true);
          text = result.choices?.[0]?.message?.content;
        } else {
          const form = new FormData();
          form.set('model', model);
          form.set('file', new Blob([bytes], { type: mime }), 'input' + suffix);
          const result = await send(key, base + (native ? '/ocr' : '/audio/transcriptions'), signal, form);
          text = native ? result.pages?.map(page => page.markdown).filter(value => typeof value === 'string').join('\n\n') : result.text;
        }
        if (typeof text !== 'string' || !text.trim()) throw new Error('Recognition service returned no recognized text');
        return text;
      },
    }), 'AgentOS recognition: ' + kind);
  }
}
