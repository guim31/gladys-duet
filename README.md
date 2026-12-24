# Duet3D for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com) that
follows 3D printers built on a **Duet** board (RepRapFirmware 3), over the
local network, through the HTTP API of Duet Web Control: standalone boards and
boards driven by a Raspberry Pi (SBC mode, Duet Software Framework).

> **Developed without the hardware: feedback welcome.** The integration was
> built from the RepRapFirmware and Duet Software Framework sources (their
> HTTP handlers and object model tables), and tested against a simulator that
> answers like both modes of the board. It has not run on a real printer yet:
> please report what works and what does not in the
> [issues](https://github.com/guim31/gladys-duet/issues).

## Features

- **One device per printer** (up to three): state, file, progress, elapsed and
  remaining time, layer, the temperature and setpoint of every tool's nozzle,
  of the bed and of the chamber, and **Pause** and **Resume** buttons when
  commands are allowed.
- **Safe by design**: commands (pause, resume, cancel) are off until the user
  allows them; the temperatures are read only and the integration sends no
  heating command at all; there is no cancel button on the device (one tap
  would ruin a print).
- **3D printer dashboard widget**: progress gauge, time left, temperatures,
  state, the message the printer waits on, file, layer, end time, setpoints,
  and pause, resume or cancel (with a confirmation) when allowed.
- **Scene triggers**: print started, paused (filament runout, pause from the
  printer…), finished, cancelled or aborted (with its reason), emergency stop
  or heater fault.
- **Scene actions**: pause, resume or cancel a print; read the printer state as
  a ready-made sentence and values.
- Every text in English, French, German and Spanish.

## Requirements

- Gladys Assistant 5.1 or later.
- A Duet 2, Duet 3 Mini 5+ or Duet 3 MB6HC/MB6XD running RepRapFirmware 3
  (3.4 or later recommended), standalone or with an SBC, reachable from the
  Gladys machine. RepRapFirmware 2 is not supported (no object model).

## Installation

1. In Gladys, open **Integrations → Install from GitHub** and enter
   `https://github.com/guim31/gladys-duet` (or find **Duet3D** in the catalog).
2. In **Configuration**, enter the address of the board (the one of Duet Web
   Control) and its password if you set one with `M551`, then save.
3. Add the printer from the **Discover** tab.

The user guide is in [`docs/en.md`](docs/en.md) (also in
[French](docs/fr.md), [German](docs/de.md) and [Spanish](docs/es.md)); Gladys
links it from the Configuration screen.

## How it works

- The mode is found at the first connection: `rr_connect` answers on a
  standalone board; a DSF that emulates it says `isEmulated`, and an older one
  serves a web page: the integration then uses DSF's own API
  (`/machine/connect`, `/machine/status`, `/machine/code`).
- Standalone: a session key (`X-Session-Key`), read every 5 s with
  `rr_model?flags=d99fn` (the values the firmware flags live, and the `seqs`
  counters); a key whose counter moved (`job`, `heat`, `tools`, `state`,
  `network`, `boards`) is read again with `rr_model?key=…`. Reading every 5 s
  keeps the session alive (it expires after 8 s), so the board does not log a
  new login each time. An expired session is opened again once, a 501 (no
  buffer left) is a transient error, and one missed read is tolerated.
- SBC: the whole object model every 5 s, with DSF's session key.
- Commands are the codes of Duet Web Control: `M25` (pause), `M24` (resume),
  `M0` (cancel, a paused print only, as the firmware requires), so the user's
  `pause.g`, `resume.g` and `cancel.g` macros run. They are refused before
  being sent when they make no sense in the current state.
- Scene events come from two successive readings (the last answer before a
  loss of connection counts, and so does the last one before a power loss,
  `off`). DSF's `lastFileCancelled` and `lastFileAborted` tell how a print
  ended; a standalone board keeps the print time of a completed print in
  `job.lastDuration`, 0 for a stopped one. An emergency stop or a board
  restart aborts the print.
- A command reads the state first (the last read may be 5 s old), then waits
  for the state it leads to: neither `rr_gcode` nor an asynchronous
  `/machine/code` reports a refused code.
- Only changed states are published (whole degrees, whole minutes), unchanged
  ones every 12 hours, and everything again when a device is added. The
  devices are published with `should_poll: false`: Gladys does not poll them.
- What each printer has (name, tools, bed, chamber) is kept in
  `/data/duet-state.json`, so a Gladys restart while the printer is off still
  publishes the same device. The session is freed (`rr_disconnect`,
  `/machine/disconnect`) when the integration stops.

## Limitations

- No file upload, no print start, no temperature or G-code command, no
  webcam, no thumbnails.
- The board is read, not pushed: a state shorter than 5 seconds may be
  missed. A command is confirmed by the state it leads to,
  awaited 5 seconds.
- The integration keeps one of the 8 web sessions of a standalone board.

## Development

Node.js 22+, ESM, no build step. The only runtime dependency is
[`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js).

```bash
npm install
npm test              # node --test: unit tests + simulated Duets over HTTP
npm run lint
npm run format:check
npx github:GladysAssistant/integration-store .   # store validator
node tools/simulator.js   # a simulated Duet on port 8080 (password pass-for-tests)
DUET_MODE=sbc node tools/simulator.js            # the same in SBC mode
```

```
index.js                SDK wiring (src/app.js registers the handlers)
src/hub.js              printers, states, connection status, scene events, commands
src/printer.js          one printer: reading loop, events, commands
src/devices.js          printer -> Gladys device, snapshot -> states
src/duet/client.js      HTTP client: mode detection, sessions, object model, codes
src/duet/model.js       reading the object model, print events
src/widgets.js          "3D printer" dashboard widget
src/scenes.js           scene actions
src/texts.js            every text, in four languages
test/                   node --test; the SDK's fake Gladys, simulated Duets
test/fixtures/duet/     object model answers (see its README)
```

`test/gladys-rules.test.js` checks every discovered device against the
category/type table extracted from the Gladys core.

To run it outside Gladys:

```bash
GLADYS_HOST_API_URL="http://localhost:1443" \
GLADYS_INTEGRATION_TOKEN="<token>" \
GLADYS_INTEGRATION_SELECTOR="duet" \
DUET_DATA_DIR=./data \
npm start
```

Releases are made by the **Release** workflow (Actions → Release); never edit
the versions by hand. A hand-pushed `vX.Y.Z` tag also builds the image and the
GitHub Release, but then `version` in `package.json` and in the manifest (with
the `docker_image` tag) must be bumped and committed before tagging. See
[`CLAUDE.md`](CLAUDE.md) for the project rules.

## Credits

- [RepRapFirmware](https://github.com/Duet3D/RepRapFirmware) and
  [Duet Software Framework](https://github.com/Duet3D/DuetSoftwareFramework)
  (GPL-3.0), by Duet3D: read for facts only (HTTP requests and answers,
  session rules, object model fields, the G-codes Duet Web Control sends); no
  code copied.
- The cover shows the Duet3D drop logo, taken from
  [Duet Web Control](https://github.com/Duet3D/DuetWebControl)
  (`src/assets/logo.svg`), drawn in white on the brand blue.
- Home Assistant has no Duet integration in its core; the set of sensors and
  the safety rules follow the guim31 integrations for OctoPrint, Moonraker and
  PrusaLink.

## Disclaimer

This project is not affiliated with, endorsed or sponsored by Duet3D Ltd. Duet
and Duet3D are trademarks of Duet3D Ltd.

## License

Apache-2.0
