// -----------------------------------------------------------------------------
// The integration end to end against the SDK's fake Gladys and simulated
// Duets: devices, states, connection status, scene events, commands, the
// connection test, and the container's own reading loop.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeDuet, PASSWORD, settle, until } from './helpers/fakeDuet.js';
import { createWorld, created, deviceId, featureId } from './helpers/world.js';

const last = (world, key, slot = 1) => world.gladys.fake.lastState(featureId(key, slot));
const lastText = (world, key, slot = 1) =>
  world.gladys.fake.states.findLast((s) => s.device_feature_external_id === featureId(key, slot))
    ?.text;

test('the container reads the printer by itself: no Gladys poll needed', async (t) => {
  const world = await createWorld();
  t.after(world.stop);
  const [printer] = world.servers;
  const [device] = world.gladys.fake.discoveredDevices;
  assert.equal(device.should_poll, false);
  assert.equal(device.poll_frequency, undefined);
  await until(() => last(world, 'tool0_temperature') === 22);
  printer.setHeater(1, { current: 205.4, active: 210, state: 'active' });
  await until(() => last(world, 'tool0_temperature') === 205);
  assert.equal(last(world, 'tool0_target'), 210);
  assert.equal(lastText(world, 'state'), 'Au repos');
  // onPoll still answers (a Gladys that polls anyway).
  assert.deepEqual(await world.gladys.fake.poll(created(world.gladys)), { success: true });
});

test('a print in progress, then the device added: every state sent again', async (t) => {
  const world = await createWorld();
  t.after(world.stop);
  const [printer] = world.servers;
  printer.setPrinting({ file: '0:/gcodes/clip.gcode', position: 500_000, layer: 20 });
  await until(() => last(world, 'progress') === 50);
  assert.equal(lastText(world, 'file'), 'clip.gcode');
  assert.equal(last(world, 'layer'), 20);
  assert.equal(last(world, 'time_left'), 30);
  assert.equal(last(world, 'time_elapsed'), 10);
  const before = world.gladys.fake.states.length;
  await world.gladys.fake.deviceCreated(created(world.gladys));
  const sent = world.gladys.fake.states.slice(before).map((s) => s.device_feature_external_id);
  for (const feature of world.gladys.fake.discoveredDevices[0].features) {
    if (feature.category !== 'button') {
      assert.ok(sent.includes(feature.external_id), `${feature.external_id} sent again`);
    }
  }
  assert.ok(world.gladys.fake.widgetRefreshes.length > 0);
});

test('scene events: started, paused, cancelled, done, emergency stop, heater fault', async (t) => {
  const world = await createWorld();
  t.after(world.stop);
  const [printer] = world.servers;
  const events = () => world.gladys.fake.sceneEvents;
  const step = async (change, key) => {
    const count = events().filter((e) => e.key === key).length;
    change();
    await until(() => events().filter((e) => e.key === key).length > count);
    return events().findLast((e) => e.key === key).data;
  };
  const started = await step(() => printer.setPrinting(), 'print_started');
  assert.equal(started.file, 'benchy.gcode');
  assert.equal(started.printer, 'Voron Mini');
  assert.equal(started.device, deviceId(1));
  const paused = await step(() => printer.setStatus('paused'), 'print_paused');
  assert.equal(paused.duration, '10 min');
  const cancelled = await step(() => printer.endPrint({ cancelled: true }), 'print_failed');
  assert.equal(cancelled.reason, 'cancelled');
  assert.equal(cancelled.file, 'benchy.gcode');
  await step(
    () => printer.setPrinting({ file: '0:/gcodes/b.gcode', duration: 3900 }),
    'print_started',
  );
  const done = await step(() => printer.endPrint(), 'print_done');
  assert.deepEqual(
    { file: done.file, duration: done.duration, minutes: done.duration_minutes },
    { file: 'b.gcode', duration: '1 h 05 min', minutes: 65 },
  );
  await step(() => printer.setPrinting(), 'print_started');
  const halted = await step(() => printer.setStatus('halted'), 'printer_error');
  assert.equal(halted.reason, 'emergency_stop');
  assert.equal(halted.message, "Arrêt d'urgence");
  assert.equal(events().findLast((e) => e.key === 'print_failed').data.reason, 'aborted');
  const fault = await step(() => printer.setHeater(0, { state: 'fault' }), 'printer_error');
  assert.equal(fault.reason, 'heater_fault');
  assert.equal(fault.message, 'Défaut de chauffe : Plateau');
});

