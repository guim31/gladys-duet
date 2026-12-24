// -----------------------------------------------------------------------------
// The hub: one PrinterLink per configured printer, and everything Gladys sees
// of them — devices, states, connection status, scene events, commands.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { SLOTS } from './config.js';
import { buildDevice, buildStates, deviceIds, featureKeyOf, slotOf } from './devices.js';
import { PrinterLink } from './printer.js';
import { hasJob, isKnown } from './duet/model.js';
import { ProblemLog } from './problems.js';
import {
  ActionFailure,
  ERROR_TEXT,
  NO_FILE,
  SENTENCE,
  STATE_LABELS,
  STATUS_TEXT,
  TEST_TEXT,
  commandMessage,
  formatDuration,
  heaterName,
} from './texts.js';

const logger = createLogger({ name: 'duet-hub' });

export const WIDGET_KEY = 'printer';

// Scene trigger keys (manifest `scene_triggers`), by print event type.
export const TRIGGERS = {
  started: 'print_started',
  paused: 'print_paused',
  done: 'print_done',
  failed: 'print_failed',
  error: 'printer_error',
};

// requestWidgetRefresh is dropped by the core beyond one call per 10 s.
const WIDGET_REFRESH_GAP_MS = 10_500;
// A value that does not change is sent again twice a day, so that Gladys
// does not show "no recent value" (after 48 h).
const HEARTBEAT_MS = 12 * 3600_000;

/** A refused command: red in Gladys, with its code for the scenes. */
export class CommandError extends ActionFailure {
  constructor(code) {
    super(commandMessage(code));
    this.code = code;
  }
}

// The status line of a printer that does not answer, by error kind.
const FAILURE_STATUS = {
  unauthorized: 'unauthorized',
  sessions: 'sessions',
  not_duet: 'notDuet',
};

export class Hub {
  constructor({ gladys, store, fetch, timings, now = Date.now }) {
    this.gladys = gladys;
    this.store = store;
    this.fetch = fetch;
    this.timings = timings;
    this.now = now;
    this.config = { printers: [], invalidSlots: [], allowControl: false, language: 'fr' };
    // slot -> { slot, url, password, link, capabilities }
    this.printers = new Map();
    // slot -> capabilities known from a previous run (store)
    this.known = {};
    this.lastStatus = '';
    this.widgetRefreshAt = 0;
    this.widgetTimer = null;
    this.stopped = false;
    // Refusals of Gladys repeated on every update: one line, not one per snapshot.
    this.problems = new ProblemLog(logger);
  }

  get language() {
    return this.config.language;
  }

  get allowControl() {
    return this.config.allowControl;
  }

  async start(config) {
    const saved = await this.store.load();
    this.known = saved && typeof saved.printers === 'object' ? saved.printers : {};
    await this.reconfigure(config);
  }

  /** New configuration: restart the printers whose address or password changed. */
  async reconfigure(config) {
    const languageChanged = config.language !== this.config.language;
    this.config = config;
    const wanted = new Map(config.printers.map((p) => [p.slot, p]));
    for (const [slot, printer] of this.printers) {
      const next = wanted.get(slot);
      if (!next || next.url !== printer.url || next.password !== printer.password) {
        printer.link.stop().catch(() => {});
        this.printers.delete(slot);
      }
    }
    for (const [slot, settings] of wanted) {
      if (!this.printers.has(slot)) {
        this.#addPrinter(settings);
      }
    }
    await this.publishDevices();
    if (languageChanged) {
      await this.publishAllStates();
    }
    await this.updateConnectionStatus();
    this.refreshWidget();
  }

