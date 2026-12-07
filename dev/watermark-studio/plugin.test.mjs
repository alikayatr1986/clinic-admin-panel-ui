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
