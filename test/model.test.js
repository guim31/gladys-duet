// -----------------------------------------------------------------------------
// Object model -> snapshot, capabilities, and the print events, on the
// fixtures of both modes (test/fixtures/duet/README.md).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STATES,
  baseName,
  emptySnapshot,
  printEvents,
  readCapabilities,
  readIdentity,
  readModel,
} from '../src/duet/model.js';
import { fixture } from './helpers/fakeDuet.js';

const standalone = () => fixture('model-mini5-standalone');
const sbc = () => fixture('model-6hc-sbc');

test('an idle standalone Duet 3 Mini: one nozzle, a bed, no job', () => {
  const model = standalone();
  const snapshot = readModel(model);
  assert.equal(snapshot.state, 'idle');
  assert.deepEqual(snapshot.heaters, {
    tool0: { actual: 22.04, target: 0 },
    bed: { actual: 21.37, target: 0 },
  });
  assert.equal(snapshot.progress, null);
  assert.equal(snapshot.file, null);
  assert.deepEqual(snapshot.faults, []);
  assert.deepEqual(readCapabilities(model), {
    name: 'Voron Mini',
    tools: [0],
    bed: true,
    chamber: false,
  });
  assert.deepEqual(readIdentity(model), {
    name: 'Voron Mini',
    board: 'Duet 3 Mini 5+ WiFi',
    firmware: '3.5.4',
    dsf: null,
  });
});

test('a Duet 3 on SBC printing: two tools (one in standby), bed, chamber, progress, layer', () => {
  const model = sbc();
  const snapshot = readModel(model);
  assert.equal(snapshot.state, 'printing');
  assert.equal(snapshot.file, 'enclosure_clip_ABS.gcode');
  assert.equal(snapshot.progress, 40);
  assert.equal(snapshot.printTime, 4321);
  assert.equal(snapshot.timeLeft, 5590, 'the slicer estimate first');
  assert.equal(snapshot.layer, 64);
  assert.equal(snapshot.layers, 162);
  assert.deepEqual(snapshot.heaters, {
    tool0: { actual: 249.6, target: 250 },
    tool1: { actual: 180.4, target: 180 },
    bed: { actual: 99.8, target: 100 },
    chamber: { actual: 51.3, target: 60 },
  });
  assert.equal(snapshot.lastCancelled, false);
  assert.deepEqual(readCapabilities(model), {
    name: 'IDEX Workshop',
    tools: [0, 1],
    bed: true,
    chamber: true,
  });
  assert.equal(readIdentity(model).dsf, '3.5.4');
});

test('every firmware status maps to a state of ours; unknown ones are busy', () => {
  const statuses = {
    idle: 'idle',
    busy: 'busy',
    changingTool: 'busy',
    starting: 'busy',
    updating: 'busy',
    off: 'off',
    halted: 'halted',
    processing: 'printing',
    pausing: 'pausing',
    paused: 'paused',
    resuming: 'resuming',
    cancelling: 'cancelling',
    simulating: 'simulating',
    somethingNew: 'busy',
    disconnected: 'unreachable',
  };
  for (const [status, state] of Object.entries(statuses)) {
    const model = standalone();
    model.state.status = status;
    assert.equal(readModel(model).state, state, status);
    assert.ok(STATES.includes(state));
  }
});

test('estimates fall back to filament then file; heater targets follow the heater state', () => {
  const model = sbc();
  model.job.timesLeft = { slicer: null, filament: 6120, file: 6480 };
  assert.equal(readModel(model).timeLeft, 6120);
  model.job.timesLeft = { slicer: null, filament: null, file: 6480 };
  assert.equal(readModel(model).timeLeft, 6480);
  model.job.timesLeft = { slicer: null, filament: null, file: null };
  assert.equal(readModel(model).timeLeft, null);
  model.job.file.size = 0;
  assert.equal(readModel(model).progress, null);
  model.heat.heaters[1].state = 'off';
  model.heat.heaters[2].state = 'fault';
  const snapshot = readModel(model);
  assert.equal(snapshot.heaters.tool0.target, 0);
  assert.equal(snapshot.heaters.tool1.target, 0);
  assert.deepEqual(snapshot.faults, ['tool1']);
});

test('a message box is the message, its HTML removed; an M117 message otherwise', () => {
  const model = standalone();
  model.state.messageBox = {
    message: 'Load <b>PETG</b> then press OK',
    title: 'Filament',
    mode: 2,
  };
  assert.equal(readModel(model).message, 'Load PETG then press OK');
  model.state.messageBox = null;
  model.state.displayMessage = 'Bed mesh done';
  assert.equal(readModel(model).message, 'Bed mesh done');
  model.state.displayMessage = '';
  assert.equal(readModel(model).message, null);
});

test('file names lose their volume and folders', () => {
  assert.equal(baseName('0:/gcodes/parts/benchy.gcode'), 'benchy.gcode');
  assert.equal(baseName('benchy.gcode'), 'benchy.gcode');
  assert.equal(baseName(''), null);
  assert.equal(baseName(null), null);
});