test('a print that ended while the printer was unreachable still fires', async (t) => {
  const world = await createWorld();
  t.after(world.stop);
  const [printer] = world.servers;
  printer.setPrinting();
  await until(() => world.gladys.fake.sceneEvents.some((e) => e.key === 'print_started'));
  printer.down = true;
  await until(() => world.hub.printers.get(1).link.snapshot.state === 'unreachable');
  printer.endPrint();
  printer.down = false;
  await until(() => world.gladys.fake.sceneEvents.some((e) => e.key === 'print_done'));
});

test('one failed read is tolerated; two make the printer unreachable', async (t) => {
  const world = await createWorld({ timings: { interval: 40, retryInterval: 40, tolerance: 2 } });
  t.after(world.stop);
  const [printer] = world.servers;
  const link = world.hub.printers.get(1).link;
  await until(() => link.connected);
  printer.busyAnswers = 1;
  await until(() => printer.busyAnswers === 0);
  await settle(100);
  assert.equal(link.snapshot.state, 'idle');
  assert.ok(!world.gladys.fake.states.some((s) => s.text === 'Imprimante injoignable'));
  printer.down = true;
  await until(() => link.snapshot.state === 'unreachable');
  assert.equal(lastText(world, 'state'), 'Imprimante injoignable');
  await until(() => world.gladys.fake.connectionStatus?.connected === false);
  assert.match(world.gladys.fake.connectionStatus.message.fr, /la Duet ne répond pas/);
  printer.down = false;
  await until(() => world.gladys.fake.connectionStatus?.connected === true);
});

test('connection status: wrong password, not a Duet, invalid address, nothing configured', async (t) => {
  const wrong = new FakeDuet({ password: 'other' });
  const notDuet = new FakeDuet();
  notDuet.notDuet = true;
  const world = await createWorld({
    printers: [wrong, notDuet],
    config: { url_1: '', url_2: 'ftp://nope', password_1: PASSWORD },
  });
  t.after(world.stop);
  await world.gladys.fake.configUpdated({
    url_1: wrong.url,
    password_1: PASSWORD,
    url_2: 'ftp://nope',
    url_3: notDuet.url,
  });
  await until(() => {
    const status = world.gladys.fake.connectionStatus;
    return status && /3/.test(status.message?.en ?? '') && /1:/.test(status.message.en);
  });
  const { connected, message } = world.gladys.fake.connectionStatus;
  assert.equal(connected, false);
  assert.equal(
    message.en,
    'Printer 2: invalid address. Printer 1: password refused by the Duet. Printer 3: no Duet with RepRapFirmware 3 at this address.',
  );
  assert.equal(lastText(world, 'state'), undefined, 'no device before a first answer');
  assert.deepEqual(world.gladys.fake.discoveredDevices, []);

  await world.gladys.fake.configUpdated({});
  await until(() => /Enter the address/.test(world.gladys.fake.connectionStatus.message?.en));
});

test('test the connection: green report when all answer, red when one fails', async (t) => {
  const world = await createWorld();
  t.after(world.stop);
  const ok = await world.gladys.fake.action('test_connection', {});
  assert.equal(ok.success, true, ok.error);
  assert.match(
    ok.data.message.fr,
    /Imprimante 1 : Voron Mini, Duet 3 Mini 5\+ WiFi, RepRapFirmware 3\.5\.4 \(autonome\), Au repos\./,
  );
  world.servers[0].password = 'changed';
  world.hub.printers.get(1).link.client.connected = false;
  const failed = await world.gladys.fake.action('test_connection', {});
  assert.equal(failed.success, false);
  assert.equal(failed.error.fr, 'Imprimante 1 : mot de passe refusé par la Duet.');

  await world.gladys.fake.configUpdated({});
  const none = await world.gladys.fake.action('test_connection', {});
  assert.equal(none.success, false);
  assert.equal(none.error.fr, 'Aucune imprimante configurée.');
});

