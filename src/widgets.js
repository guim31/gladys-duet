// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `printer`, "3D printer".
//
// The Gladys device box already lists every feature. What the widget adds:
// the print at a glance (progress gauge, time left, temperatures as live
// tiles), the layer, when it will finish, the message the printer waits on,
// and — when the user allowed commands — the buttons that matter in the
// current state: pause while printing, resume or cancel (with a
// confirmation) once paused, as RepRapFirmware only cancels a paused print.
// No heating button: this integration never heats anything.
//
// Budget (8 components): one gauge, three tiles, one status list, two
// buttons at most — 7. No button opens a form, so Gladys 5.1 is enough.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { deviceIds, heaterKeys } from './devices.js';
import { hasJob, isKnown } from './duet/model.js';
import { CommandError, WIDGET_KEY } from './hub.js';
import { DONE_TEXT, STATE_LABELS, formatDuration, heaterName } from './texts.js';

export { WIDGET_KEY };

export const TEXT = {
  pick: {
    en: 'Choose a Duet printer in the widget settings.',
    fr: 'Choisissez une imprimante Duet dans les réglages du widget.',
    de: 'Wähle einen Duet-Drucker in den Widget-Einstellungen.',
    es: 'Elija una impresora Duet en los ajustes del widget.',
  },
  unknown: {
    en: 'This printer is not configured in the Duet integration anymore.',
    fr: "Cette imprimante n'est plus configurée dans l'intégration Duet.",
    de: 'Dieser Drucker ist in der Duet-Integration nicht mehr eingerichtet.',
    es: 'Esta impresora ya no está configurada en la integración Duet.',
  },
  waiting: {
    en: 'Waiting for the printer to answer.',
    fr: "En attente d'une réponse de l'imprimante.",
    de: 'Warte auf eine Antwort des Druckers.',
    es: 'Esperando la respuesta de la impresora.',
  },
  progress: { en: 'Progress', fr: 'Progression', de: 'Fortschritt', es: 'Progreso' },
  left: { en: 'Time left', fr: 'Restant', de: 'Restzeit', es: 'Restante' },
  state: { en: 'State', fr: 'État', de: 'Status', es: 'Estado' },
  file: { en: 'File', fr: 'Fichier', de: 'Datei', es: 'Archivo' },
  layer: { en: 'Layer', fr: 'Couche', de: 'Schicht', es: 'Capa' },
  elapsed: { en: 'Elapsed', fr: 'Écoulé', de: 'Verstrichen', es: 'Transcurrido' },
  finish: { en: 'Ends at', fr: 'Fin vers', de: 'Fertig um', es: 'Termina a las' },
  targets: { en: 'Targets', fr: 'Consignes', de: 'Solltemperaturen', es: 'Consignas' },
  message: { en: 'Message', fr: 'Message', de: 'Meldung', es: 'Mensaje' },
  pause: { en: 'Pause', fr: 'Pause', de: 'Pausieren', es: 'Pausar' },
  resume: { en: 'Resume', fr: 'Reprendre', de: 'Fortsetzen', es: 'Reanudar' },
  cancel: { en: 'Cancel', fr: 'Annuler', de: 'Abbrechen', es: 'Cancelar' },
};

const STATE_COLORS = {
  unreachable: WIDGET_COLORS.DANGER,
  unauthorized: WIDGET_COLORS.DANGER,
  halted: WIDGET_COLORS.DANGER,
  idle: WIDGET_COLORS.NEUTRAL,
  off: WIDGET_COLORS.NEUTRAL,
  busy: WIDGET_COLORS.INFO,
  simulating: WIDGET_COLORS.INFO,
  printing: WIDGET_COLORS.PRIMARY,
  resuming: WIDGET_COLORS.PRIMARY,
  pausing: WIDGET_COLORS.WARNING,
  paused: WIDGET_COLORS.WARNING,
  cancelling: WIDGET_COLORS.WARNING,
};

export const WIDGET_ACTIONS = ['pause', 'resume', 'cancel'];

const pick = (table, language) => table[language] ?? table.en;
const textOnly = (text, ttl = 60) => ({
  ttl_seconds: ttl,
  components: [{ type: 'text', variant: 'body', text }],
});

function temperatureText(celsius, units) {
  const value = units === 'us' ? Math.round((celsius * 9) / 5 + 32) : Math.round(celsius);
  return `${value} °${units === 'us' ? 'F' : 'C'}`;
}