  /** Gladys reconnected (it may have restarted): send everything again. */
  async resync(config) {
    this.gladys.forgetPublishedStates?.();
    await this.reconfigure(config);
    await this.publishAllStates();
    this.lastStatus = '';
    await this.updateConnectionStatus();
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.widgetTimer);
    await Promise.all([...this.printers.values()].map((p) => p.link.stop().catch(() => {})));
    await this.store.flush();
  }

  #addPrinter(settings) {
    const { slot, url, password } = settings;
    const link = new PrinterLink({
      slot,
      url,
      password,
      fetch: this.fetch,
      timings: this.timings,
      now: this.now,
    });
    const known = this.known[slot];
    const printer = {
      slot,
      url,
      password,
      link,
      capabilities: known?.capabilities ?? null,
    };
    this.printers.set(slot, printer);
    link.on('capabilities', (capabilities) => this.#onCapabilities(printer, capabilities));
    link.on('update', (snapshot, previous) => this.#onUpdate(printer, snapshot, previous));
    link.on('print', (event) => this.#onPrint(printer, event));
    link.start();
  }

  // --- Devices and states -------------------------------------------------

  /** Every printer that answered once, as Gladys devices. */
  buildDevices() {
    return [...this.printers.values()]
      .filter((printer) => printer.capabilities)
      .sort((a, b) => a.slot - b.slot)
      .map((printer) => buildDevice(this.gladys, printer, this.language, this.allowControl));
  }

  async publishDevices() {
    try {
      await this.gladys.publishDiscoveredDevices(this.buildDevices());
    } catch (err) {
      logger.error('Cannot publish the devices', err);
    }
  }

  // Capabilities are sticky: a tool, a bed or a chamber seen once stays, so a
  // tool removed for a while does not make Gladys offer "Update".
  async #onCapabilities(printer, capabilities) {
    const before = printer.capabilities;
    const next = {
      name: capabilities.name ?? before?.name ?? null,
      tools: [...new Set([...(before?.tools ?? []), ...capabilities.tools])]
        .sort((a, b) => a - b)
        .slice(0, 6),
      bed: capabilities.bed || before?.bed === true,
      chamber: capabilities.chamber || before?.chamber === true,
    };
    if (before && JSON.stringify(before) === JSON.stringify(next)) {
      return;
    }
    printer.capabilities = next;
    this.known[printer.slot] = { capabilities: next };
    this.store.save({ printers: this.known });
    if (!before) {
      logger.info(
        `Printer ${printer.slot}: connected to the Duet (${printer.link.mode}, ${next.name ?? 'no name'})`,
      );
    }
    await this.publishDevices();
  }

  async #onUpdate(printer, snapshot, previous) {
    if (printer.capabilities) {
      await this.#publishStates(printer);
    }
    if (snapshot.state !== previous.state || snapshot.file !== previous.file) {
      this.refreshWidget();
    }
    const error = printer.link.lastError;
    const key = `link:${printer.slot}`;
    if (error) {
      this.problems.fail(key, `Printer ${printer.slot}: ${error}`);
    } else {
      this.problems.recover(key, `Printer ${printer.slot}: the Duet answers again`);
    }
    if (snapshot.state !== previous.state || error !== printer.lastError) {
      // Deduplicated: only a change of the status reaches Gladys.
      printer.lastError = error;
      await this.updateConnectionStatus();
    }
  }

  async #publishStates(printer) {
    if (!printer.capabilities || this.stopped) {
      return;
    }
    const states = buildStates(this.gladys, printer, printer.link.snapshot, this.language);
    const key = `states:${printer.slot}`;
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: HEARTBEAT_MS });
    } catch (err) {
      this.problems.fail(
        key,
        `Cannot publish the states of printer ${printer.slot}: ${err.message}`,
      );
      return;
    }
    this.problems.recover(key, `Printer ${printer.slot}: states published again`);
  }

  async publishAllStates() {
    for (const printer of this.printers.values()) {
      await this.#publishStates(printer);
    }
  }

  /** The user added a device: states sent before were dropped by Gladys. */
  async onDeviceCreated(device) {
    const printer = this.printers.get(slotOf(this.gladys, device?.external_id));
    if (!printer) {
      return;
    }
    this.gladys.forgetPublishedStates?.(device.external_id);
    await this.#publishStates(printer);
    this.refreshWidget();
  }

  // --- Scene events ---------------------------------------------------------

  async #onPrint(printer, event) {
    const key = TRIGGERS[event.type];
    if (!key || !printer.capabilities) {
      return;
    }
    const language = this.language;
    const data = {
      device: deviceIds(this.gladys, printer.slot).device,
      printer: this.deviceName(printer),
      file: event.file ?? '',
      duration: formatDuration(event.seconds, language),
      duration_minutes: typeof event.seconds === 'number' ? Math.round(event.seconds / 60) : 0,
    };
    if (event.type === 'failed') {
      data.reason = event.reason;
    }
    if (event.type === 'paused') {
      data.message = event.message ?? '';
    }
    if (event.type === 'error') {
      data.reason = event.reason;
      const table = ERROR_TEXT[language] ?? ERROR_TEXT.en;
      const single = (printer.capabilities.tools ?? []).length === 1;
      data.message = table[event.reason](
        event.heater ? heaterName(event.heater, language, single) : '',
      );
    }
    logger.info(`Printer ${printer.slot}: ${key} (${data.reason ?? data.file ?? ''})`);
    try {
      await this.gladys.publishSceneEvent(key, data);
    } catch (err) {
      logger.warn(`Cannot fire ${key}: ${err.message}`);
    }
    this.refreshWidget();
  }

  /** The name the user gave the device in Gladys, or the default one. */
  deviceName(printer) {
    const created = (this.gladys.devices ?? []).find(
      (device) => device.external_id === deviceIds(this.gladys, printer.slot).device,
    );
    return (
      created?.name ??
      buildDevice(
        this.gladys,
        { ...printer, capabilities: printer.capabilities ?? {} },
        'en',
        false,
      ).name
    );
  }

  // --- Widget ---------------------------------------------------------------

  /** Nudge the open dashboards, with a trailing call inside the core's 10 s gap. */
  refreshWidget() {
    if (this.stopped) {
      return;
    }
    const wait = this.widgetRefreshAt + WIDGET_REFRESH_GAP_MS - this.now();
    if (wait <= 0) {
      this.widgetRefreshAt = this.now();
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
      return;
    }
    if (!this.widgetTimer) {
      this.widgetTimer = setTimeout(() => {
        this.widgetTimer = null;
        this.refreshWidget();
      }, wait);
      this.widgetTimer.unref?.();
    }
  }

  // --- Connection status ----------------------------------------------------

  /** The reason a printer does not answer, as a STATUS_TEXT key, or null. */
  #failureOf(printer) {
    const { link } = printer;
    if (link.snapshot.state === 'unauthorized') {
      return 'unauthorized';
    }
    if (link.snapshot.state === 'unreachable' && link.lastError) {
      // Only once an attempt failed (a fresh start says nothing yet).
      return FAILURE_STATUS[link.lastKind] ?? 'unreachable';
    }
    return null;
  }

  statusMessage() {
    const lines = Object.fromEntries(Object.keys(STATUS_TEXT).map((language) => [language, []]));
    const add = (key, slot) => {
      for (const [language, table] of Object.entries(STATUS_TEXT)) {
        lines[language].push(table[key](slot));
      }
    };
    for (const slot of this.config.invalidSlots) {
      add('invalid', slot);
    }
    for (const slot of SLOTS) {
      const printer = this.printers.get(slot);
      const failure = printer ? this.#failureOf(printer) : null;
      if (failure) {
        add(failure, slot);
      }
    }
    if (this.printers.size === 0 && this.config.invalidSlots.length === 0) {
      for (const [language, table] of Object.entries(STATUS_TEXT)) {
        lines[language].push(table.none);
      }
    }
    if (lines.en.length === 0) {
      return null;
    }
    return Object.fromEntries(
      Object.entries(lines).map(([language, list]) => [language, list.join(' ').slice(0, 500)]),
    );
  }

  async updateConnectionStatus() {
    if (this.stopped) {
      return;
    }
    const message = this.statusMessage();
    const links = [...this.printers.values()].map((p) => p.link);
    // One printer down does not make the others fail: connected as soon as one
    // answers, with the message of the others.
    const connected = links.some((link) => link.connected);
    // A printer still on its first attempt: nothing to say yet.
    if (!connected && message === null && links.some((l) => !l.connected && !l.lastError)) {
      return;
    }
    const fingerprint = JSON.stringify({ connected, message });
    if (fingerprint === this.lastStatus) {
      return;
    }
    this.lastStatus = fingerprint;
    try {
      await this.gladys.setConnectionStatus(connected, message ?? undefined);
    } catch (err) {
      this.problems.fail('status', `Cannot set the connection status: ${err.message}`);
      // Not sent: the next update tries again instead of skipping it as unchanged.
      this.lastStatus = '';
      return;
    }
    this.problems.recover('status', 'Connection status set again');
  }

  // --- Commands -----------------------------------------------------------

  printerOf(externalId) {
    const printer = this.printers.get(slotOf(this.gladys, externalId));
    if (!printer) {
      throw new CommandError('unknown_device');
    }
    return printer;
  }

  /**
   * Pause, resume or cancel the print of a device. Throws a CommandError
   * (coded, multi-language) when it is off or the printer refuses it.
   */
  async command(externalId, name) {
    const printer = this.printerOf(externalId);
    if (!this.allowControl) {
      throw new CommandError('control_disabled');
    }
    try {
      await printer.link.command(name);
    } catch (err) {
      if (err.code) {
        throw new CommandError(err.code);
      }
      throw err;
    }
    return printer;
  }

  /** onSetValue: the pause and resume buttons (everything else is read only). */
  async setValue(device, feature) {
    const key = featureKeyOf(feature?.external_id);
    if (key !== 'pause' && key !== 'resume') {
      throw new Error(`Feature ${key} cannot be controlled`);
    }
    await this.command(device.external_id, key);
  }

  /** onPoll: the container reads by itself; this only serves a Gladys that would poll. */
  async poll(device) {
    const printer = this.printers.get(slotOf(this.gladys, device?.external_id));
    await printer?.link.refresh();
  }

  // --- Reading the state (scene action) ------------------------------------

  /** What the `get_status` scene action returns. */
  status(externalId) {
    const printer = this.printerOf(externalId);
    const language = this.language;
    const snapshot = printer.link.snapshot;
    const label = STATE_LABELS[language][snapshot.state];
    const job = hasJob(snapshot.state);
    const percent = Math.floor(snapshot.progress ?? 0);
    const left = job ? formatDuration(snapshot.timeLeft, language) : '';
    const name = this.deviceName(printer);
    const sentence = job
      ? SENTENCE[language].printing(name, label, snapshot.file ?? NO_FILE[language], percent, left)
      : SENTENCE[language].other(name, label);
    return {
      state: snapshot.state,
      state_label: label,
      sentence,
      file: job && snapshot.file ? snapshot.file : '',
      progress: job ? percent : 0,
      time_left_minutes: job && snapshot.timeLeft !== null ? Math.round(snapshot.timeLeft / 60) : 0,
    };
  }

  // --- "Test the connection" ---------------------------------------------------

  /** The report of every printer; throws it (red) when one of them fails. */
  async testReport() {
    if (this.printers.size === 0) {
      throw new ActionFailure(
        Object.fromEntries(Object.entries(TEST_TEXT).map(([lang, t]) => [lang, t.none])),
      );
    }
    const lines = Object.fromEntries(Object.keys(TEST_TEXT).map((language) => [language, []]));
    let failed = false;
    for (const printer of [...this.printers.values()].sort((a, b) => a.slot - b.slot)) {
      await printer.link.refresh().catch(() => {});
      const { link } = printer;
      const { state } = link.snapshot;
      const known = isKnown(state) && link.connected;
      const failure = known ? null : (this.#failureOf(printer) ?? 'unreachable');
      failed ||= !known;
      const { name, board, firmware } = link.identity;
      for (const [language, table] of Object.entries(TEST_TEXT)) {
        lines[language].push(
          known
            ? table.ok(
                printer.slot,
                name ?? 'Duet',
                board ?? 'Duet',
                firmware ?? '?',
                table[link.mode] ?? link.mode,
                STATE_LABELS[language][state],
              )
            : STATUS_TEXT[language][failure](printer.slot),
        );
      }
    }
    const report = Object.fromEntries(
      Object.entries(lines).map(([language, list]) => [language, list.join(' ').slice(0, 500)]),
    );
    if (failed) {
      throw new ActionFailure(report);
    }
    return report;
  }
}
