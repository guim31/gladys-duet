// -----------------------------------------------------------------------------
// A simulated Duet on 127.0.0.1, faithful to what the tests rely on:
//
// - standalone (RepRapFirmware 3.5): `rr_connect` (err 0/1/2, session keys or,
//   for older firmwares, the client's address), 401 without a valid session,
//   sessions expiring after `sessionTimeout`, `rr_model` with `key` and
//   `flags` (`f`: the live fields and the `seqs` counters), `rr_gcode`,
//   `rr_disconnect`, 501 on demand (no buffer left);
// - SBC (DSF 3.5): `/machine/connect` (403 on a wrong password),
//   `/machine/status` and `/machine/model`, `/machine/code`,
//   `/machine/disconnect`, and the emulated `rr_connect` (`isEmulated`) unless
//   `rrEmulation: false` (DSF before 3.6).
//
// The model starts from a fixture (test/fixtures/duet/) and the helpers move
// it like a printer would. G-codes M25, M24 and M0 act on it.
// -----------------------------------------------------------------------------

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

export const PASSWORD = 'pass-for-tests';

export function fixture(name) {
  return JSON.parse(
    readFileSync(new URL(`../fixtures/duet/${name}.json`, import.meta.url), 'utf8'),
  );
}

/** Wait until `predicate()` is true (polls every 5 ms). */
export async function until(predicate, timeout = 3000) {
  const deadline = Date.now() + timeout;
  while (!(await predicate())) {
    if (Date.now() > deadline) {
      throw new Error('Timed out waiting for a condition');
    }
    await sleep(5);
  }
}

export const settle = (ms = 50) => sleep(ms);

const pick = (object, keys) =>
  object && typeof object === 'object'
    ? Object.fromEntries(keys.filter((key) => key in object).map((key) => [key, object[key]]))
    : object;

const KEYS = [
  'boards',
  'directories',
  'fans',
  'global',
  'heat',
  'job',
  'network',
  'state',
  'tools',
];

export class FakeDuet {
  constructor({
    mode = 'standalone',
    password = PASSWORD,
    model,
    rrEmulation = true,
    sessionKeys = true,
    sessionTimeout = 8000,
    statusPath = true,
    seqs = true,
    arrayPage = Infinity,
  } = {}) {
    this.mode = mode;
    this.password = password;
    this.model = model ?? fixture(mode === 'sbc' ? 'model-6hc-sbc' : 'model-mini5-standalone');
    this.rrEmulation = rrEmulation;
    this.sessionKeys = sessionKeys;
    this.sessionTimeout = sessionTimeout;
    // DSF 3.6 dropped nothing, but a future one may serve /machine/model only.
    this.statusPath = statusPath;
    // An older firmware without `seqs` in its live answer.
    this.withSeqs = seqs;
    // Root arrays cut after this many elements, with `next` (a full buffer).
    this.arrayPage = arrayPage;
    // Codes accepted but without effect (refused by the firmware afterwards).
    this.ignoreCodes = false;
    this.seqs = Object.fromEntries(KEYS.map((key) => [key, 1]));
    // key -> last query time; key 0 is a session bound to the address only.
    this.sessions = new Map();
    this.maxSessions = 8;
    this.requests = [];
    this.codes = [];
    this.down = false;
    this.busyAnswers = 0;
    this.notDuet = false;
    this.server = null;
    this.url = null;
    this.sockets = new Set();
  }

