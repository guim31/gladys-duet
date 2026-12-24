// -----------------------------------------------------------------------------
// One printer: the reading loop, its latest snapshot, the print events, and
// the commands (pause, resume, cancel).
//
// The Duet has no push channel over plain HTTP: the container reads it every
// 5 s, which also keeps its HTTP session alive (it expires after 8 s without a
// request, and every new login writes a line in the Duet's event log). One
// light request per cycle in standalone mode (the live values), the whole
// object model from DSF in SBC mode. A printer down is read every 30 s.
// One failed read is tolerated (a Duet 2 WiFi drops a request now and then):
// the printer shows as unreachable from the second one.
//
// Events: 'update' (snapshot, previous), 'print' (event), 'capabilities'.
// -----------------------------------------------------------------------------

import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { createLogger } from '@gladysassistant/integration-sdk';
import { DuetClient } from './duet/client.js';
import {
  emptySnapshot,
  isKnown,
  printEvents,
  readCapabilities,
  readIdentity,
  readModel,
} from './duet/model.js';

const logger = createLogger({ name: 'duet-printer' });

export const DEFAULT_TIMINGS = {
  interval: 5_000,
  retryInterval: 30_000,
  afterCommand: 1_000,
  // After a code, the state it leads to is awaited this long (10 × 0.5 s).
  confirmStep: 500,
  confirmAttempts: 10,
  // Failed reads in a row before the printer shows as unreachable.
  tolerance: 2,
};

/** A refused or failed command, with a code the texts translate. */
export class PrinterCommandError extends Error {
  constructor(code, message = code) {
    super(message);
    this.code = code;
  }
}

// The G-codes of RepRapFirmware: M25 pauses (runs pause.g), M24 resumes
// (resume.g), M0 cancels a paused print (cancel.g, else stop.g). The firmware
// refuses M0 while printing: "Pause the print before attempting to cancel it".
export const GCODES = { pause: 'M25', resume: 'M24', cancel: 'M0' };

// The state a command leads to: neither `rr_gcode` nor an asynchronous
// `/machine/code` reports a refused code, the state does.
const CONFIRMED = {
  pause: (state) => state === 'pausing' || state === 'paused',
  resume: (state) => state === 'resuming' || state === 'printing',
  cancel: (state) => isKnown(state) && state !== 'paused',
};

export class PrinterLink extends EventEmitter {
  constructor({ slot, url, password, fetch, timings, now = Date.now }) {
    super();
    this.slot = slot;
    this.client = new DuetClient({ baseUrl: url, password, fetch });
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    this.now = now;
    this.snapshot = emptySnapshot();
    // The last snapshot the printer answered: events compare with it, so a
    // print that ended while the printer was unreachable still fires.
    this.lastKnown = null;
    this.connected = false;
    this.lastError = null;
    this.lastKind = null;
    this.failures = 0;
    this.identity = { name: null, board: null, firmware: null, dsf: null };
    this.timer = null;
    this.running = null;
    // A re-read asked for after a command: a cycle in progress must not push it back.
    this.refreshDue = 0;
    this.stopped = false;
  }

  get mode() {
    return this.client.mode;
  }

  start() {
    this.#schedule(0);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.removeAllListeners();
    return this.client.disconnect();
  }

