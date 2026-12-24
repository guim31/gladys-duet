# Duet fixtures

No Duet was available to record these answers. They are written by hand to the
shape of the RepRapFirmware 3.5 object model, field by field, as its tables
declare them (`RepRap.cpp`, `PrintMonitor.cpp`, `Heat.cpp`, `Heater.cpp`,
`Tool.cpp`, `HttpResponder.cpp` for `rr_connect`) and as Duet Software
Framework 3.5 serves them (`DuetWebServer`: `/machine/connect`,
`/machine/status`, the emulated `rr_connect` with `isEmulated`). Only facts
are taken (names, types, units); the values are made up. Addresses use the
documentation range 192.0.2.0/24, MAC addresses are locally administered,
board ids end in `TEST`.

- `model-mini5-standalone.json`: what `rr_model?key=<key>&flags=d99n` gives
  for each key read (`boards`, `heat`, `job`, `network`, `state`, `tools`) on
  an idle Duet 3 Mini 5+ WiFi in standalone mode, one tool (heater 1) and a
  bed (heater 0).
- `model-6hc-sbc.json`: the same keys of `/machine/status` on a Duet 3 MB6HC
  with a Raspberry Pi (SBC mode) in the middle of a print: two tools (IDEX,
  the right one in standby), a bed, a chamber, DSF's `lastFileCancelled` and
  `lastFileAborted`.
- `rr_connect.json`, `rr_connect-emulated.json`: a standalone login with a
  session key, and the one DSF emulates.

`test/helpers/fakeDuet.js` serves them over HTTP the way both modes do,
including the live answer of `rr_model?flags=d99fn` (the fields the firmware
flags `live`, plus the `seqs` counters).
