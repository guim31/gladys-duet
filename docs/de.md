# Duet3D

Verfolge deine 3D-Drucker mit **Duet**-Platine (RepRapFirmware 3) in Gladys:
Status, Fortschritt, Schicht, Temperaturen jeder Düse, des Druckbetts und des
Bauraums, und Szenen-Auslöser am Ende eines Drucks oder bei einem Notstopp.
Alles bleibt in deinem lokalen Netzwerk: Gladys spricht direkt mit der
Platine, über dieselbe HTTP-API wie ihre Weboberfläche (Duet Web Control).

**Ohne die Hardware entwickelt: Rückmeldungen willkommen.** Die Integration
wurde anhand der Quellen von RepRapFirmware und Duet Software Framework und
ihres Objektmodells gebaut und gegen einen Simulator getestet, der wie beide
Modi der Platine antwortet. Die Integration wurde noch nicht an einem echten Drucker ausprobiert: Erzähl uns im Gladys-Forum, wie sie bei dir läuft.

## Voraussetzungen

- Gladys Assistant 5.1 oder neuer.
- Ein Drucker mit Duet-Platine unter **RepRapFirmware 3** (3.4 oder neuer
  empfohlen): Duet 2 WiFi oder Ethernet, Duet 3 Mini 5+, Duet 3 MB6HC oder
  MB6XD, entweder **eigenständig** (die Platine liefert Duet Web Control
  selbst) oder im **SBC-Modus** (ein Raspberry Pi mit Duet Software
  Framework).
- Die Platine vom Gladys-Rechner aus erreichbar (gleiches Netzwerk oder
  geroutet). Wenn du Duet Web Control im Browser öffnen kannst, erreicht sie
  auch die Integration.

## Konfiguration

1. Notiere die Adresse, die du im Browser eingibst, um Duet Web Control zu
   öffnen, zum Beispiel `192.168.1.50`. Eine feste IP-Adresse (eine
   DHCP-Reservierung im Router) verhindert, dass der Drucker später verloren
   geht.
2. Öffne in Gladys den Tab **Konfiguration** der Integration.
3. Gib unter **Adresse der Duet** diese Adresse ein (ein Port ist erlaubt:
   `192.168.1.50:8080`). Nimm lieber eine IP-Adresse: Namen wie `duet.local`
   werden im Container der Integration nicht aufgelöst.
4. **Passwort**: nur wenn du eines mit `M551` in der `config.g` (oder in DSF)
   gesetzt hast. Sonst leer lassen.
5. Ein zweiter oder dritter Drucker: Fülle **Drucker 2** und **Drucker 3**
   genauso aus.
6. **Pausieren, Fortsetzen und Abbrechen erlauben**: standardmäßig aus.
   Schalte es ein, um einen Druck über das Dashboard und die Szenen zu
   pausieren, fortzusetzen oder abzubrechen.
7. **Sprache** legt die Sprache der Funktionsnamen und Texte fest, die die
   Integration erzeugt (standardmäßig Französisch). Die Funktionsnamen werden
   beim Hinzufügen des Geräts zu Gladys festgelegt.
8. Speichere. Der Status des Konfigurationsbildschirms wechselt nach der
   ersten Antwort der Platine auf verbunden. **Verbindung testen** zeigt die
   Platine, die Firmware-Version und den gefundenen Modus.

Füge den Drucker dann über den Tab **Entdecken** hinzu. Die Integration
findet den Modus selbst (eigenständig oder SBC).

## Das Druckergerät

Ein Gerät pro Drucker, benannt nach dem mit `M550` gesetzten Maschinennamen
(oben in Duet Web Control angezeigt). Die Integration liest die Platine alle
5 Sekunden: eine leichte Anfrage im eigenständigen Modus (nur die Werte, die
sich oft ändern), die auch ihre Web-Sitzung offen hält. Eine Platine, die
nicht antwortet, wird alle 30 Sekunden erneut versucht, und eine verpasste
Antwort wird toleriert (eine Duet 2 WiFi verliert ab und zu eine).