test('commands: off by default, refused in red with a reason, sent as G-codes once allowed', async (t) => {
  const printer = new FakeDuet();
  const world = await createWorld({
    printers: [printer],
    config: { url_1: (await printer.start()).url, password_1: PASSWORD },
  });
  t.after(world.stop);
  const device = created(world.gladys);
  const pause = device.features.find((f) => f.external_id === featureId('pause'));
  assert.equal(pause, undefined, 'no button while commands are off');
  printer.setPrinting();
  await until(() => world.hub.printers.get(1).link.snapshot.state === 'printing');
  const off = await world.gladys.fake.sceneAction('control_print', {
    device: deviceId(1),
    command: 'pause',
  });
  assert.equal(off.success, false);
  assert.match(off.error.fr, /Les commandes sont désactivées/);
  assert.deepEqual(printer.codes, []);

  await world.gladys.fake.configUpdated({
    url_1: printer.url,
    password_1: PASSWORD,
    allow_control: true,
  });
  await until(() =>
    world.gladys.fake.discoveredDevices[0].features.some(
      (f) => f.external_id === featureId('pause'),
    ),
  );
  const withButtons = created(world.gladys);
  const button = withButtons.features.find((f) => f.external_id === featureId('pause'));
  assert.deepEqual(await world.gladys.fake.setValue(withButtons, button, 1), { success: true });
  assert.deepEqual(printer.codes, ['M25']);
  await until(() => world.hub.printers.get(1).link.snapshot.state === 'paused');

  const again = await world.gladys.fake.setValue(withButtons, button, 1);
  assert.equal(again.success, false);
  assert.equal(again.error.fr, "L'impression est déjà en pause.");
  const resume = withButtons.features.find((f) => f.external_id === featureId('resume'));
  assert.equal((await world.gladys.fake.setValue(withButtons, resume, 1)).success, true);
  assert.deepEqual(printer.codes, ['M25', 'M24']);
  await until(() => world.hub.printers.get(1).link.snapshot.state === 'printing');

  // Cancelling a print that is not paused: the firmware would refuse it.
  const cancel = await world.gladys.fake.sceneAction('control_print', {
    device: deviceId(1),
    command: 'cancel',
  });
  assert.equal(cancel.success, false);
  assert.match(cancel.error.fr, /Mettez d'abord l'impression en pause/);
  assert.deepEqual(printer.codes, ['M25', 'M24']);
  const state = world.gladys.fake.discoveredDevices[0].features.find(
    (f) => f.external_id === featureId('state'),
  );
  assert.deepEqual(
    (await world.gladys.fake.setValue(withButtons, state, 1)).success,
    false,
    'a read-only feature cannot be set',
  );
});

test('SBC mode end to end: commands through /machine/code', async (t) => {
  const printer = new FakeDuet({ mode: 'sbc' });
  const world = await createWorld({ printers: [printer] });
  t.after(world.stop);
  await until(() => last(world, 'progress') === 40);
  assert.equal(last(world, 'chamber_temperature'), 51);
  assert.equal(last(world, 'tool1_target'), 180);
  const ack = await world.gladys.fake.sceneAction('control_print', {
    device: deviceId(1),
    command: 'pause',
  });
  assert.deepEqual(ack.data.outputs, { applied: true });
  assert.deepEqual(printer.codes, ['M25']);
  await until(() => world.hub.printers.get(1).link.snapshot.state === 'paused');
  const cancel = await world.gladys.fake.sceneAction('control_print', {
    device: deviceId(1),
    command: 'cancel',
  });
  assert.equal(cancel.success, true);
  assert.deepEqual(printer.codes, ['M25', 'M0']);
  await until(() =>
    world.gladys.fake.sceneEvents.some(
      (e) => e.key === 'print_failed' && e.data.reason === 'cancelled',
    ),
  );
  // Nothing left to pause: not applied, not an error.
  const nothing = await world.gladys.fake.sceneAction('control_print', {
    device: deviceId(1),
    command: 'pause',
  });
  assert.deepEqual(nothing.data.outputs, { applied: false });
});

