# Duet3D

Follow your 3D printers built on a **Duet** board (RepRapFirmware 3) from
Gladys: state, progress, layer, temperatures of every nozzle, the bed and the
chamber, and scene triggers at the end of a print or on an emergency stop.
Everything stays on your local network: Gladys talks to the board directly,
through the same HTTP API as its web interface (Duet Web Control).

**Developed without the hardware: feedback welcome.** The integration was
built from the RepRapFirmware and Duet Software Framework sources and their
object model, and tested against a simulator that answers like both modes of
the board. It has not been tried on a real printer yet: tell us on the Gladys
forum how it goes on yours.

## Requirements

- Gladys Assistant 5.1 or later.
- A printer with a Duet board running **RepRapFirmware 3** (3.4 or later
  recommended): Duet 2 WiFi or Ethernet, Duet 3 Mini 5+, Duet 3 MB6HC or
  MB6XD, either **standalone** (the board serves Duet Web Control itself) or
  in **SBC mode** (a Raspberry Pi running Duet Software Framework).
- The board reachable from the Gladys machine (same network, or routed). If
  you open Duet Web Control in a browser, the integration can reach it too.

## Configuration

1. Note the address you type in your browser to open Duet Web Control, for
   instance `192.168.1.50`. A fixed IP address (a DHCP reservation in your
   router) avoids losing the printer later.
2. In Gladys, open the **Configuration** tab of the integration.
3. In **Duet address**, enter that address (a port is allowed:
   `192.168.1.50:8080`). Prefer an IP address: `duet.local` names do not
   resolve inside the integration container.
4. **Password**: only if you set one with `M551` in `config.g` (or in DSF).
   Leave it empty otherwise.
5. A second or third printer: fill **Printer 2** and **Printer 3** the same
   way.
6. **Allow pause, resume and cancel**: off by default. Turn it on to pause,
   resume or cancel a print from the dashboard and the scenes.
7. **Language** sets the language of the feature names and texts the
   integration creates (French by default). Feature names are set when the
   device is added to Gladys.
8. Save. The status of the Configuration screen turns to connected after the
   first answer of the board. **Test the connection** shows the board, the
   firmware version and the mode found.

Then add the printer from the **Discover** tab. The integration finds the
mode by itself (standalone or SBC).

## The printer device

One device per printer, named after the machine name set with `M550` (shown
at the top of Duet Web Control). The integration reads the board every
5 seconds: one light request in standalone mode (only the values that change
often), which also keeps its web session alive. A board that does not answer
is tried again every 30 seconds, and one missed answer is tolerated (a Duet 2
WiFi drops one now and then).

| Feature              | What it shows                                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| State                | Idle, Busy, Printing, Pausing, Paused, Resuming, Cancelling, Simulating, Emergency stop, Powered off, Printer unreachable, Password refused      |
| File                 | The file being printed (`benchy.gcode`), or "No file"                                                                                            |
| Progress             | Percentage of the file read (0 without a print)                                                                                                  |
| Elapsed time         | In minutes                                                                                                                                       |
| Time left            | Estimated by the firmware, in minutes: the slicer estimate first, then the filament and file ones (0 when no print runs)                         |
| Layer                | The layer being printed                                                                                                                          |
| Nozzle, Bed, Chamber | Temperatures, in whole degrees. One nozzle per tool (`Nozzle T0`, `Nozzle T1`… on a printer with several tools); bed and chamber when configured |
| … (target)           | The setpoint the heater works to (active or standby temperature), 0 when it is off; read only                                                    |
| Pause, Resume        | Push buttons, only when commands are allowed                                                                                                     |

There is deliberately no **cancel** button on the device: one tap without
confirmation would ruin a print. Cancelling is offered by the widget (with a
confirmation) and by the scenes. The temperatures and setpoints are read
only, and the integration sends **no heating command at all**: a heater can
never be turned on from Gladys, nor through HomeKit, Alexa or Google. They
are "device temperatures" for Gladys, so they never count in the temperature
of the room.

When commands are turned on or off, or a tool, the bed or the chamber
appears, Gladys offers to update the device in the **Discover** tab.

## Dashboard widget

Add the **3D printer** widget to a dashboard and pick the printer in its
settings. It shows:

