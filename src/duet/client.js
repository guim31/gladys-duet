// -----------------------------------------------------------------------------
// HTTP client of a Duet (RepRapFirmware 3), in either of its two modes:
//
// - standalone: the board serves the web interface itself.
//   `GET /rr_connect?password=…&sessionKey=yes` answers `{ err: 0, sessionKey,
//   sessionTimeout }` (`err: 1` wrong password, `err: 2` no session left, 8 at
//   most); every other request carries `X-Session-Key` and is refused 401 once
//   the session is gone (8 s without a request). `GET /rr_model?flags=d99fn`
//   gives the frequently changing values and the `seqs` counters; a counter
//   that moved means its key changed: `GET /rr_model?key=job&flags=d99n`.
//   `GET /rr_gcode?gcode=M25` queues a code (`{ buff }`, or `{ err: 1 }`).
//   The board answers 501 when it lacks buffers for a model: try again later.
// - SBC: Duet Software Framework on a Raspberry Pi. `GET /machine/connect`
//   answers `{ sessionKey }` (403 for a wrong password),
//   `GET /machine/status` (`/machine/model` since 3.5) the whole object model,
//   `POST /machine/code` runs a code. Recent DSF also emulates `rr_connect`,
//   with `isEmulated: true`: the native API is used then.
//
// Facts read in the RepRapFirmware (HttpResponder.cpp) and DSF (DuetWebServer)
// sources; no code copied. The password goes in the query string of the
// connect request, as the Duet wants it: error messages carry the path only,
// never the query.
// -----------------------------------------------------------------------------

const DEFAULT_TIMEOUT_MS = 8_000;

// Keys of the object model this integration reads (standalone mode).
export const MODEL_KEYS = ['boards', 'heat', 'job', 'network', 'state', 'tools'];

export class DuetError extends Error {
  /**
   * @param {'unreachable' | 'unauthorized' | 'sessions' | 'not_duet' | 'busy' | 'http' | 'invalid'} kind
   * @param {string} message
   * @param {number} [status]
   */
  constructor(kind, message, status) {
    super(message);
    this.name = 'DuetError';
    this.kind = kind;
    this.status = status;
  }
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Merge `patch` into `target` (objects key by key, arrays index by index), the
 * way a live answer completes the keys read before. Returns the merged value.
 */
export function mergeModel(target, patch) {
  if (Array.isArray(patch)) {
    const base = Array.isArray(target) ? target : [];
    const result = patch.map((item, index) => mergeModel(base[index], item));
    return result;
  }
  if (isObject(patch)) {
    const result = isObject(target) ? { ...target } : {};
    for (const [key, value] of Object.entries(patch)) {
      result[key] = mergeModel(result[key], value);
    }
    return result;
  }
  return patch;
}

export class DuetClient {
  /**
   * @param {object} options
   * @param {string} options.baseUrl normalized base URL (see normalizeUrl)
   * @param {string} [options.password] empty when the Duet has none
   * @param {typeof fetch} [options.fetch]
   * @param {number} [options.timeout] per-request timeout, in ms
   */
  constructor({ baseUrl, password = '', fetch = globalThis.fetch, timeout = DEFAULT_TIMEOUT_MS }) {
    this.baseUrl = baseUrl;
    this.password = password;
    this.fetch = fetch;
    this.timeout = timeout;
    /** @type {null | 'standalone' | 'sbc'} */
    this.mode = null;
    this.sessionKey = null;
    this.connected = false;
    // Standalone: the keys read so far, and the counters they were read at.
    this.model = {};
    this.seqs = null;
    // SBC: the path of the object model (`/machine/status`, or `/machine/model`).
    this.modelPath = '/machine/status';
    // Without `seqs` in the live answer: every key is read again now and then.
    this.cycles = 0;
    this.connecting = null;
    // Set by disconnect(): no login after it (a read in flight would open one).
    this.closed = false;
  }

  async #request(method, path, { query = '', body, accept = 'application/json' } = {}) {
    const headers = { Accept: accept };
    if (this.sessionKey) {
      headers['X-Session-Key'] = String(this.sessionKey);
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'text/plain';
    }
    try {
      return await this.fetch(`${this.baseUrl}${path}${query}`, {
        method,
        headers,
        body,
        signal: AbortSignal.timeout(this.timeout),
        redirect: 'manual',
      });
    } catch (err) {
      const reason = err?.name === 'TimeoutError' ? 'timeout' : (err?.cause?.code ?? err?.message);
      throw new DuetError('unreachable', `Duet unreachable (${reason})`);
    }
  }

