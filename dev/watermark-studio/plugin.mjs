import { spawn } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const worker = fileURLToPath(new URL('./pipeline.py', import.meta.url));
const credentialFile = fileURLToPath(new URL('../../.env.local', import.meta.url));
const allowedModels = new Set(['deepseek-v4.1-flash-1017', 'gpt-6-luna', 'claude-haiku-5.5']);

export async function isLocalAdministrator(apiBase, cookie, request = fetch) {
  try {
    const endpoint = new URL('/admin/api/session', apiBase);
    if (!['http:', 'https:'].includes(endpoint.protocol) ||
        !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname) ||
        endpoint.username || endpoint.password || !cookie) return false;
    const sessionCookie = cookie.split(';').map((part) => part.trim())
      .find((part) => part.startsWith('admin_session='));
    if (!sessionCookie) return false;
    const response = await request(endpoint, {
      headers: { Cookie: sessionCookie }, redirect: 'error', signal: AbortSignal.timeout(3000),
    });
    return response.ok && (await response.json()).data?.role === 'admin';
  } catch {
    return false;
  }
}


function studioChoice(query) {
  const id = query.get('connection_id');
  const revision = query.get('revision');
  const legacy = query.get('provider') === 'legacy';
  const model = query.get('model');
  if (legacy && id === null && revision === null && allowedModels.has(model)) return { model };
  if (query.has('provider') || model !== null || !id || !revision ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ||
      !/^[1-9]\d{0,18}$/.test(revision)) return null;
  return { id, revision };
}

function studioCookies(cookie = '') {
  return cookie.split(';').map(part => part.trim())
    .filter(part => /^(admin_session|admin_csrf)=/.test(part)).join('; ');
}

function bridgeEndpoint(apiBase, path = '') {
  const endpoint = new URL('/admin/api/studio/ai-providers' + path, apiBase);
  if (!['http:', 'https:'].includes(endpoint.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname) ||
      endpoint.username || endpoint.password) throw new Error('Invalid local bridge');
  return endpoint;
}

async function checkActiveConnection(apiBase, cookie, choice, signal) {
  const response = await fetch(bridgeEndpoint(apiBase), {
    headers: { Cookie: studioCookies(cookie) },
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
  });
  if (!response.ok) return false;
  const { data } = await response.json();
  return Array.isArray(data) && data.some(item => item.id === choice.id && String(item.revision) === choice.revision);
}

export async function translateStudioBatch(apiBase, choice, cookie, csrf, bridgeToken, batch, signal, request = fetch) {
  if (!Array.isArray(batch) || batch.length < 1 || batch.length > 5 ||
      !batch.every(cue => cue && typeof cue.id === 'string' && cue.id.length > 0 && cue.id.length <= 80 &&
        typeof cue.text === 'string' && cue.text.length > 0 && cue.text.length <= 1600)) {
    throw new Error('Invalid local cue batch');
  }
  const response = await request(bridgeEndpoint(apiBase, '/' + encodeURIComponent(choice.id) + '/translate'), {
    method: 'POST',
    headers: {
      Cookie: studioCookies(cookie),
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrf,
      'X-Expected-Revision': choice.revision,
      'X-Studio-Bridge-Token': bridgeToken,
    },
    body: JSON.stringify({ cues: batch.map(({ id, text }) => ({ id, text })) }),
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
  });
  if (!response.ok) throw new Error('The selected connection could not translate this job.');
  const { data } = await response.json();
  const expected = new Set(batch.map(cue => cue.id));
  if (!Array.isArray(data) || data.length !== batch.length ||
      !data.every(cue => cue && expected.delete(cue.id) && typeof cue.translation === 'string' &&
        cue.translation.length > 0 && cue.translation.length <= 3200)) {
    throw new Error('Invalid local translation reply');
  }
  return data.map(({ id, translation }) => ({ id, translation }));
}