function clockTime(date, language) {
  try {
    return date.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

function button(language, key, icon, extra = {}) {
  return { type: 'button', label: pick(TEXT[key], language), icon, action: { key }, ...extra };
}

/** The buttons of the current state (none without the permission). */
function buttons(state, language) {
  if (state === 'printing') {
    return [button(language, 'pause', 'pause')];
  }
  if (state === 'paused') {
    const cancel = button(language, 'cancel', 'x-circle', { style: 'danger' });
    cancel.action.confirm = true;
    return [button(language, 'resume', 'play'), cancel];
  }
  return [];
}

/**
 * The widget content for a printer.
 * @param {object} hub
 * @param {{ settings?: object, language?: string, units?: string }} request
 */
export function buildContent(hub, { settings = {}, language = 'en', units = 'metric' }) {
  const lang = STATE_LABELS[language] ? language : 'en';
  if (typeof settings.device !== 'string' || settings.device === '') {
    return textOnly(pick(TEXT.pick, lang), 300);
  }
  const printer = [...hub.printers.values()].find(
    (p) => deviceIds(hub.gladys, p.slot).device === settings.device,
  );
  if (!printer) {
    return textOnly(pick(TEXT.unknown, lang), 300);
  }
  if (!printer.capabilities) {
    return textOnly(pick(TEXT.waiting, lang), 30);
  }
  const ids = deviceIds(hub.gladys, printer.slot);
  const snapshot = printer.link.snapshot;
  const job = hasJob(snapshot.state);
  const known = isKnown(snapshot.state);
  const heaters = heaterKeys(printer.capabilities);
  const single = printer.capabilities.tools.length === 1;
  const components = [
    {
      type: 'gauge',
      label: pick(TEXT.progress, lang),
      device_feature: ids.feature('progress'),
      color: WIDGET_COLORS.PRIMARY,
    },
    { type: 'value', label: pick(TEXT.left, lang), device_feature: ids.feature('time_left') },
  ];
  // Two temperature tiles: the first nozzle and the bed (or the next heater).
  for (const key of heaters.filter((k) => k !== 'chamber').slice(0, 1)) {
    components.push({
      type: 'value',
      label: heaterName(key, lang, true),
      device_feature: ids.feature(`${key}_temperature`),
    });
  }
  const second = heaters.includes('bed') ? 'bed' : heaters[1];
  if (second && components.length < 4) {
    components.push({
      type: 'value',
      label: heaterName(second, lang, single),
      device_feature: ids.feature(`${second}_temperature`),
    });
  }

  const items = [
    {
      label: pick(TEXT.state, lang),
      value: STATE_LABELS[lang][snapshot.state].slice(0, 40),
      color: STATE_COLORS[snapshot.state],
    },
  ];
  if (known && snapshot.message) {
    items.push({
      label: pick(TEXT.message, lang),
      value: snapshot.message.slice(0, 40),
      icon: 'alert-triangle',
      color: WIDGET_COLORS.WARNING,
    });
  }
  if (known && job && snapshot.file) {
    items.push({ label: pick(TEXT.file, lang), value: snapshot.file.slice(0, 40), icon: 'file' });
  }
  if (known && job && snapshot.layer !== null) {
    const value = snapshot.layers ? `${snapshot.layer} / ${snapshot.layers}` : snapshot.layer;
    items.push({ label: pick(TEXT.layer, lang), value, icon: 'layers' });
  }
  if (known && job && snapshot.printTime !== null) {
    items.push({
      label: pick(TEXT.elapsed, lang),
      value: formatDuration(snapshot.printTime, lang),
      icon: 'clock',
    });
  }
  if (snapshot.state === 'printing' && snapshot.timeLeft !== null) {
    items.push({
      label: pick(TEXT.finish, lang),
      value: clockTime(new Date(hub.now() + snapshot.timeLeft * 1000), lang),
      icon: 'flag',
    });
  }
  if (known) {
    const targets = heaters
      .map((key) => snapshot.heaters[key]?.target)
      .filter((value) => typeof value === 'number' && value > 0)
      .map((value) => temperatureText(value, units));
    if (targets.length > 0) {
      items.push({
        label: pick(TEXT.targets, lang),
        value: targets.join(' / ').slice(0, 40),
        icon: 'thermometer',
      });
    }
  }
  components.push({ type: 'status', items });

  if (known && hub.allowControl && settings.show_buttons !== false) {
    components.push(...buttons(snapshot.state, lang));
  }

  return { ttl_seconds: job ? 30 : 300, components };
}

export const WIDGETS = {
  [WIDGET_KEY]: {
    get(hub, request) {
      return buildContent(hub, request ?? {});
    },

    /**
     * Resolves the toast (the widget action receives no language: all four);
     * a refusal throws its CommandError, shown in red.
     */
    async action(hub, { actionKey, settings = {} }) {
      if (!WIDGET_ACTIONS.includes(actionKey)) {
        throw new CommandError('unknown_command');
      }
      await hub.command(settings.device, actionKey);
      return DONE_TEXT[actionKey];
    },
  },
};
