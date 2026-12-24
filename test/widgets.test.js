// -----------------------------------------------------------------------------
// The `printer` dashboard widget: content valid for the core in every state
// and language, linked features that exist, buttons only when commands are
// allowed and not hidden, and actions green on success, red on refusal.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { FakeDuet, PASSWORD, until } from './helpers/fakeDuet.js';
import { createWorld, deviceId } from './helpers/world.js';

const get = async (world, settings, language = 'en', units = 'metric') => {
  const ack = await world.gladys.fake.widgetGet('printer', { settings, language, units });
  assert.equal(ack.success, true, ack.error);
  return ack.data.content;
};

function assertLinkedFeatures(world, content) {
  const features = new Set(
    world.gladys.fake.discoveredDevices.flatMap((d) => d.features.map((f) => f.external_id)),
  );
  for (const component of content.components) {
    if (component.device_feature) {
      assert.ok(features.has(component.device_feature), `${component.device_feature} exists`);
    }
  }
}

const buttons = (content) =>
  content.components.filter((c) => c.type === 'button').map((c) => c.action.key);
const status = (content) =>
  Object.fromEntries(
    content.components.find((c) => c.type === 'status').items.map((i) => [i.label, i.value]),
  );
const stateOf = (world) => world.hub.printers.get(1).link.snapshot.state;

test('without a printer, or with an unknown one, the widget says what to do', async (t) => {
  const world = await createWorld();
  t.after(world.stop);
  for (const [settings, pattern] of [
    [{}, /Choose a Duet printer/],
    [{ device: deviceId(3) }, /not configured/],
  ]) {
    const content = await get(world, settings);
    assert.deepEqual(validateWidgetContent(content), []);
    assert.match(content.components[0].text, pattern);
  }
  assert.match((await get(world, {}, 'de')).components[0].text, /Wähle einen Duet-Drucker/);
});

test('every state renders within the budget, with the buttons that make sense', async (t) => {
  const world = await createWorld();
  t.after(world.stop);
  const [printer] = world.servers;
  const settings = { device: deviceId(1) };
  const cases = [
    ['idle', () => printer.setIdle(), []],
    ['printing', () => printer.setPrinting(), ['pause']],
    ['paused', () => printer.setStatus('paused'), ['resume', 'cancel']],
    ['pausing', () => printer.setStatus('pausing'), []],
    ['halted', () => printer.setStatus('halted'), []],
    ['unreachable', () => (printer.down = true), []],
  ];
  for (const [state, change, expected] of cases) {
    change();
    await until(() => stateOf(world) === state);
    for (const language of ['en', 'fr', 'de', 'es']) {
      const content = await get(world, settings, language);
      assert.deepEqual(validateWidgetContent(content), [], `${state} ${language}`);
      assert.ok(content.components.length <= 8);
      assert.ok(content.components.filter((c) => c.type === 'text').length <= 2);
      assertLinkedFeatures(world, content);
    }
    const content = await get(world, settings);
    assert.deepEqual(buttons(content), expected, state);
    const cancel = content.components.find((c) => c.action?.key === 'cancel');
    if (cancel) {
      assert.equal(cancel.action.confirm, true);
    }
  }
});

test('a print shows its file, layer, elapsed time, end time and targets', async (t) => {
  const world = await createWorld({ now: () => Date.UTC(2026, 11, 20, 14, 0) });
  t.after(world.stop);
  const [printer] = world.servers;
  printer.setPrinting({ layer: 12, layers: 48, duration: 600, left: 1800 });
  printer.setHeater(1, { current: 214, active: 215, state: 'active' });
  printer.setHeater(0, { current: 60, active: 60, state: 'active' });
  await until(() => world.hub.printers.get(1).link.snapshot.heaters.tool0?.target === 215);
  const content = await get(world, { device: deviceId(1) }, 'en', 'us');
  const items = status(content);
  assert.equal(items.State, 'Printing');
  assert.equal(items.File, 'benchy.gcode');
  assert.equal(items.Layer, '12 / 48');
  assert.equal(items.Elapsed, '10 min');
  assert.match(items['Ends at'], /\d{2}:\d{2}/);
  assert.equal(items.Targets, '419 °F / 140 °F');
  const tiles = content.components.filter((c) => c.type === 'value').map((c) => c.label);
  assert.deepEqual(tiles, ['Time left', 'Nozzle', 'Bed']);
  assert.equal(content.ttl_seconds, 30);
});

test('a message box of the printer shows in the widget', async (t) => {
  const world = await createWorld();
  t.after(world.stop);
  world.servers[0].setMessage('Insert <b>new filament</b>');
  await until(() => world.hub.printers.get(1).link.snapshot.message !== null);
  assert.equal(status(await get(world, { device: deviceId(1) })).Message, 'Insert new filament');
});

test('no buttons when commands are off, or hidden in the widget settings', async (t) => {
  const printer = new FakeDuet();
  await printer.start();
  printer.setPrinting();
  const world = await createWorld({
    printers: [printer],
    config: { url_1: printer.url, password_1: PASSWORD },
  });
  t.after(world.stop);
  await until(() => stateOf(world) === 'printing');
  assert.deepEqual(buttons(await get(world, { device: deviceId(1) })), []);
  await world.gladys.fake.configUpdated({
    url_1: printer.url,
    password_1: PASSWORD,
    allow_control: true,
  });
  assert.deepEqual(buttons(await get(world, { device: deviceId(1) })), ['pause']);
  assert.deepEqual(buttons(await get(world, { device: deviceId(1), show_buttons: false })), []);
});

test('two tools and a chamber: the first nozzle and the bed as tiles', async (t) => {
  const world = await createWorld({ printers: [new FakeDuet({ mode: 'sbc' })] });
  t.after(world.stop);
  await until(() => stateOf(world) === 'printing');
  const content = await get(world, { device: deviceId(1) }, 'fr');
  assert.deepEqual(validateWidgetContent(content), []);
  assertLinkedFeatures(world, content);
  const tiles = content.components.filter((c) => c.type === 'value').map((c) => c.label);
  assert.deepEqual(tiles, ['Restant', 'Buse', 'Plateau']);
  assert.equal(status(content).Consignes, '250 °C / 180 °C / 100 °C / 60 °C');
});

test('widget actions: green toast on success, red message on refusal', async (t) => {
  const world = await createWorld();
  t.after(world.stop);
  const [printer] = world.servers;
  const settings = { device: deviceId(1) };
  let ack = await world.gladys.fake.widgetAction('printer', 'pause', {}, { settings });
  assert.equal(ack.success, false);
  assert.equal(ack.error.fr, 'Aucune impression en cours.');
  printer.setPrinting();
  await until(() => stateOf(world) === 'printing');
  ack = await world.gladys.fake.widgetAction('printer', 'cancel', {}, { settings });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /Pause the print first/);
  ack = await world.gladys.fake.widgetAction('printer', 'pause', {}, { settings });
  assert.equal(ack.success, true, ack.error);
  assert.equal(ack.data.message.en, 'Pause requested.');
  await until(() => stateOf(world) === 'paused');
  ack = await world.gladys.fake.widgetAction('printer', 'cancel', {}, { settings });
  assert.equal(ack.data.message.de, 'Abbruch angefordert.');
  assert.deepEqual(printer.codes, ['M25', 'M0']);
  ack = await world.gladys.fake.widgetAction('printer', 'nope', {}, { settings });
  assert.equal(ack.success, false);
});