test('get_status: a sentence and the values, in the configured language', async (t) => {
  const world = await createWorld();
  t.after(world.stop);
  const [printer] = world.servers;
  printer.setPrinting({ position: 370_000, left: 3900 });
  await until(() => world.hub.printers.get(1).link.snapshot.state === 'printing');
  const ack = await world.gladys.fake.sceneAction('get_status', { device: deviceId(1) });
  assert.deepEqual(ack.data.outputs, {
    state: 'printing',
    state_label: 'Impression',
    sentence: 'Voron Mini : Impression, benchy.gcode, 37 %, encore 1 h 05 min.',
    file: 'benchy.gcode',
    progress: 37,
    time_left_minutes: 65,
  });
  const unknown = await world.gladys.fake.sceneAction('get_status', { device: 'nope' });
  assert.equal(unknown.success, false);
  assert.equal(unknown.error.fr, "Cette imprimante n'est plus configurée dans l'intégration.");
});

test('a restart while the printer is off still publishes its device', async (t) => {
  const first = await createWorld();
  const dataDir = first.dataDir;
  await first.stop();
  const printer = new FakeDuet();
  await printer.start();
  printer.down = true;
  const world = await createWorld({
    printers: [printer],
    dataDir,
    config: { url_1: printer.url, password_1: PASSWORD },
  });
  t.after(world.stop);
  const [device] = world.gladys.fake.discoveredDevices;
  assert.equal(device.name, 'Voron Mini');
  assert.ok(device.features.some((f) => f.external_id === featureId('tool0_temperature')));
});

test('stopping frees the Duet session', async (t) => {
  const world = await createWorld();
  const [printer] = world.servers;
  await until(() => printer.sessions.size === 1);
  await world.app.stop();
  assert.equal(printer.sessions.size, 0);
  t.after(() => printer.stop());
});

test('a command reads a fresh state first, and fails when the printer does not follow', async (t) => {
  const world = await createWorld({
    timings: { interval: 60_000, retryInterval: 60_000, confirmStep: 10, confirmAttempts: 20 },
  });
  t.after(world.stop);
  const [printer] = world.servers;
  const link = world.hub.printers.get(1).link;
  printer.setPrinting();
  await link.refresh();
  printer.setStatus('paused');
  await link.refresh();
  // Resumed from Duet Web Control: the integration has not read it yet.
  printer.setStatus('processing');
  assert.equal(link.snapshot.state, 'paused');
  const settings = { device: deviceId(1) };
  const cancel = await world.gladys.fake.widgetAction('printer', 'cancel', {}, { settings });
  assert.equal(cancel.success, false);
  assert.match(cancel.error.fr, /Mettez d'abord l'impression en pause/);
  assert.deepEqual(printer.codes, []);

  // Accepted by rr_gcode, refused by the firmware afterwards: red, not green.
  printer.ignoreCodes = true;
  const pause = await world.gladys.fake.widgetAction('printer', 'pause', {}, { settings });
  assert.equal(pause.success, false);
  assert.match(pause.error.fr, /Pause envoyée, pas encore visible/);
  assert.deepEqual(printer.codes, ['M25']);
});

test('a power loss during a print fires nothing; the print going on fires nothing either', async (t) => {
  const world = await createWorld();
  t.after(world.stop);
  const [printer] = world.servers;
  printer.setPrinting();
  await until(() => world.gladys.fake.sceneEvents.some((e) => e.key === 'print_started'));
  printer.setStatus('off');
  await until(() => world.hub.printers.get(1).link.snapshot.state === 'off');
  printer.setStatus('processing');
  await until(() => world.hub.printers.get(1).link.snapshot.state === 'printing');
  await settle(100);
  assert.deepEqual(
    world.gladys.fake.sceneEvents.map((e) => e.key),
    ['print_started'],
  );
});