  async start(port = 0, host = '127.0.0.1') {
    this.server = createServer((req, res) => this.#handle(req, res));
    this.server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
    await new Promise((resolve) => this.server.listen(port, host, resolve));
    const address = this.server.address();
    this.url = `http://127.0.0.1:${address.port}`;
    return this;
  }

  async stop() {
    if (!this.server) {
      return;
    }
    for (const socket of this.sockets) {
      socket.destroy();
    }
    await new Promise((resolve) => this.server.close(resolve));
    this.server = null;
  }

  /** A non-live key changed (the firmware bumps its counter). */
  touch(...keys) {
    for (const key of keys) {
      this.seqs[key] = (this.seqs[key] ?? 0) + 1;
    }
  }

  setStatus(status) {
    this.model.state.status = status;
  }

  setIdle() {
    const job = this.model.job;
    if (job.file.fileName) {
      job.lastFileName = job.file.fileName;
    }
    job.file = { ...job.file, fileName: null, size: 0, numLayers: 0 };
    Object.assign(job, { duration: null, layer: null, filePosition: 0 });
    job.timesLeft = { filament: null, file: null, slicer: null };
    this.setStatus('idle');
    this.touch('job');
  }

  setPrinting({
    file = '0:/gcodes/benchy.gcode',
    size = 1_000_000,
    position = 250_000,
    duration = 600,
    left = 1800,
    layer = 12,
    layers = 48,
  } = {}) {
    const job = this.model.job;
    const fileChanged = job.file.fileName !== file;
    job.file = { ...job.file, fileName: file, size, numLayers: layers };
    // Out of a print only, like lastFileName (PrintMonitor.cpp).
    Object.assign(job, { filePosition: position, duration, layer, lastDuration: null });
    job.timesLeft = { filament: left + 60, file: left + 120, slicer: left };
    if ('lastFileCancelled' in job) {
      Object.assign(job, { lastFileCancelled: false, lastFileAborted: false });
    }
    this.setStatus('processing');
    if (fileChanged) {
      this.touch('job');
    }
  }

  /**
   * Finished, cancelled or aborted: RepRapFirmware keeps the print time of a
   * completed print in lastDuration, 0 otherwise; DSF also sets its flags.
   */
  endPrint({ cancelled = false, aborted = false } = {}) {
    const job = this.model.job;
    if ('lastFileCancelled' in job) {
      job.lastFileCancelled = cancelled;
      job.lastFileAborted = aborted;
    }
    job.lastDuration = cancelled || aborted ? 0 : (job.duration ?? 0);
    this.setIdle();
  }

  setHeater(index, values) {
    Object.assign(this.model.heat.heaters[index], values);
  }

  /** A message box (M291); a box that times out does not move the counter. */
  setMessage(message, { touch = true } = {}) {
    this.model.state.messageBox = message
      ? { message, title: 'Filament', mode: 2, seq: 3, timeout: 0, cancelButton: false }
      : null;
    if (touch) {
      this.touch('state');
    }
  }

  /** The `f` answer: the fields RepRapFirmware flags live, and the counters. */
  #live(flags) {
    const { model } = this;
    // `i`: the fields flagged important too (state.messageBox, even null).
    const important = flags.includes('i') ? ['messageBox'] : [];
    return {
      heat: {
        heaters: model.heat.heaters.map((heater) =>
          heater ? pick(heater, ['active', 'avgPwm', 'current', 'standby', 'state']) : null,
        ),
      },
      job: pick(model.job, [
        'build',
        'duration',
        'filePosition',
        'layer',
        'layerTime',
        'pauseDuration',
        'rawExtrusion',
        'timesLeft',
        'warmUpDuration',
      ]),
      ...(this.withSeqs ? { seqs: { ...this.seqs, reply: 0, volChanges: [0, 0] } } : {}),
      state: pick(model.state, ['status', 'time', 'upTime', ...important]),
      tools: model.tools.map((tool) => pick(tool, ['active', 'isRetracted', 'standby', 'state'])),
    };
  }