| Funktion                 | Was sie zeigt                                                                                                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status                   | Inaktiv, Beschäftigt, Druckt, Wird pausiert, Pausiert, Wird fortgesetzt, Wird abgebrochen, Simulation, Notstopp, Ausgeschaltet, Drucker nicht erreichbar, Passwort abgelehnt |
| Datei                    | Die gedruckte Datei (`benchy.gcode`) oder „Keine Datei“                                                                                                                      |
| Fortschritt              | Prozentsatz der gelesenen Datei (0 ohne Druck)                                                                                                                               |
| Verstrichene Zeit        | In Minuten                                                                                                                                                                   |
| Restzeit                 | Von der Firmware geschätzt, in Minuten: zuerst die Schätzung des Slicers, dann die von Filament und Datei (0 ohne Druck)                                                     |
| Schicht                  | Die gerade gedruckte Schicht                                                                                                                                                 |
| Düse, Druckbett, Bauraum | Temperaturen in ganzen Grad. Eine Düse pro Werkzeug (`Düse T0`, `Düse T1`… bei einem Drucker mit mehreren Werkzeugen); Druckbett und Bauraum, wenn eingerichtet              |
| … (Soll)                 | Die Solltemperatur der Heizung (aktive oder Standby-Temperatur), 0 wenn sie aus ist; nur lesbar                                                                              |
| Pausieren, Fortsetzen    | Taster, nur wenn Befehle erlaubt sind                                                                                                                                        |

Am Gerät gibt es absichtlich keine **Abbrechen**-Taste: Ein Tippen ohne
Bestätigung würde einen Druck ruinieren. Abbrechen bieten das Widget (mit
Bestätigung) und die Szenen. Temperaturen und Sollwerte sind nur lesbar, und
die Integration sendet **überhaupt keinen Heizbefehl**: Eine Heizung kann nie
über Gladys eingeschaltet werden, auch nicht über HomeKit, Alexa oder Google.
Für Gladys sind es „Gerätetemperaturen“, sie zählen also nie zur
Raumtemperatur.

Wenn Befehle ein- oder ausgeschaltet werden oder ein Werkzeug, das Druckbett
oder der Bauraum hinzukommt, bietet Gladys im Tab **Entdecken** an, das Gerät
zu aktualisieren.

## Dashboard-Widget

Füge das Widget **3D-Drucker** zu einem Dashboard hinzu und wähle den Drucker
in seinen Einstellungen. Es zeigt:

- die Fortschrittsanzeige, die Restzeit, die Temperaturen der ersten Düse und
  des Druckbetts (live);
- den Status, die Meldung, auf die der Drucker wartet (ein Dialog, `M117`),
  die Datei, die Schicht (`12 / 48`), die verstrichene Zeit, die voraussichtliche
  Endzeit, die aktiven Sollwerte;
- wenn Befehle erlaubt sind, die passenden Tasten: **Pausieren** während eines
  Drucks, **Fortsetzen** und **Abbrechen** (mit Bestätigung) im pausierten
  Zustand. RepRapFirmware bricht nur einen pausierten Druck ab. Die
  Einstellung **Tasten für Pause, Fortsetzen und Abbruch zeigen** blendet sie
  auf einem bestimmten Dashboard aus.

## Szenen-Auslöser

In der Kategorie **Integrationen** des Szenen-Editors. Jeder lässt sich auf
einen Drucker beschränken.

- **Druck gestartet** — Variablen: Druckername, Datei.
- **Druck pausiert** — am Drucker, in Duet Web Control, durch einen
  Filamentsensor oder Gladys. Variablen: Druckername, Datei, verstrichene
  Zeit, Druckermeldung.
- **Druck fertig** — Variablen: Druckername, Datei, Druckdauer (als Text, wie
  `1 Std. 05 Min.`, und in Minuten).
- **Druck abgebrochen** — lässt sich auf einen Grund beschränken:
  abgebrochen (von jemandem; im
  eigenständigen Modus auch ein `abort` in der Datei, den die Firmware nicht
  unterscheidet), unterbrochen (Notstopp, Neustart der Platine).
  Variablen: Druckername, Datei, Druckdauer, Grund.
- **Notstopp oder Heizungsfehler** — die Platine hat einen Notstopp
  ausgeführt (`M112`, Notstopp-Taste) oder eine Heizung meldet einen Fehler,
  beim Drucken oder nicht. Lässt sich auf einen Grund beschränken. Variablen:
  Druckername, Datei, Grund, Beschreibung („Heizungsfehler: Druckbett“).