  async #json(response, path) {
    let text;
    try {
      text = await response.text();
    } catch (err) {
      throw new DuetError('unreachable', `Duet unreachable (${err.message})`);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new DuetError('invalid', `Not a JSON answer to ${path}`);
    }
  }

  #fail(response, method, path) {
    const { status } = response;
    let kind = 'http';
    if (status === 401 || status === 403) {
      kind = 'unauthorized';
    } else if (status === 501 || status === 503) {
      // 501: the board lacks buffers right now; 503: DSF cannot reach the board.
      kind = 'busy';
    }
    return new DuetError(kind, `The Duet answered HTTP ${status} to ${method} ${path}`, status);
  }

  /**
   * Detect the mode and open a session. Throws a DuetError. Concurrent calls
   * (the reading loop and a command, both refused 401) share one login.
   */
  connect() {
    if (this.closed) {
      return Promise.reject(new DuetError('unreachable', 'Connection closed'));
    }
    if (!this.connecting) {
      this.connecting = this.#connect().finally(() => {
        this.connecting = null;
      });
    }
    return this.connecting;
  }

  async #connect() {
    this.connected = false;
    this.sessionKey = null;
    this.seqs = null;
    const password = encodeURIComponent(this.password);
    if (this.mode !== 'sbc') {
      const response = await this.#request('GET', '/rr_connect', {
        query: `?password=${password}&sessionKey=yes`,
      });
      if (response.ok) {
        const answer = await this.#json(response, '/rr_connect').catch(() => null);
        if (isObject(answer) && typeof answer.err === 'number' && answer.isEmulated !== true) {
          this.mode = 'standalone';
          if (answer.err === 1) {
            throw new DuetError('unauthorized', 'The Duet refused the password');
          }
          if (answer.err === 2) {
            throw new DuetError('sessions', 'The Duet has no free HTTP session left');
          }
          if (answer.err !== 0) {
            throw new DuetError('invalid', `rr_connect answered err ${answer.err}`);
          }
          this.sessionKey = Number(answer.sessionKey) > 0 ? Number(answer.sessionKey) : null;
          this.connected = true;
          return this.mode;
        }
        // Emulated by DSF, or not JSON (a web page): try the SBC API.
      } else {
        await response.body?.cancel();
        if (response.status !== 404 && response.status !== 405) {
          throw this.#fail(response, 'GET', '/rr_connect');
        }
      }
    }
    return this.#connectSbc(password);
  }

  async #connectSbc(password) {
    const response = await this.#request('GET', '/machine/connect', {
      query: `?password=${password}`,
    });
    if (response.ok) {
      const answer = await this.#json(response, '/machine/connect');
      this.mode = 'sbc';
      this.sessionKey = isObject(answer) && answer.sessionKey ? answer.sessionKey : null;
      this.connected = true;
      return this.mode;
    }
    await response.body?.cancel();
    if (response.status === 403 || response.status === 401) {
      this.mode = 'sbc';
      throw new DuetError('unauthorized', 'The Duet refused the password', response.status);
    }
    if (response.status === 404) {
      throw new DuetError('not_duet', 'No Duet API at this address (RepRapFirmware 3 required)');
    }
    throw this.#fail(response, 'GET', '/machine/connect');
  }

  /** A request in the open session; reconnects once when the session expired. */
  async #authorized(method, path, options) {
    if (!this.connected) {
      await this.connect();
    }
    const usedKey = this.sessionKey;
    let response = await this.#request(method, path, options);
    if (response.status === 401) {
      await response.body?.cancel();
      // Another request may have logged in again meanwhile: reuse its session.
      if (this.connecting) {
        await this.connecting;
      } else if (!this.connected || this.sessionKey === usedKey) {
        await this.connect();
      }
      response = await this.#request(method, path, options);
    }
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 401) {
        this.connected = false;
      }
      throw this.#fail(response, method, path);
    }
    return response;
  }

  async #rrModel(query) {
    const response = await this.#authorized('GET', '/rr_model', { query });
    const answer = await this.#json(response, '/rr_model');
    if (!isObject(answer) || !('result' in answer)) {
      // `{ err: 1 }`, or RepRapFirmware 2 (no object model).
      throw new DuetError('not_duet', 'The Duet has no object model (RepRapFirmware 3 required)');
    }
    return answer;
  }

  /**
   * One key of the model. A root array (`tools`) the firmware cut at half its
   * output buffers ends with `next`: the rest is asked from that index on.
   */
  async #rrKey(key) {
    const first = await this.#rrModel(`?key=${key}&flags=d99n`);
    let { result } = first;
    let next = first.next;
    for (let page = 0; Array.isArray(result) && Number.isInteger(next) && next > 0; page += 1) {
      if (page >= 20) {
        throw new DuetError('invalid', `rr_model kept cutting ${key}`);
      }
      const more = await this.#rrModel(`?key=${key}&flags=d99na${next}`);
      if (!Array.isArray(more.result) || more.result.length === 0) {
        break;
      }
      result = [...result.slice(0, next), ...more.result];
      next = more.next;
    }
    return result;
  }

  /**
   * The object model (the keys of MODEL_KEYS at least), as one object.
   * Standalone: one live request, plus the keys whose counter moved.
   */
  async readModel() {
    if (!this.connected) {
      await this.connect();
    }
    if (this.mode === 'sbc') {
      return this.#readSbcModel();
    }
    // `i`: the fields flagged important too (the message box, even cleared).
    const { result: live } = await this.#rrModel('?flags=d99fni');
    if (!isObject(live)) {
      throw new DuetError('invalid', 'The Duet sent an empty object model');
    }
    const previous = this.seqs;
    this.cycles += 1;
    for (const key of MODEL_KEYS) {
      let stale = !previous || !(key in this.model);
      if (isObject(live.seqs)) {
        stale ||= live.seqs[key] !== previous[key];
      } else {
        // No counters (an older firmware): the job and the state every cycle,
        // the rest every minute or so.
        stale ||= key === 'job' || key === 'state' || this.cycles % 12 === 0;
      }
      if (stale) {
        this.model[key] = await this.#rrKey(key);
      }
    }
    this.seqs = isObject(live.seqs) ? live.seqs : {};
    const { seqs: _ignored, ...values } = live;
    this.model = mergeModel(this.model, values);
    return this.model;
  }

  async #readSbcModel() {
    let response;
    try {
      response = await this.#authorized('GET', this.modelPath);
    } catch (err) {
      if (err.status !== 404 || this.modelPath === '/machine/model') {
        throw err;
      }
      this.modelPath = '/machine/model';
      response = await this.#authorized('GET', this.modelPath);
    }
    const model = await this.#json(response, this.modelPath);
    if (!isObject(model)) {
      throw new DuetError('invalid', 'DSF sent an empty object model');
    }
    return model;
  }

  /** Send one G-code. Resolves once the Duet accepted it (not once it ran). */
  async sendCode(code) {
    if (!this.connected) {
      await this.connect();
    }
    if (this.mode === 'sbc') {
      // Asynchronous: M25 waits for the pause macro, the request would time out.
      const response = await this.#authorized('POST', '/machine/code', {
        query: '?async=true',
        body: code,
        accept: 'text/plain',
      });
      await response.body?.cancel();
      return;
    }
    const response = await this.#authorized('GET', '/rr_gcode', {
      query: `?gcode=${encodeURIComponent(code)}`,
    });
    const answer = await this.#json(response, '/rr_gcode');
    if (!isObject(answer) || answer.err) {
      throw new DuetError('http', `The Duet refused ${code}`);
    }
  }

  /** Free the session (best effort: it expires anyway after 8 s). */
  async disconnect() {
    this.closed = true;
    await this.connecting?.catch(() => {});
    if (!this.connected) {
      return;
    }
    this.connected = false;
    const path = this.mode === 'sbc' ? '/machine/disconnect' : '/rr_disconnect';
    try {
      const response = await this.#request('GET', path);
      await response.body?.cancel();
    } catch {
      // Unreachable: nothing to free.
    }
    this.sessionKey = null;
  }
}