  #applyCode(code) {
    this.codes.push(code);
    if (this.ignoreCodes) {
      return;
    }
    const status = this.model.state.status;
    const word = code.trim().split(/\s+/)[0].toUpperCase();
    if (word === 'M25' && status === 'processing') {
      this.setStatus('paused');
    } else if (word === 'M24' && status === 'paused') {
      this.setStatus('processing');
    } else if (word === 'M0' && status === 'paused') {
      this.endPrint({ cancelled: true });
    }
  }

  #authenticated(req) {
    const raw = req.headers['x-session-key'];
    if (this.password === '' && raw === undefined) {
      // No password: the firmware opens an address session by itself.
      return true;
    }
    const key = raw === undefined ? 0 : Number(raw);
    const seen = this.sessions.get(key);
    if (seen === undefined || Date.now() - seen > this.sessionTimeout) {
      this.sessions.delete(key);
      return false;
    }
    this.sessions.set(key, Date.now());
    return true;
  }

  #session() {
    for (const [key, seen] of this.sessions) {
      if (Date.now() - seen > this.sessionTimeout) {
        this.sessions.delete(key);
      }
    }
    if (this.sessions.size >= this.maxSessions) {
      return null;
    }
    const key = this.sessionKeys ? 1000 + Math.floor(Math.random() * 1e9) : 0;
    this.sessions.set(key, Date.now());
    return key;
  }

  async #handle(req, res) {
    if (this.down) {
      req.socket.destroy();
      return;
    }
    const url = new URL(req.url, 'http://fake');
    const query = Object.fromEntries(url.searchParams);
    let body = '';
    for await (const chunk of req) {
      body += chunk;
    }
    this.requests.push({
      method: req.method,
      path: url.pathname,
      query,
      body,
      sessionKey: req.headers['x-session-key'],
    });
    const json = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    const text = (status, value = '') => {
      res.writeHead(status, { 'Content-Type': 'text/plain' });
      res.end(value);
    };
    if (this.notDuet) {
      text(404, 'Not found');
      return;
    }
    if (this.mode === 'sbc') {
      this.#sbc(req, url, query, body, json, text);
    } else {
      this.#standalone(req, url, query, json, text);
    }
  }

  #standalone(req, url, query, json, text) {
    switch (url.pathname) {
      case '/rr_connect': {
        if (this.password !== '' && query.password !== this.password) {
          json(200, { err: 1 });
          return;
        }
        const key = this.#session();
        if (key === null) {
          json(200, { err: 2 });
          return;
        }
        const answer = { ...fixture('rr_connect'), sessionKey: key };
        if (!this.sessionKeys) {
          delete answer.sessionKey;
        }
        json(200, answer);
        return;
      }
      case '/rr_disconnect':
        this.sessions.delete(Number(req.headers['x-session-key'] ?? 0));
        json(200, { err: 0 });
        return;
      case '/rr_model': {
        if (!this.#authenticated(req)) {
          text(401, 'Not authorized');
          return;
        }
        if (this.busyAnswers > 0) {
          this.busyAnswers -= 1;
          text(501, 'Not enough buffers');
          return;
        }
        const flags = query.flags ?? '';
        if (!query.key && flags.includes('f')) {
          json(200, { key: '', flags, result: this.#live(flags) });
          return;
        }
        const result = query.key ? (this.model[query.key] ?? null) : this.model;
        const start = Number(/a(\d+)/.exec(flags)?.[1] ?? 0);
        if (Array.isArray(result) && result.length - start > this.arrayPage) {
          const next = start + this.arrayPage;
          const page = structuredClone(result.slice(start, next));
          json(200, { key: query.key, flags, result: page, next });
          return;
        }
        const sliced = Array.isArray(result) ? result.slice(start) : result;
        json(200, { key: query.key ?? '', flags, result: structuredClone(sliced) });
        return;
      }
      case '/rr_gcode':
        if (!this.#authenticated(req)) {
          text(401, 'Not authorized');
          return;
        }
        this.#applyCode(query.gcode ?? '');
        json(200, { buff: 255 });
        return;
      default:
        text(404, 'file not found');
    }
  }

  #sbc(req, url, query, body, json, text) {
    const sessionKey = () => {
      const key = this.#session();
      return key === null ? null : String(key);
    };
    switch (url.pathname) {
      case '/rr_connect':
        if (!this.rrEmulation) {
          // DSF before 3.6: the web interface answers any unknown page.
          res200Html(text);
          return;
        }
        if (this.password !== '' && query.password !== this.password) {
          json(200, { err: 1, isEmulated: true });
          return;
        }
        json(200, fixture('rr_connect-emulated'));
        return;
      case '/machine/connect': {
        if (this.password !== '' && query.password !== this.password) {
          text(403);
          return;
        }
        json(200, { sessionKey: sessionKey() });
        return;
      }
      case '/machine/disconnect':
        this.sessions.delete(Number(req.headers['x-session-key']));
        text(204);
        return;
      case '/machine/status':
      case '/machine/model':
        if (url.pathname === '/machine/status' && !this.statusPath) {
          text(404);
          return;
        }
        if (!this.#authenticated(req)) {
          text(401);
          return;
        }
        json(200, this.model);
        return;
      case '/machine/code':
        if (req.method !== 'POST') {
          text(405);
          return;
        }
        if (!this.#authenticated(req)) {
          text(401);
          return;
        }
        this.#applyCode(body);
        text(200, '');
        return;
      default:
        res200Html(text);
    }
  }
}

function res200Html(text) {
  // DSF serves the web interface for any other path.
  text(200, '<!DOCTYPE html><html><body>Duet Web Control</body></html>');
}
