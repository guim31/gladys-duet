// -----------------------------------------------------------------------------
// Object model of RepRapFirmware 3 -> snapshots and capabilities, and the
// print events read from two successive snapshots.
//
// Shapes read in the object model tables of RepRapFirmware 3.5 (RepRap.cpp,
// PrintMonitor.cpp, Heat.cpp, Heater.cpp, Tool.cpp) and in DSF's model, the
// same in both modes:
// - `state.status`: starting, updating, off, halted, pausing, paused,
//   resuming, cancelling, processing, simulating, changingTool, busy, idle
//   (DSF adds `disconnected` when it lost the board);
// - `heat.heaters[]`: { current, active, standby, state: off | standby |
//   active | fault | tuning | offline }, null for an unused index;
//   `heat.bedHeaters[]` / `heat.chamberHeaters[]`: heater indices, -1 if none;
// - `tools[]`: { number, name, heaters[], state };
// - `job`: file { fileName, size, numLayers } (fileName only while a file is
//   printed), filePosition, duration, layer, timesLeft { slicer, filament,
//   file } in seconds or null; DSF alone adds lastFileCancelled and
//   lastFileAborted;
// - `boards[0]`: { name, firmwareName, firmwareVersion }; `network.name`: the
//   machine name (M550).
// -----------------------------------------------------------------------------

/** Every state of a snapshot, the two first ones being ours. */
export const STATES = [
  'unreachable',
  'unauthorized',
  'idle',
  'busy',
  'off',
  'halted',
  'printing',
  'pausing',
  'paused',
  'resuming',
  'cancelling',
  'simulating',
];

const STATUS = {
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
};

// A real print under way (a simulation is not one: no event for it).
const PRINT_STATES = new Set(['printing', 'pausing', 'paused', 'resuming', 'cancelling']);

// A tool, the bed and the chamber: Gladys feature names are frozen, and a
// printer rarely has more than a few tools.
export const MAX_TOOLS = 6;

/** The printer answers (any state of the printer itself). */
export const isKnown = (state) => state !== 'unreachable' && state !== 'unauthorized';

/** A real print is under way: printing, paused, or on the way between both. */
export const inPrint = (state) => PRINT_STATES.has(state);

/** A job is shown (a real print, or a simulation of one). */
export const hasJob = (state) => PRINT_STATES.has(state) || state === 'simulating';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const positive = (value) => {
  const n = number(value);
  return n !== null && n >= 0 ? n : null;
};

/** `0:/gcodes/parts/benchy.gcode` -> `benchy.gcode`. */
export function baseName(path) {
  if (typeof path !== 'string' || path.trim() === '') {
    return null;
  }
  const name = path.split(/[/\\]/).at(-1).trim();
  return name === '' ? null : name.slice(0, 200);
}

/** Message boxes may hold HTML (a link): the text only. */
function plain(text) {
  if (typeof text !== 'string') {
    return null;
  }
  const clean = text
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean === '' ? null : clean.slice(0, 200);
}

export function emptySnapshot(state = 'unreachable') {
  return {
    state,
    file: null,
    progress: null,
    printTime: null,
    timeLeft: null,
    layer: null,
    layers: null,
    // key (`tool0`, `bed`, `chamber`) -> { actual, target }
    heaters: {},
    // keys of the heaters in fault
    faults: [],
    message: null,
    upTime: null,
    lastCancelled: null,
    lastAborted: null,
    lastDuration: null,
  };
}

/** The setpoint a heater works to: none when it is off or in fault. */
function target(heater) {
  if (heater.state === 'active' || heater.state === 'tuning') {
    return number(heater.active);
  }
  if (heater.state === 'standby') {
    return number(heater.standby);
  }
  return 0;
}

/** The heater index of the first bed or chamber heater, or null. */
function firstHeater(list) {
  const index = Array.isArray(list) ? list.find((h) => Number.isInteger(h) && h >= 0) : undefined;
  return index === undefined ? null : index;
}

/**
 * Which heater feeds which feature: `tool<n>` (first heater of each tool),
 * `bed`, `chamber`. Returns [[key, heaterIndex], ...].
 */
export function heaterMap(model) {
  const map = [];
  const tools = Array.isArray(model?.tools) ? model.tools : [];
  for (const tool of tools) {
    if (!isObject(tool) || !Number.isInteger(tool.number) || tool.number < 0) {
      continue;
    }
    const heater = Array.isArray(tool.heaters) ? tool.heaters[0] : undefined;
    if (Number.isInteger(heater) && heater >= 0 && map.length < MAX_TOOLS) {
      map.push([`tool${tool.number}`, heater]);
    }
  }
  const bed = firstHeater(model?.heat?.bedHeaters);
  if (bed !== null) {
    map.push(['bed', bed]);
  }
  const chamber = firstHeater(model?.heat?.chamberHeaters);
  if (chamber !== null) {
    map.push(['chamber', chamber]);
  }
  return map;
}

/** What a printer has, for its Gladys device. */
export function readCapabilities(model) {
  const keys = heaterMap(model).map(([key]) => key);
  return {
    name: plain(model?.network?.name) ?? null,
    tools: keys
      .filter((key) => key.startsWith('tool'))
      .map((key) => Number(key.slice(4)))
      .sort((a, b) => a - b),
    bed: keys.includes('bed'),
    chamber: keys.includes('chamber'),
  };
}