// --- Print events ------------------------------------------------------------

const snap = (state, extra = {}) => ({ ...emptySnapshot(state), upTime: 100, ...extra });
const types = (events) => events.map((e) => (e.reason ? `${e.type}:${e.reason}` : e.type));

test('nothing fires on the first snapshot, nor around an unreachable one', () => {
  assert.deepEqual(printEvents(null, snap('printing')), []);
  assert.deepEqual(printEvents(snap('unreachable'), snap('printing')), []);
  assert.deepEqual(printEvents(snap('printing'), snap('unreachable')), []);
});

test('a print starts, pauses, resumes, then finishes', () => {
  const printing = snap('printing', { file: 'a.gcode', printTime: 60 });
  assert.deepEqual(types(printEvents(snap('idle'), printing)), ['started']);
  assert.deepEqual(types(printEvents(printing, snap('pausing'))), ['paused']);
  assert.deepEqual(types(printEvents(snap('pausing'), snap('paused'))), []);
  assert.deepEqual(types(printEvents(snap('paused'), snap('resuming'))), []);
  assert.deepEqual(types(printEvents(snap('resuming'), printing)), []);
  const done = printEvents(snap('printing', { file: 'a.gcode', printTime: 3600 }), snap('idle'));
  assert.deepEqual(types(done), ['done']);
  assert.equal(done[0].file, 'a.gcode');
  assert.equal(done[0].seconds, 3600);
  // A simulation is not a print.
  assert.deepEqual(printEvents(snap('idle'), snap('simulating')), []);
  assert.deepEqual(printEvents(snap('simulating'), snap('idle')), []);
});

test('cancelled: from paused or cancelling (standalone), or by DSF flags', () => {
  assert.deepEqual(types(printEvents(snap('paused'), snap('idle'))), ['failed:cancelled']);
  assert.deepEqual(types(printEvents(snap('cancelling'), snap('busy'))), ['failed:cancelled']);
  assert.deepEqual(types(printEvents(snap('printing'), snap('idle', { lastCancelled: true }))), [
    'failed:cancelled',
  ]);
  // DSF says it finished: done, even if the last state seen was paused.
  assert.deepEqual(
    types(printEvents(snap('paused'), snap('idle', { lastCancelled: false, lastAborted: false }))),
    ['done'],
  );
  assert.deepEqual(
    types(printEvents(snap('printing'), snap('idle', { lastCancelled: false, lastAborted: true }))),
    ['failed:aborted'],
  );
});

test('standalone: lastDuration tells a stopped print (0) from a completed one', () => {
  // A cancel from a message box or an abort from the file: straight to idle.
  assert.deepEqual(types(printEvents(snap('printing'), snap('idle', { lastDuration: 0 }))), [
    'failed:cancelled',
  ]);
  // Paused, resumed and finished between two reads: completed.
  assert.deepEqual(types(printEvents(snap('paused'), snap('idle', { lastDuration: 3600 }))), [
    'done',
  ]);
  const model = fixture('model-mini5-standalone');
  model.job.lastDuration = 0;
  assert.equal(readModel(model).lastDuration, 0);
  model.state.status = 'processing';
  assert.equal(readModel(model).lastDuration, null, 'only out of a print');
});

test('a power loss (off) fires nothing; the state after it decides', () => {
  assert.deepEqual(printEvents(snap('printing'), snap('off')), []);
  assert.deepEqual(printEvents(snap('printing'), snap('paused')).length, 1);
});

test('off once the print is over (M81 at its end) settles the print now', () => {
  assert.deepEqual(types(printEvents(snap('printing'), snap('off', { lastDuration: 3600 }))), [
    'done',
  ]);
  assert.deepEqual(types(printEvents(snap('printing'), snap('off', { lastDuration: 0 }))), [
    'failed:cancelled',
  ]);
  // Then a new print after M80: started, like from idle.
  const off = snap('off', { lastDuration: 3600 });
  assert.deepEqual(types(printEvents(off, snap('printing', { file: 'b.gcode' }))), ['started']);
});

test('an emergency stop aborts the print and fires an error; a reboot aborts it', () => {
  assert.deepEqual(types(printEvents(snap('printing'), snap('halted'))), [
    'failed:aborted',
    'error:emergency_stop',
  ]);
  assert.deepEqual(types(printEvents(snap('idle'), snap('halted'))), ['error:emergency_stop']);
  assert.deepEqual(types(printEvents(snap('halted'), snap('halted'))), []);
  assert.deepEqual(types(printEvents(snap('printing'), snap('idle', { upTime: 12 }))), [
    'failed:aborted',
  ]);
});

test('a heater fault fires once per heater', () => {
  const events = printEvents(snap('idle'), snap('idle', { faults: ['bed'] }));
  assert.deepEqual(types(events), ['error:heater_fault']);
  assert.equal(events[0].heater, 'bed');
  assert.deepEqual(
    printEvents(snap('idle', { faults: ['bed'] }), snap('idle', { faults: ['bed'] })),
    [],
  );
});
