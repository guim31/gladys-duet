// -----------------------------------------------------------------------------
// The HTTP client against the simulated Duet, in both modes: login, sessions,
// mode detection, the object model, codes, and the errors the rest of the
// integration acts upon. The password never shows in an error message.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { DuetClient, DuetError, MODEL_KEYS, mergeModel } from '../src/duet/client.js';
import { FakeDuet, PASSWORD, settle } from './helpers/fakeDuet.js';

async function duet(t, options) {
  const fake = new FakeDuet(options);
  await fake.start();
  t.after(() => fake.stop());
  return fake;
}

const client = (fake, password = PASSWORD) => new DuetClient({ baseUrl: fake.url, password });

async function rejects(promise, kind) {
  const err = await promise.then(
    () => assert.fail('should have failed'),
    (e) => e,
  );
  assert.ok(err instanceof DuetError, err.message);
  assert.equal(err.kind, kind, err.message);
  assert.doesNotMatch(err.message, new RegExp(PASSWORD));
  return err;
}

test('mergeModel completes objects key by key and arrays index by index', () => {
  const merged = mergeModel(
    { heat: { bedHeaters: [0], heaters: [{ current: 20, max: 120 }, null] }, job: { file: 1 } },
    { heat: { heaters: [{ current: 21 }, { current: 30 }] }, job: { duration: null } },
  );
  assert.deepEqual(merged, {
    heat: { bedHeaters: [0], heaters: [{ current: 21, max: 120 }, { current: 30 }] },
    job: { file: 1, duration: null },
  });
});

test('standalone: session key, the keys once, then the live answer only', async (t) => {
  const fake = await duet(t);
  const duetClient = client(fake);
  assert.equal(await duetClient.connect(), 'standalone');
  assert.ok(duetClient.sessionKey > 0);
  const model = await duetClient.readModel();
  assert.equal(model.state.status, 'idle');
  assert.equal(model.network.name, 'Voron Mini');
  assert.equal(model.heat.heaters[1].max, 285, 'non-live fields kept');
  const keysRead = () =>
    fake.requests.filter((r) => r.path === '/rr_model' && r.query.key).map((r) => r.query.key);
  assert.deepEqual(keysRead().sort(), [...MODEL_KEYS].sort());
  fake.setHeater(1, { current: 180.2 });
  fake.requests.splice(0);
  const next = await duetClient.readModel();
  assert.equal(next.heat.heaters[1].current, 180.2);
  assert.deepEqual(keysRead(), []);
  // Every request after the login carries the session key.
  assert.ok(fake.requests.every((r) => r.sessionKey === String(duetClient.sessionKey)));
  // A counter that moved: that key is read again.
  fake.setPrinting({ file: '0:/gcodes/part.gcode' });
  const printing = await duetClient.readModel();
  assert.deepEqual(keysRead(), ['job']);
  assert.equal(printing.job.file.fileName, '0:/gcodes/part.gcode');
  assert.equal(printing.state.status, 'processing');
});

test('standalone: wrong password, no session left, older firmware without session keys', async (t) => {
  const fake = await duet(t);
  await rejects(client(fake, 'wrong').connect(), 'unauthorized');
  fake.maxSessions = 0;
  await rejects(client(fake).connect(), 'sessions');

  const old = await duet(t, { sessionKeys: false });
  const oldClient = client(old);
  await oldClient.connect();
  assert.equal(oldClient.sessionKey, null);
  assert.equal((await oldClient.readModel()).state.status, 'idle');
  assert.ok(old.requests.every((r) => r.sessionKey === undefined));
});

test('a Duet without password accepts the empty one', async (t) => {
  const fake = await duet(t, { password: '' });
  const model = await client(fake, '').readModel();
  assert.equal(model.state.status, 'idle');
});

test('an expired session is opened again, once, without the caller noticing', async (t) => {
  const fake = await duet(t, { sessionTimeout: 30 });
  const duetClient = client(fake);
  await duetClient.readModel();
  await settle(60);
  const model = await duetClient.readModel();
  assert.equal(model.state.status, 'idle');
  assert.equal(fake.requests.filter((r) => r.path === '/rr_connect').length, 2);
  // The password changed on the Duet meanwhile: refused, not looped.
  await settle(60);
  fake.password = 'changed';
  await rejects(duetClient.readModel(), 'unauthorized');
});

test('a board short of buffers (501) is a transient error', async (t) => {
  const fake = await duet(t);
  const duetClient = client(fake);
  await duetClient.readModel();
  fake.busyAnswers = 1;
  await rejects(duetClient.readModel(), 'busy');
  assert.equal((await duetClient.readModel()).state.status, 'idle');
});

test('SBC: DSF emulating rr_connect is driven through its own API', async (t) => {
  const fake = await duet(t, { mode: 'sbc' });
  const duetClient = client(fake);
  assert.equal(await duetClient.connect(), 'sbc');
  assert.ok(duetClient.sessionKey);
  const model = await duetClient.readModel();
  assert.equal(model.state.status, 'processing');
  assert.equal(model.sbc.dsf.version, '3.5.4');
  assert.ok(fake.requests.some((r) => r.path === '/machine/status'));
  await rejects(client(fake, 'wrong').connect(), 'unauthorized');
});

test('SBC: an older DSF without rr_ emulation, and one without /machine/status', async (t) => {
  const fake = await duet(t, { mode: 'sbc', rrEmulation: false, statusPath: false });
  const duetClient = client(fake);
  assert.equal(await duetClient.connect(), 'sbc');
  assert.equal((await duetClient.readModel()).state.status, 'processing');
  assert.equal(duetClient.modelPath, '/machine/model');
});

test('codes: rr_gcode in standalone mode, POST /machine/code in SBC mode', async (t) => {
  const standalone = await duet(t);
  standalone.setPrinting();
  await client(standalone).sendCode('M25');
  assert.deepEqual(standalone.codes, ['M25']);
  assert.equal(standalone.model.state.status, 'paused');

  const sbc = await duet(t, { mode: 'sbc' });
  await client(sbc).sendCode('M25');
  assert.deepEqual(sbc.codes, ['M25']);
  const request = sbc.requests.find((r) => r.path === '/machine/code');
  assert.equal(request.method, 'POST');
  assert.equal(request.query.async, 'true');
});

test('not a Duet, nothing listening, a closed session', async (t) => {
  const other = await duet(t);
  other.notDuet = true;
  await rejects(client(other).connect(), 'not_duet');

  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  await rejects(
    new DuetClient({ baseUrl: `http://127.0.0.1:${port}`, password: PASSWORD }).connect(),
    'unreachable',
  );

  const fake = await duet(t);
  const duetClient = client(fake);
  await duetClient.connect();
  await duetClient.disconnect();
  assert.equal(fake.sessions.size, 0);
  assert.ok(fake.requests.some((r) => r.path === '/rr_disconnect'));
});