- the progress gauge, the time left, the first nozzle and the bed
  temperatures (live);
- the state, the message the printer waits on (a message box, `M117`), the
  file, the layer (`12 / 48`), the elapsed time, the time the print should
  end, the active setpoints;
- when commands are allowed, the buttons that fit the moment: **Pause**
  during a print, **Resume** and **Cancel** (asks for confirmation) once
  paused. RepRapFirmware only cancels a paused print. The **Show the pause,
  resume and cancel buttons** setting hides them on a given dashboard.

## Scene triggers

Under the **Integrations** category of the scene editor. Each can be limited
to one printer.

- **Print started** — variables: printer name, file.
- **Print paused** — from the printer, Duet Web Control, a filament sensor or
  Gladys. Variables: printer name, file, elapsed time, printer message.
- **Print finished** — variables: printer name, file, print time (text, like
  `1 h 05 min`, and in minutes).
- **Print cancelled or aborted** — can be limited to a reason: cancelled (by
  someone; in standalone mode, also an `abort` in the file, which the
  firmware does not tell apart), aborted (emergency stop, restart of the board). Variables:
  printer name, file, print time, reason.
- **Emergency stop or heater fault** — the board halted (`M112`, emergency
  stop button), or a heater went into fault, during a print or not. Can be
  limited to a reason. Variables: printer name, file, reason, description
  ("Heater fault: Bed").

The variables are read in the following actions with, for instance,
`{{triggerEvent.data.file}}` and `{{triggerEvent.data.duration}}`.

## Scene actions

- **Pause, resume or cancel a print** — needs **Allow pause, resume and
  cancel**. Sends `M25`, `M24` or `M0`, the codes of Duet Web Control, so your
  `pause.g`, `resume.g` and `cancel.g` macros run as usual. Returns
  **Applied**: false when there was nothing to pause or resume (the scene goes
  on). Only a paused print can be cancelled, and cancelling cannot be undone.
- **Read the printer state** — returns a ready-made **Sentence** to send or
  say ("Voron: Printing, benchy.gcode, 37 %, 1 h 05 min left."), and the
  values to test in the following actions: state (`printing`, `paused`,
  `idle`…), state as shown, file, progress, time left in minutes.

## Scene examples

- **Print finished → notification**: trigger Print finished, action "Send a
  message": `{{triggerEvent.data.file}} done in {{triggerEvent.data.duration}}`.
- **Filament runout → call someone**: trigger Print paused, action "Send a
  message": `The printer paused: {{triggerEvent.data.message}}`.
- **Heater fault → cut the power**: trigger Emergency stop or heater fault,
  then turn off the smart plug of the printer.
- **Where is my print?**: a "Read the printer state" action, then "Send a
  message" with its sentence, on a button or every hour during a print.

## Troubleshooting

- **The Duet does not answer**: open Duet Web Control from a browser on the
  same network, with the same address. Use an IP address rather than a
  `.local` name.
- **Password refused**: the password is the one of `M551` in `config.g`
  (standalone) or of DSF (SBC mode). Without `M551`, leave the field empty.
- **No free HTTP session**: a standalone board accepts 8 web sessions at
  once. Close the Duet Web Control tabs left open on other devices.
- **No Duet with RepRapFirmware 3 at this address**: RepRapFirmware 2 has no
  object model and is not supported; check the address.
- **The values move slowly**: the board is read every 5 seconds; a state
  shorter than that may be missed.
- Logs: in the integration page of Gladys, or `docker logs` on the host.
  `LOG_LEVEL=debug` shows the detail. The password never appears in the logs.
  A board with event logging (`M929`) writes a line when the integration logs
  in: at start, and after the board was unreachable.

## Limits

- Up to three printers.
- No file upload, no print start from Gladys, no temperature or G-code
  command, no webcam, no thumbnails.
- With several heaters on one tool, the first one is shown.
- A command counts as done once the printer shows the state it leads to
  (pausing, resuming, cancelling): if that takes more than 5 seconds, Gladys
  shows an error, even if the printer acts later.
- One session of the board is used as long as the integration runs (8 at
  most in standalone mode).
- Developed without the hardware: feedback welcome.
- Not affiliated with Duet3D Ltd. Duet and Duet3D are trademarks of Duet3D
  Ltd.
