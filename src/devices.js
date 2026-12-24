// -----------------------------------------------------------------------------
// Printer -> Gladys device, and snapshot -> feature states.
//
// Same couples and same safety doctrine as gladys-prusalink and
// gladys-moonraker (test/gladys-rules.test.js checks them):
// - state, file: text/text (several of them: the dashboard then shows their
//   names);
// - progress: level-sensor/liquid-level-percent, the only read-only percent
//   couple with a label;
// - elapsed, left: duration/integer in minutes (duration/decimal is a slider);
// - layer: counter-sensor/integer;
// - temperatures and their targets (one nozzle per tool, the bed, the
//   chamber): device-temperature-sensor/decimal, read only. Not
//   temperature-sensor (it would skew the room temperature), not thermostat
//   (a heater must never be settable from the dashboard, HomeKit, Alexa or
//   Google: fire risk). This integration sends no heating command at all;
// - pause, resume: button/push, only when the user allowed commands.
// Cancelling is not a device button: one tap, no confirmation, a ruined
// print. It is offered by the widget (with a confirmation) and the scenes.
//
// Feature keys are forever: `tool0_target`, never renamed.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CAT,
  DEVICE_FEATURE_TYPES as TYPE,
  DEVICE_FEATURE_UNITS as UNIT,
} from '@gladysassistant/integration-sdk';
import { hasJob, isKnown } from './duet/model.js';
import { NAMES, NO_FILE, STATE_LABELS, heaterName } from './texts.js';

export const DEVICE_TYPE = 'printer';

// Display bounds: RepRapFirmware allows high-temperature hot ends.
export const LIMITS = { tool: 500, bed: 200, chamber: 120 };
const MAX_MINUTES = 100_000; // about 70 days
const MAX_LAYERS = 100_000;

export const COMMAND_KEYS = ['pause', 'resume'];

export function deviceIds(gladys, slot) {
  return gladys.externalIds(DEVICE_TYPE, String(slot));
}

export function defaultName(slot, capabilities) {
  if (capabilities?.name) {
    return capabilities.name.slice(0, 60);
  }
  return slot === 1 ? 'Duet' : `Duet ${slot}`;
}

/** The heater keys of a printer, in feature order: tools, bed, chamber. */
export function heaterKeys(capabilities) {
  const keys = (capabilities?.tools ?? []).map((n) => `tool${n}`);
  if (capabilities?.bed) {
    keys.push('bed');
  }
  if (capabilities?.chamber) {
    keys.push('chamber');
  }
  return keys;
}

const limitOf = (key) => (key.startsWith('tool') ? LIMITS.tool : LIMITS[key]);

/**
 * @param {object} gladys
 * @param {{ slot: number, url: string, capabilities: object }} printer
 * @param {string} language
 * @param {boolean} allowControl
 */
