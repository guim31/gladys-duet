# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Added

- Duet 3D printers (RepRapFirmware 3) in Gladys, standalone or in SBC mode
  (Duet Software Framework), up to three, found by their address: the mode
  is detected by itself.
- One device per printer: state, file, progress, elapsed and remaining time,
  layer, the temperature and setpoint of each tool's nozzle, of the bed and of
  the chamber (read only: the integration never heats anything).
- Pause, resume and cancel, off by default (an option of the configuration):
  pause and resume buttons on the device, buttons in the widget (cancel with a
  confirmation, a paused print only), and a scene action.
- "3D printer" dashboard widget: progress, time left, temperatures, state,
  message of the printer, file, layer, end time, setpoints.
- Scene triggers: print started, paused, finished, cancelled or aborted,
  emergency stop or heater fault.
- Scene action "Read the printer state": a ready-made sentence and its values.
- "Test the connection" action: board, firmware version and mode of each
  printer.
- Every text in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-duet/commits/main