export default function experimentalSubtitles(apiBase) {
  let busy = false;
  let jobs = 0;
  return {
    name: 'experimental-local-subtitles',
    apply: 'serve',
    configureServer({ middlewares }) {
      middlewares.use(async (req, res, next) => {
        if (req.url?.split('?')[0] !== '/admin/__experimental-subtitles') return next();
        const token = process.env.WATERMARK_EXPERIMENT_TOKEN;
        const supplied = req.headers['x-studio-token'];
        const host = req.headers.host ?? '';
        if (req.method !== 'POST' || process.env.VITE_WATERMARK_EXPERIMENT !== '1' || !token || token.length < 24 ||
            !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
            !/^(localhost|127\.0\.0\.1):\d+$/.test(host) ||
            req.headers.origin !== `http://${host}` ||
            typeof supplied !== 'string' || Buffer.byteLength(supplied) !== Buffer.byteLength(token) ||
            !timingSafeEqual(Buffer.from(supplied), Buffer.from(token))) {
          res.writeHead(403).end();
          return;
        }

        // Authenticate against the same local backend as the existing admin API.
        if (!(await isLocalAdministrator(apiBase, req.headers.cookie))) {
          res.writeHead(403).end();
          return;
        }

        if (req.destroyed || res.destroyed) return;
        const query = new URL(req.url, 'http://localhost').searchParams;
        const choice = studioChoice(query);
        const bridgeToken = process.env.WATERMARK_PROVIDER_BRIDGE_TOKEN;
        const csrf = req.headers['x-csrf-token'];
        const translateOnly = query.get('mode') === 'cue';
        const weights = query.get('asr') === 'large'
          ? process.env.WATERMARK_WHISPER_LARGE : process.env.WATERMARK_WHISPER_TURBO;
        const whisper = process.env.WATERMARK_WHISPER_CLI;
        if (req.headers['x-studio-consent'] !== '1' || !choice ||
            (choice.id && (!bridgeToken || bridgeToken.length < 24 || typeof csrf !== 'string' || !csrf))) {
          res.writeHead(403).end();
          return;
        }
        if (busy || jobs >= 8 || !whisper || !weights) {
          res.writeHead(409).end();
          return;
        }

        busy = true;
        let dir;
        let child;
        let cancelAt;
        let exitAt;
        let deadline;
        let workerStage;
        let workerReason;
        const cancelled = new AbortController();
        const stop = () => {
          cancelled.abort();
          if (child?.pid && child.exitCode === null && child.signalCode === null) {
            cancelAt ??= performance.now();
            try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already stopped */ }
          }
        };
        res.once('close', stop);
        const emit = (event) => {
          if (!res.destroyed) res.write(JSON.stringify(event) + '\n');
        };
        const keepAlive = setInterval(() => emit({ heartbeat: true }), 8000);
        try {
          if (choice.id && !(await checkActiveConnection(apiBase, req.headers.cookie, choice, cancelled.signal))) {
            res.writeHead(409).end();
            return;
          }
          if (res.destroyed) return;
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' });
          emit({ stage: translateOnly ? 'Reading selected cue' : 'Reading video locally' });
          dir = await mkdtemp(join(tmpdir(), 'studio-subtitles-'));
          const video = join(dir, 'input');
          let bytes = 0;
          await pipeline(req, new Transform({
            transform(chunk, _encoding, done) {
              bytes += chunk.length;
              done(bytes > (translateOnly ? 8192 : 250 * 1024 ** 2) ? new Error('Video exceeds 250 MiB') : null, chunk);
            },
          }), createWriteStream(video, { mode: 0o600 }));
          if (res.destroyed) return;
          // One budget envelope per explicitly launched development session.
          jobs += 1;
          const args = [worker, video, dir, whisper, weights, choice.id ? dir : credentialFile, '--model', choice.model ?? 'saved'];
          if (choice.id) args.push('--provider', 'studio-bridge');
          if (translateOnly) args.push('--translate-only');
          const env = { ...process.env };
          delete env.WATERMARK_PROVIDER_BRIDGE_TOKEN;
          delete env.WATERMARK_EXPERIMENT_TOKEN;
          // Saved-provider recognition gets no inherited provider credentials.
          if (choice.id) {
            for (const name of Object.keys(env)) {
              if (/(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i.test(name)) delete env[name];
            }
          }
          child = spawn('python3', args,
            { detached: true, env, stdio: [choice.id ? 'pipe' : 'ignore', 'pipe', 'ignore'] });
          child.stdin?.on('error', stop);
          const exited = new Promise((resolve, reject) => {
            child.once('error', reject);
            child.once('close', (code) => {
              exitAt = performance.now();
              if (code === 0) resolve();
              else reject(new Error('Worker failed'));
            });
          });
          // Output reading and the worker exit progress independently.
          void exited.catch(() => {});
          deadline = setTimeout(stop, 12 * 60 * 1000);
          let batches = 0;
          for await (const stage of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
            if (choice.id && stage.startsWith('{')) {
              try {
                if (++batches > 12 || Buffer.byteLength(stage) > 64 * 1024) throw new Error('Bridge budget reached');
                const { studio_translate: batch } = JSON.parse(stage);
                const translations = await translateStudioBatch(
                  apiBase, choice, req.headers.cookie, csrf, bridgeToken, batch?.cues, cancelled.signal);
                child.stdin.write(JSON.stringify({ translations }) + '\n');
              } catch {
                workerReason = 'The selected connection changed or could not translate this job. Refresh provider choices and try again.';
                child.stdin.write(JSON.stringify({ error: 'Translation unavailable' }) + '\n');
              }
            } else if (stage.startsWith('STUDIO_FAILURE: ')) {
              workerReason = stage.slice('STUDIO_FAILURE: '.length);
            } else {
              workerStage = stage;
              emit({ stage });
            }
          }
          await exited;
          if (choice.id && !(await checkActiveConnection(apiBase, req.headers.cookie, choice, cancelled.signal))) {
            workerReason = 'The selected connection changed. Refresh provider choices and try again.';
            throw new Error('Connection no longer active');
          }
          const cues = JSON.parse(await readFile(join(dir, 'bilingual-review.json'), 'utf8'));
          const metrics = translateOnly ? undefined : JSON.parse(await readFile(join(dir, 'processing-metrics.json'), 'utf8'));
          emit({ cues, metrics });
        } catch {
          const message = 'Subtitle generation stopped.';
          if (!res.headersSent) res.writeHead(409);
          else emit({ error: [message, workerStage && `Last stage: ${workerStage}.`,
            workerReason || 'Check local model paths, video format, and provider access.'].filter(Boolean).join(' ') });
        } finally {
          clearInterval(keepAlive);
          clearTimeout(deadline);
          try {
            if (dir) await rm(dir, { recursive: true, force: true });
            if (cancelAt !== undefined && exitAt !== undefined) {
              console.info(JSON.stringify({
                event: 'subtitle-worker-cancelled',
                workerExitMs: Math.round(exitAt - cancelAt),
                cleanupMs: Math.round(performance.now() - cancelAt),
              }));
            }
          } finally {
            busy = false;
            res.end();
          }
        }
      });
    },
  };
}