/** Board, firmware, DSF: for the connection test. */
export function readIdentity(model) {
  const board = Array.isArray(model?.boards) && isObject(model.boards[0]) ? model.boards[0] : {};
  const string = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
  return {
    name: plain(model?.network?.name),
    board: string(board.name) ?? string(board.shortName),
    firmware: string(board.firmwareVersion),
    dsf: string(model?.sbc?.dsf?.version),
  };
}

/** The object model -> a snapshot. */
export function readModel(model) {
  const status = typeof model?.state?.status === 'string' ? model.state.status : '';
  if (status === 'disconnected') {
    // DSF answers, the board behind it does not.
    return emptySnapshot('unreachable');
  }
  const state = STATUS[status] ?? 'busy';
  const snapshot = emptySnapshot(state);
  snapshot.upTime = number(model?.state?.upTime);

  const heaters = Array.isArray(model?.heat?.heaters) ? model.heat.heaters : [];
  for (const [key, index] of heaterMap(model)) {
    const heater = heaters[index];
    if (!isObject(heater)) {
      continue;
    }
    snapshot.heaters[key] = { actual: number(heater.current), target: target(heater) };
    if (heater.state === 'fault') {
      snapshot.faults.push(key);
    }
  }
  // A fault on a heater of no tool, bed or chamber: still a fault.
  heaters.forEach((heater, index) => {
    if (isObject(heater) && heater.state === 'fault') {
      const mapped = heaterMap(model).some(([, i]) => i === index);
      if (!mapped) {
        snapshot.faults.push(`heater${index}`);
      }
    }
  });

  const job = isObject(model?.job) ? model.job : {};
  const file = isObject(job.file) ? job.file : {};
  if (hasJob(state)) {
    snapshot.file = baseName(file.fileName);
    const size = positive(file.size);
    const position = positive(job.filePosition);
    if (size && position !== null) {
      snapshot.progress = Math.min(100, (position / size) * 100);
    }
    snapshot.printTime = positive(job.duration);
    const left = isObject(job.timesLeft) ? job.timesLeft : {};
    snapshot.timeLeft =
      positive(left.slicer) ?? positive(left.filament) ?? positive(left.file) ?? null;
    snapshot.layer = positive(job.layer);
    snapshot.layers = positive(file.numLayers) || null;
  } else {
    snapshot.file = baseName(job.lastFileName);
  }
  if (typeof job.lastFileCancelled === 'boolean') {
    snapshot.lastCancelled = job.lastFileCancelled;
  }
  if (typeof job.lastFileAborted === 'boolean') {
    snapshot.lastAborted = job.lastFileAborted;
  }
  // Only out of a print: the print time of a print that completed, 0 for one
  // stopped before its end (StopPrint in GCodes.cpp).
  if (!hasJob(state)) {
    snapshot.lastDuration = positive(job.lastDuration);
  }
  const box = model?.state?.messageBox;
  snapshot.message =
    (isObject(box) ? (plain(box.message) ?? plain(box.title)) : null) ??
    plain(model?.state?.displayMessage);
  return snapshot;
}

/**
 * The print events between two snapshots the printer answered: `started`,
 * `paused`, `done`, `failed` (reason `cancelled` or `aborted`), `error`
 * (reason `emergency_stop` or `heater_fault`). `previous` is the last
 * snapshot the printer answered (null at start: nothing fires).
 */
export function printEvents(previous, next) {
  if (!previous || !isKnown(previous.state) || !isKnown(next.state)) {
    return [];
  }
  const was = inPrint(previous.state);
  // Power lost, the board still alive: `off` hides every other state. In a
  // print (no lastDuration yet), what comes once the power is back decides
  // (the caller keeps `previous`); a print already over (`M81` at the end of
  // the file) is settled now.
  if (next.state === 'off' && !(was && next.lastDuration !== null)) {
    return [];
  }
  const events = [];
  const is = inPrint(next.state);
  const info = {
    file: (is ? next.file : null) ?? previous.file ?? next.file,
    seconds: (is ? next.printTime : null) ?? previous.printTime,
  };
  const rebooted =
    previous.upTime !== null && next.upTime !== null && next.upTime < previous.upTime;

  if (next.state === 'printing' && !was) {
    events.push({ type: 'started', ...info });
  }
  const pausedState = (state) => state === 'pausing' || state === 'paused';
  if (pausedState(next.state) && !pausedState(previous.state) && (was || is)) {
    events.push({ type: 'paused', ...info, message: next.message });
  }
  if (was && !is) {
    let reason = null;
    if (next.state === 'halted' || rebooted || next.lastAborted === true) {
      reason = 'aborted';
    } else if (next.lastCancelled === true) {
      reason = 'cancelled';
    } else if (next.lastCancelled === null) {
      // Standalone: no flag. `lastDuration` is 0 for a print stopped before
      // its end (a cancel, an abort from the file, a message box cancelled);
      // without it, a print that leaves the paused or cancelling state was
      // cancelled (RepRapFirmware cancels a paused print only).
      const stopped =
        next.lastDuration === 0 ||
        (next.lastDuration === null && ['paused', 'cancelling'].includes(previous.state));
      if (stopped) {
        reason = 'cancelled';
      }
    }
    events.push(reason ? { type: 'failed', reason, ...info } : { type: 'done', ...info });
  }
  if (next.state === 'halted' && previous.state !== 'halted') {
    events.push({ type: 'error', reason: 'emergency_stop', ...info, heater: null });
  }
  for (const key of next.faults) {
    if (!previous.faults.includes(key)) {
      events.push({ type: 'error', reason: 'heater_fault', ...info, heater: key });
    }
  }
  return events;
}
