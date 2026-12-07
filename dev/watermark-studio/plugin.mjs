import { spawn } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const worker = fileURLToPath(new URL('./pipeline.py', import.meta.url));
const credentialFile = fileURLToPath(new URL('../../.env.local', import.meta.url));
const allowedModels = new Set(['deepseek-v4.1-flash-1017', 'gpt-6-luna']);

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
        const model = query.get('model');
        const translateOnly = query.get('mode') === 'cue';
        const weights = query.get('asr') === 'large'
          ? process.env.WATERMARK_WHISPER_LARGE : process.env.WATERMARK_WHISPER_TURBO;
        const whisper = process.env.WATERMARK_WHISPER_CLI;
        if (busy || jobs >= 8 || !whisper || !weights || !allowedModels.has(model)) {
          res.writeHead(409).end();
          return;
        }

        busy = true;
        let dir;
        let child;
        let cancelAt;
        let exitAt;
        let deadline;
        const stop = () => {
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
          const args = [worker, video, dir, whisper, weights, credentialFile, '--model', model];
          if (translateOnly) args.push('--translate-only');
          child = spawn('python3', args,
            { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
          let buffer = '';
          child.stdout.setEncoding('utf8');
          child.stdout.on('data', (data) => {
            buffer += data;
            const lines = buffer.split('\n');
            buffer = lines.pop();
            for (const stage of lines) emit({ stage });
          });
          deadline = setTimeout(stop, 12 * 60 * 1000);
          await new Promise((resolve, reject) => {
            child.once('error', reject);
            child.once('close', (code) => {
              exitAt = performance.now();
              if (code === 0) resolve();
              else reject(new Error('Worker failed'));
            });
          });
          const cues = JSON.parse(await readFile(join(dir, 'bilingual-review.json'), 'utf8'));
          const metrics = translateOnly ? undefined : JSON.parse(await readFile(join(dir, 'processing-metrics.json'), 'utf8'));
          emit({ cues, metrics });
        } catch {
          emit({ error: 'Subtitle generation stopped. Check local model paths, video format, and provider access.' });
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