  #schedule(delay) {
    if (this.stopped) {
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.refresh().catch((err) => logger.error(`Printer ${this.slot}: read failed`, err));
    }, delay);
    this.timer.unref?.();
  }

  #nextDelay() {
    return this.connected ? this.timings.interval : this.timings.retryInterval;
  }

  /** One reading cycle; concurrent calls share the one in progress. */
  refresh() {
    if (!this.running) {
      const startedAt = this.now();
      this.running = this.#cycle().finally(() => {
        this.running = null;
        let delay = this.#nextDelay();
        if (this.refreshDue > startedAt) {
          delay = Math.min(delay, Math.max(0, this.refreshDue - this.now()));
        } else {
          this.refreshDue = 0;
        }
        this.#schedule(delay);
      });
    }
    return this.running;
  }

  async #cycle() {
    let model;
    try {
      model = await this.client.readModel();
    } catch (err) {
      this.#failed(err);
      return;
    }
    const snapshot = readModel(model);
    if (!isKnown(snapshot.state)) {
      // DSF answers, the board behind it does not.
      this.#failed({ kind: 'unreachable', message: 'DSF lost the Duet board' });
      return;
    }
    this.failures = 0;
    this.connected = true;
    this.lastKind = null;
    this.identity = readIdentity(model);
    this.emit('capabilities', readCapabilities(model));
    for (const event of printEvents(this.lastKnown, snapshot)) {
      this.emit('print', event);
    }
    if (snapshot.state !== 'off') {
      // Kept through a power loss: the state after it decides the events.
      this.lastKnown = snapshot;
    }
    this.#publish(snapshot, null);
  }

  #failed(err) {
    this.failures += 1;
    const message = err.message ?? String(err);
    if (this.connected || this.lastError !== message) {
      logger.debug(`Printer ${this.slot}: ${message}`);
    }
    const refused = err.kind === 'unauthorized';
    if (!refused && this.connected && this.failures < this.timings.tolerance) {
      // One miss: keep the last snapshot, try again at the usual pace.
      return;
    }
    this.connected = false;
    this.lastKind = err.kind ?? 'unreachable';
    this.#publish(emptySnapshot(refused ? 'unauthorized' : 'unreachable'), message);
  }

  #publish(snapshot, error) {
    const previous = this.snapshot;
    this.snapshot = snapshot;
    this.lastError = error;
    this.emit('update', snapshot, previous);
  }

  /**
   * Pause, resume or cancel the current print. Checks a fresh state first
   * (the firmware would refuse the code, but only in its own console), then
   * waits for the state the code leads to: resolves only once it is seen.
   */
  async command(name) {
    const code = GCODES[name];
    if (!code) {
      throw new PrinterCommandError('unknown_command');
    }
    // The last read may be 5 s old: someone may have acted from Duet Web Control.
    await this.refresh().catch(() => {});
    const { state } = this.snapshot;
    if (state === 'unauthorized') {
      throw new PrinterCommandError('unauthorized');
    }
    if (!isKnown(state)) {
      throw new PrinterCommandError('unreachable');
    }
    if (name === 'pause' && state !== 'printing') {
      if (state === 'paused' || state === 'pausing') {
        throw new PrinterCommandError('already_paused');
      }
      throw new PrinterCommandError(state === 'resuming' ? 'busy' : 'not_printing');
    }
    if (name === 'resume' && state !== 'paused') {
      if (state === 'printing' || state === 'resuming') {
        throw new PrinterCommandError('not_paused');
      }
      throw new PrinterCommandError(state === 'pausing' ? 'busy' : 'not_printing');
    }
    if (name === 'cancel' && state !== 'paused') {
      if (state === 'printing' || state === 'resuming' || state === 'pausing') {
        throw new PrinterCommandError('pause_first');
      }
      throw new PrinterCommandError('not_printing');
    }
    try {
      await this.client.sendCode(code);
    } catch (err) {
      if (err.kind === 'unauthorized') {
        throw new PrinterCommandError('unauthorized');
      }
      if (err.kind === 'unreachable') {
        throw new PrinterCommandError('unreachable', err.message);
      }
      throw new PrinterCommandError('command_failed', err.message);
    }
    logger.info(`Printer ${this.slot}: ${name} sent (${code})`);
    for (let attempt = 0; attempt < this.timings.confirmAttempts; attempt += 1) {
      await sleep(this.timings.confirmStep);
      if (this.stopped) {
        break;
      }
      await this.refresh().catch(() => {});
      if (CONFIRMED[name](this.snapshot.state)) {
        return;
      }
    }
    logger.warn(`Printer ${this.slot}: ${name} not confirmed (state ${this.snapshot.state})`);
    throw new PrinterCommandError('not_confirmed');
  }
}