Die Variablen liest du in den folgenden Aktionen zum Beispiel mit
`{{triggerEvent.data.file}}` und `{{triggerEvent.data.duration}}`.

## Szenen-Aktionen

- **Druck pausieren, fortsetzen oder abbrechen** — braucht **Pausieren,
  Fortsetzen und Abbrechen erlauben**. Sendet `M25`, `M24` oder `M0`, die
  Codes von Duet Web Control: Deine Makros `pause.g`, `resume.g` und
  `cancel.g` laufen wie gewohnt. Gibt **Angewendet**: false zurück, wenn es
  nichts zu pausieren oder fortzusetzen gab (die Szene läuft weiter). Nur ein
  pausierter Druck lässt sich abbrechen, und Abbrechen ist endgültig.
- **Druckerstatus lesen** — gibt einen fertigen **Satz** zum Senden oder
  Vorlesen zurück („Voron: Druckt, benchy.gcode, 37 %, noch 1 Std. 05 Min.“)
  und die Werte zum Prüfen in den folgenden Aktionen: Status (`printing`,
  `paused`, `idle`…), Status wie angezeigt, Datei, Fortschritt, Restzeit in
  Minuten.

## Szenen-Beispiele

- **Druck fertig → Benachrichtigung**: Auslöser Druck fertig, Aktion
  „Nachricht senden“:
  `{{triggerEvent.data.file}} fertig in {{triggerEvent.data.duration}}`.
- **Filament leer → jemanden rufen**: Auslöser Druck pausiert, Aktion
  „Nachricht senden“:
  `Der Drucker hat pausiert: {{triggerEvent.data.message}}`.
- **Heizungsfehler → Strom abschalten**: Auslöser Notstopp oder
  Heizungsfehler, dann die smarte Steckdose des Druckers ausschalten.
- **Wie weit ist mein Druck?**: eine Aktion „Druckerstatus lesen“, dann
  „Nachricht senden“ mit ihrem Satz, auf Knopfdruck oder stündlich während
  eines Drucks.

## Fehlerbehebung

- **Die Duet antwortet nicht**: Öffne Duet Web Control in einem Browser im
  selben Netzwerk, mit derselben Adresse. Nimm lieber eine IP-Adresse als
  einen `.local`-Namen.
- **Passwort abgelehnt**: Es ist das von `M551` in der `config.g`
  (eigenständig) oder das von DSF (SBC-Modus). Ohne `M551` das Feld leer
  lassen.
- **Keine freie HTTP-Sitzung**: Eine eigenständige Platine nimmt 8
  Web-Sitzungen gleichzeitig an. Schließe Duet-Web-Control-Tabs, die auf
  anderen Geräten offen geblieben sind.
- **Keine Duet mit RepRapFirmware 3 unter dieser Adresse**: RepRapFirmware 2
  hat kein Objektmodell und wird nicht unterstützt; prüfe die Adresse.
- **Die Werte ändern sich langsam**: Die Platine wird alle 5 Sekunden
  gelesen; ein kürzerer Zustand kann übersehen werden.
- Protokolle: auf der Seite der Integration in Gladys oder mit `docker logs`
  auf dem Host. `LOG_LEVEL=debug` zeigt die Details. Das Passwort erscheint
  nie in den Protokollen. Eine Platine mit Ereignisprotokoll (`M929`) schreibt
  eine Zeile, wenn sich die Integration anmeldet: beim Start und nachdem die
  Platine nicht erreichbar war.

## Grenzen

- Bis zu drei Drucker.
- Kein Datei-Upload, kein Druckstart aus Gladys, kein Temperatur- oder
  G-Code-Befehl, keine Webcam, keine Vorschaubilder.
- Bei mehreren Heizungen an einem Werkzeug wird die erste angezeigt.
- Ein Befehl gilt als ausgeführt, sobald der Drucker den Status zeigt, zu dem
  er führt (wird pausiert, wird fortgesetzt, wird abgebrochen): Dauert das
  länger als 5 Sekunden, zeigt Gladys einen Fehler, auch wenn der Drucker
  danach reagiert.
- Eine Sitzung der Platine bleibt belegt, solange die Integration läuft
  (höchstens 8 im eigenständigen Modus).
- Ohne die Hardware entwickelt: Rückmeldungen willkommen.
- Nicht mit Duet3D Ltd verbunden. Duet und Duet3D sind Marken von Duet3D Ltd.
