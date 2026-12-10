import test from 'node:test';
import assert from 'node:assert/strict';
import { isLocalAdministrator } from './plugin.mjs';

test('requires a local administrator session and forwards only the admin cookie', async () => {
  const request = async (target, options) => {
    assert.equal(target.href, 'http://127.0.0.1:8080/admin/api/session');
    assert.equal(options.headers.Cookie, 'admin_session=example');
    assert.equal(options.redirect, 'error');
    return Response.json({ data: { role: 'admin' } });
  };
  assert.equal(await isLocalAdministrator('http://127.0.0.1:8080', 'other=abc; admin_session=example', request), true);
  assert.equal(await isLocalAdministrator('https://example.com', 'admin_session=example', request), false);
  assert.equal(await isLocalAdministrator('http://localhost', 'other=abc', request), false);
  assert.equal(await isLocalAdministrator('http://localhost', 'admin_session=example',
    async () => Response.json({ data: { role: 'staff' } })), false);
  assert.equal(await isLocalAdministrator('http://localhost', 'admin_session=example',
    async () => { throw new Error('timeout'); }), false);
});

test('uses only the local bridge with the selected id, revision, and cue text', async () => {
  const { translateStudioBatch } = await import('./plugin.mjs');
  const controller = new AbortController();
  const choice = { id: 'f1e3ef81-54b0-4518-b748-fc7badb4d89d', revision: '12' };
  const expected = [{ id: 'cue-1', translation: 'Welcome.' }];
  const result = await translateStudioBatch(
    'http://127.0.0.1:8080', choice, 'other=x; admin_session=one; admin_csrf=two',
    'two', 'bridge-fixture', [{ id: 'cue-1', text: 'Hoş geldiniz.', start_ms: 100 }], controller.signal,
    async (target, options) => {
      assert.equal(target.href, 'http://127.0.0.1:8080/admin/api/studio/ai-providers/' + choice.id + '/translate');
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.Cookie, 'admin_session=one; admin_csrf=two');
      assert.equal(options.headers['X-CSRF-Token'], 'two');
      assert.equal(options.headers['X-Studio-Bridge-Token'], 'bridge-fixture');
      assert.equal(options.headers['X-Expected-Revision'], '12');
      assert.deepEqual(JSON.parse(options.body), { cues: [{ id: 'cue-1', text: 'Hoş geldiniz.' }] });
      controller.abort();
      assert.equal(options.signal.aborted, true);
      return Response.json({ data: expected });
    },
  );
  assert.deepEqual(result, expected);
});

test('never sends malformed batches or trusts unexpected cue ids', async () => {
  const { translateStudioBatch } = await import('./plugin.mjs');
  const args = ['http://localhost', { id: 'fixture', revision: '1' }, '', 'csrf', 'bridge'];
  const signal = new AbortController().signal;
  let attempted = false;
  const request = async () => {
    attempted = true;
    return Response.json({ data: [{ id: 'wrong', translation: 'Unexpected.' }] });
  };
  await assert.rejects(translateStudioBatch(...args, [], signal, request), /Invalid local cue batch/);
  assert.equal(attempted, false);
  await assert.rejects(translateStudioBatch(...args, [{ id: 'cue-1', text: 'Örnek.' }], signal, request),
    /Invalid local translation reply/);
});