export function buildDevice(gladys, { slot, url, capabilities }, language, allowControl) {
  const names = NAMES[language] ?? NAMES.en;
  const ids = deviceIds(gladys, slot);
  const feature = (key, name, fields) => ({
    name,
    external_id: ids.feature(key),
    read_only: true,
    has_feedback: false,
    ...fields,
  });
  const text = { category: CAT.TEXT, type: TYPE.TEXT.TEXT, min: 0, max: 0 };
  const minutes = {
    category: CAT.DURATION,
    type: TYPE.DURATION.INTEGER,
    unit: UNIT.MINUTES,
    min: 0,
    max: MAX_MINUTES,
  };

  const features = [
    feature('state', names.state, text),
    feature('file', names.file, text),
    feature('progress', names.progress, {
      category: CAT.LEVEL_SENSOR,
      type: TYPE.LEVEL_SENSOR.LIQUID_LEVEL_PERCENT,
      unit: UNIT.PERCENT,
      min: 0,
      max: 100,
    }),
    feature('time_elapsed', names.elapsed, minutes),
    feature('time_left', names.left, minutes),
    feature('layer', names.layer, {
      category: CAT.COUNTER_SENSOR,
      type: TYPE.SENSOR.INTEGER,
      min: 0,
      max: MAX_LAYERS,
    }),
  ];

  const single = (capabilities.tools ?? []).length === 1;
  for (const key of heaterKeys(capabilities)) {
    const temperature = {
      category: CAT.DEVICE_TEMPERATURE_SENSOR,
      type: TYPE.SENSOR.DECIMAL,
      unit: UNIT.CELSIUS,
      min: 0,
      max: limitOf(key),
    };
    const name = heaterName(key, language, single);
    features.push(
      feature(`${key}_temperature`, name, temperature),
      feature(`${key}_target`, `${name} (${names.target})`, temperature),
    );
  }

  if (allowControl) {
    for (const key of COMMAND_KEYS) {
      features.push(
        feature(key, names[key], {
          category: CAT.BUTTON,
          type: TYPE.BUTTON.PUSH,
          min: 0,
          max: 1,
          read_only: false,
        }),
      );
    }
  }

  return {
    name: defaultName(slot, capabilities),
    external_id: ids.device,
    model: 'Duet (RepRapFirmware)',
    // Read by the container's own timer (see src/printer.js): Gladys 5.2.0
    // never polls a device created without should_poll (Gladys#3198), and
    // the Duet session needs a request every 8 s anyway.
    should_poll: false,
    features,
    params: [{ name: 'DUET_URL', value: url }],
  };
}

const round = (value) => (value === null || value === undefined ? null : Math.round(value));
const toMinutes = (seconds) => (seconds === null ? null : Math.round(seconds / 60));

/**
 * Feature states of a snapshot, in the publishStates format. Temperatures are
 * whole degrees and durations whole minutes: only changes reach Gladys.
 * Unknown values are left out (Gladys keeps the last one).
 */
export function buildStates(gladys, { slot, capabilities }, snapshot, language) {
  const ids = deviceIds(gladys, slot);
  const states = [];
  const add = (key, value) => {
    if (value !== null && value !== undefined) {
      states.push({ device_feature_external_id: ids.feature(key), state: value });
    }
  };
  const addText = (key, text) => {
    states.push({ device_feature_external_id: ids.feature(key), text: String(text).slice(0, 200) });
  };

  addText('state', (STATE_LABELS[language] ?? STATE_LABELS.en)[snapshot.state]);
  if (!isKnown(snapshot.state)) {
    // The printer does not answer: everything else keeps its last value.
    return states;
  }
  const job = hasJob(snapshot.state);
  addText('file', (job ? snapshot.file : null) ?? NO_FILE[language] ?? NO_FILE.en);
  // Without a job, the Duet says nothing about progress and times: 0 then.
  add('progress', job && snapshot.progress !== null ? Math.floor(snapshot.progress) : 0);
  add('time_elapsed', job ? toMinutes(snapshot.printTime) : 0);
  add('time_left', job ? toMinutes(snapshot.timeLeft) : 0);
  add('layer', job ? snapshot.layer : 0);
  for (const key of heaterKeys(capabilities)) {
    const heater = snapshot.heaters[key];
    if (heater) {
      add(`${key}_temperature`, round(heater.actual));
      add(`${key}_target`, round(heater.target));
    }
  }
  return states;
}

/** `ext:...:printer:2` -> 2, or null when the id is not one of ours. */
export function slotOf(gladys, externalId) {
  const prefix = gladys.externalId(`${DEVICE_TYPE}:`);
  if (typeof externalId !== 'string' || !externalId.startsWith(prefix)) {
    return null;
  }
  const slot = Number(externalId.slice(prefix.length).split(':')[0]);
  return Number.isInteger(slot) ? slot : null;
}

/** The feature key of a feature external id (`...:printer:1:tool0_target` -> `tool0_target`). */
export function featureKeyOf(externalId) {
  return typeof externalId === 'string' ? externalId.split(':').at(-1) : '';
}
