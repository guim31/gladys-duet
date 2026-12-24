// -----------------------------------------------------------------------------
// Every text the container produces, in the four languages of the Gladys
// interface. German says "du", Spanish "usted" (test/i18n.test.js).
// A device integration never receives the user's language: the `language`
// field of the configuration picks one (default: French).
// -----------------------------------------------------------------------------

/** An error whose message Gladys shows in red, in the user's language. */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

/** Feature names, frozen when the device is added to Gladys. */
export const NAMES = {
  en: {
    state: 'State',
    file: 'File',
    progress: 'Progress',
    elapsed: 'Elapsed time',
    left: 'Time left',
    layer: 'Layer',
    nozzle: 'Nozzle',
    bed: 'Bed',
    chamber: 'Chamber',
    target: 'target',
    pause: 'Pause',
    resume: 'Resume',
  },
  fr: {
    state: 'État',
    file: 'Fichier',
    progress: 'Progression',
    elapsed: 'Temps écoulé',
    left: 'Temps restant',
    layer: 'Couche',
    nozzle: 'Buse',
    bed: 'Plateau',
    chamber: 'Caisson',
    target: 'consigne',
    pause: 'Pause',
    resume: 'Reprise',
  },
  de: {
    state: 'Status',
    file: 'Datei',
    progress: 'Fortschritt',
    elapsed: 'Verstrichene Zeit',
    left: 'Restzeit',
    layer: 'Schicht',
    nozzle: 'Düse',
    bed: 'Druckbett',
    chamber: 'Bauraum',
    target: 'Soll',
    pause: 'Pausieren',
    resume: 'Fortsetzen',
  },
  es: {
    state: 'Estado',
    file: 'Archivo',
    progress: 'Progreso',
    elapsed: 'Tiempo transcurrido',
    left: 'Tiempo restante',
    layer: 'Capa',
    nozzle: 'Boquilla',
    bed: 'Cama',
    chamber: 'Cámara',
    target: 'consigna',
    pause: 'Pausar',
    resume: 'Reanudar',
  },
};

/** The `state` feature (text), one label per state of src/duet/model.js. */
export const STATE_LABELS = {
  en: {
    unreachable: 'Printer unreachable',
    unauthorized: 'Password refused',
    idle: 'Idle',
    busy: 'Busy',
    off: 'Powered off',
    halted: 'Emergency stop',
    printing: 'Printing',
    pausing: 'Pausing',
    paused: 'Paused',
    resuming: 'Resuming',
    cancelling: 'Cancelling',
    simulating: 'Simulating',
  },
  fr: {
    unreachable: 'Imprimante injoignable',
    unauthorized: 'Mot de passe refusé',
    idle: 'Au repos',
    busy: 'Occupée',
    off: 'Hors tension',
    halted: "Arrêt d'urgence",
    printing: 'Impression',
    pausing: 'Mise en pause',
    paused: 'En pause',
    resuming: 'Reprise',
    cancelling: 'Annulation',
    simulating: 'Simulation',
  },
  de: {
    unreachable: 'Drucker nicht erreichbar',
    unauthorized: 'Passwort abgelehnt',
    idle: 'Inaktiv',
    busy: 'Beschäftigt',
    off: 'Ausgeschaltet',
    halted: 'Notstopp',
    printing: 'Druckt',
    pausing: 'Wird pausiert',
    paused: 'Pausiert',
    resuming: 'Wird fortgesetzt',
    cancelling: 'Wird abgebrochen',
    simulating: 'Simulation',
  },
  es: {
    unreachable: 'Impresora inaccesible',
    unauthorized: 'Contraseña rechazada',
    idle: 'En reposo',
    busy: 'Ocupada',
    off: 'Apagada',
    halted: 'Parada de emergencia',
    printing: 'Imprimiendo',
    pausing: 'Pausando',
    paused: 'En pausa',
    resuming: 'Reanudando',
    cancelling: 'Cancelando',
    simulating: 'Simulación',
  },
};

/** Text features never take an empty text. */
export const NO_FILE = {
  en: 'No file',
  fr: 'Aucun fichier',
  de: 'Keine Datei',
  es: 'Ningún archivo',
};

const pad = (minutes) => String(minutes).padStart(2, '0');

/** Durations: "1 h 05 min" and its translations. */
export const DURATION = {
  en: { hours: (h, m) => `${h} h ${pad(m)} min`, minutes: (m) => `${m} min` },
  fr: { hours: (h, m) => `${h} h ${pad(m)} min`, minutes: (m) => `${m} min` },
  de: { hours: (h, m) => `${h} Std. ${pad(m)} Min.`, minutes: (m) => `${m} Min.` },
  es: { hours: (h, m) => `${h} h ${pad(m)} min`, minutes: (m) => `${m} min` },
};

export function formatDuration(seconds, language) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '';
  }
  const table = DURATION[language] ?? DURATION.en;
  const total = Math.round(seconds / 60);
  if (total < 60) {
    return table.minutes(total);
  }
  return table.hours(Math.floor(total / 60), total % 60);
}

/** The name of a heater key (`tool1`, `bed`, `chamber`, `heater3`). */
export function heaterName(key, language, single = false) {
  const names = NAMES[language] ?? NAMES.en;
  if (key === 'bed' || key === 'chamber') {
    return names[key];
  }
  if (key.startsWith('tool')) {
    return single ? names.nozzle : `${names.nozzle} T${key.slice(4)}`;
  }
  return key.replace('heater', 'H');
}

/** Why a command was refused; shown in red by Gladys. */
export const COMMAND_ERRORS = {
  en: {
    not_printing: 'No print in progress.',
    not_paused: 'The print is not paused.',
    already_paused: 'The print is already paused.',
    pause_first: 'Pause the print first: the Duet only cancels a paused print.',
    busy: 'The printer is pausing or resuming: try again in a moment.',
    unreachable: 'The printer does not answer.',
    unauthorized: 'The Duet refused the password.',
    unknown_device: 'This printer is not configured in the integration anymore.',
    control_disabled: 'Commands are off: enable them in the configuration of the integration.',
    command_failed: 'The Duet refused the command.',
    not_confirmed: 'Command sent, but the printer did not change state: check it.',
    unknown_command: 'Unknown command.',
    pause_pending:
      'Pause sent, not seen yet: the printer pauses once its current macro (heating, tool change) ends.',
  },
  fr: {
    not_printing: 'Aucune impression en cours.',
    not_paused: "L'impression n'est pas en pause.",
    already_paused: "L'impression est déjà en pause.",
    pause_first:
      "Mettez d'abord l'impression en pause : la Duet n'annule qu'une impression en pause.",
    busy: "L'imprimante se met en pause ou reprend : réessayez dans un instant.",
    unreachable: "L'imprimante ne répond pas.",
    unauthorized: 'La Duet a refusé le mot de passe.',
    unknown_device: "Cette imprimante n'est plus configurée dans l'intégration.",
    control_disabled:
      "Les commandes sont désactivées : activez-les dans la configuration de l'intégration.",
    command_failed: 'La Duet a refusé la commande.',
    not_confirmed: "Commande envoyée, mais l'imprimante n'a pas changé d'état : vérifiez-la.",
    unknown_command: 'Commande inconnue.',
    pause_pending:
      "Pause envoyée, pas encore visible : l'imprimante se met en pause à la fin de sa macro en cours (chauffe, changement d'outil).",
  },
  de: {
    not_printing: 'Kein Druck aktiv.',
    not_paused: 'Der Druck ist nicht pausiert.',
    already_paused: 'Der Druck ist bereits pausiert.',
    pause_first: 'Pausiere den Druck zuerst: Die Duet bricht nur einen pausierten Druck ab.',
    busy: 'Der Drucker pausiert gerade oder setzt fort: Versuche es gleich noch einmal.',
    unreachable: 'Der Drucker antwortet nicht.',
    unauthorized: 'Die Duet hat das Passwort abgelehnt.',
    unknown_device: 'Dieser Drucker ist in der Integration nicht mehr eingerichtet.',
    control_disabled: 'Befehle sind aus: Aktiviere sie in der Konfiguration der Integration.',
    command_failed: 'Die Duet hat den Befehl abgelehnt.',
    not_confirmed: 'Befehl gesendet, aber der Drucker hat seinen Status nicht geändert: Prüfe ihn.',
    unknown_command: 'Unbekannter Befehl.',
    pause_pending:
      'Pause gesendet, noch nicht sichtbar: Der Drucker pausiert, sobald sein laufendes Makro (Aufheizen, Werkzeugwechsel) endet.',
  },
  es: {
    not_printing: 'No hay ninguna impresión en curso.',
    not_paused: 'La impresión no está en pausa.',
    already_paused: 'La impresión ya está en pausa.',
    pause_first: 'Pause primero la impresión: la Duet solo cancela una impresión en pausa.',
    busy: 'La impresora se está pausando o reanudando: inténtelo de nuevo en un momento.',
    unreachable: 'La impresora no responde.',
    unauthorized: 'La Duet ha rechazado la contraseña.',
    unknown_device: 'Esta impresora ya no está configurada en la integración.',
    control_disabled:
      'Los comandos están desactivados: actívelos en la configuración de la integración.',
    command_failed: 'La Duet ha rechazado el comando.',
    not_confirmed: 'Comando enviado, pero la impresora no ha cambiado de estado: compruébela.',
    unknown_command: 'Comando desconocido.',
    pause_pending:
      'Pausa enviada, aún no visible: la impresora se pausará al terminar su macro en curso (calentamiento, cambio de herramienta).',
  },
};

/** One multi-language object for a coded command error. */
export function commandMessage(code) {
  return Object.fromEntries(
    Object.entries(COMMAND_ERRORS).map(([language, table]) => [
      language,
      table[code] ?? table.unreachable,
    ]),
  );
}

/** The connection status of the Configuration screen. */
export const STATUS_TEXT = {
  en: {
    none: 'Enter the address of your Duet, then save.',
    invalid: (n) => `Printer ${n}: invalid address.`,
    unauthorized: (n) => `Printer ${n}: password refused by the Duet.`,
    unreachable: (n) => `Printer ${n}: the Duet does not answer.`,
    sessions: (n) => `Printer ${n}: the Duet has no free HTTP session (8 at most).`,
    notDuet: (n) => `Printer ${n}: no Duet with RepRapFirmware 3 at this address.`,
  },
  fr: {
    none: "Saisissez l'adresse de votre Duet, puis enregistrez.",
    invalid: (n) => `Imprimante ${n} : adresse invalide.`,
    unauthorized: (n) => `Imprimante ${n} : mot de passe refusé par la Duet.`,
    unreachable: (n) => `Imprimante ${n} : la Duet ne répond pas.`,
    sessions: (n) => `Imprimante ${n} : la Duet n'a plus de session HTTP libre (8 au plus).`,
    notDuet: (n) => `Imprimante ${n} : aucune Duet sous RepRapFirmware 3 à cette adresse.`,
  },
  de: {
    none: 'Gib die Adresse deiner Duet ein und speichere.',
    invalid: (n) => `Drucker ${n}: ungültige Adresse.`,
    unauthorized: (n) => `Drucker ${n}: Passwort von der Duet abgelehnt.`,
    unreachable: (n) => `Drucker ${n}: Die Duet antwortet nicht.`,
    sessions: (n) => `Drucker ${n}: Die Duet hat keine freie HTTP-Sitzung (höchstens 8).`,
    notDuet: (n) => `Drucker ${n}: keine Duet mit RepRapFirmware 3 unter dieser Adresse.`,
  },
  es: {
    none: 'Introduzca la dirección de su Duet y guarde.',
    invalid: (n) => `Impresora ${n}: dirección no válida.`,
    unauthorized: (n) => `Impresora ${n}: contraseña rechazada por la Duet.`,
    unreachable: (n) => `Impresora ${n}: la Duet no responde.`,
    sessions: (n) => `Impresora ${n}: la Duet no tiene ninguna sesión HTTP libre (8 como máximo).`,
    notDuet: (n) => `Impresora ${n}: no hay ninguna Duet con RepRapFirmware 3 en esta dirección.`,
  },
};

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

/** The report of the "Test the connection" action. */
export const TEST_TEXT = {
  en: {
    none: 'No printer configured.',
    ok: (n, name, board, firmware, mode, state) =>
      `Printer ${n}: ${name}, ${board}, RepRapFirmware ${firmware} (${mode}), ${state}.`,
    standalone: 'standalone',
    sbc: 'SBC',
  },
  fr: {
    none: 'Aucune imprimante configurée.',
    ok: (n, name, board, firmware, mode, state) =>
      `Imprimante ${n} : ${name}, ${board}, RepRapFirmware ${firmware} (${mode}), ${state}.`,
    standalone: 'autonome',
    sbc: 'SBC',
  },
  de: {
    none: 'Kein Drucker eingerichtet.',
    ok: (n, name, board, firmware, mode, state) =>
      `Drucker ${n}: ${name}, ${board}, RepRapFirmware ${firmware} (${mode}), ${state}.`,
    standalone: 'eigenständig',
    sbc: 'SBC',
  },
  es: {
    none: 'No hay ninguna impresora configurada.',
    ok: (n, name, board, firmware, mode, state) =>
      `Impresora ${n}: ${name}, ${board}, RepRapFirmware ${firmware} (${mode}), ${state}.`,
    standalone: 'autónomo',
    sbc: 'SBC',
  },
};

/** Toasts of the widget buttons (the widget action receives no language). */
export const DONE_TEXT = {
  pause: {
    en: 'Pause requested.',
    fr: 'Pause demandée.',
    de: 'Pause angefordert.',
    es: 'Pausa solicitada.',
  },
  resume: {
    en: 'Resume requested.',
    fr: 'Reprise demandée.',
    de: 'Fortsetzen angefordert.',
    es: 'Reanudación solicitada.',
  },
  cancel: {
    en: 'Cancellation requested.',
    fr: 'Annulation demandée.',
    de: 'Abbruch angefordert.',
    es: 'Cancelación solicitada.',
  },
};

/** The `message` variable of the `printer_error` trigger. */
export const ERROR_TEXT = {
  en: {
    emergency_stop: () => 'Emergency stop',
    heater_fault: (heater) => `Heater fault: ${heater}`,
  },
  fr: {
    emergency_stop: () => "Arrêt d'urgence",
    heater_fault: (heater) => `Défaut de chauffe : ${heater}`,
  },
  de: {
    emergency_stop: () => 'Notstopp',
    heater_fault: (heater) => `Heizungsfehler: ${heater}`,
  },
  es: {
    emergency_stop: () => 'Parada de emergencia',
    heater_fault: (heater) => `Fallo de calentador: ${heater}`,
  },
};

/** The sentence of the `get_status` scene action. */
export const SENTENCE = {
  en: {
    printing: (name, state, file, percent, left) =>
      `${name}: ${state}, ${file}, ${percent} %${left ? `, ${left} left` : ''}.`,
    other: (name, state) => `${name}: ${state}.`,
  },
  fr: {
    printing: (name, state, file, percent, left) =>
      `${name} : ${state}, ${file}, ${percent} %${left ? `, encore ${left}` : ''}.`,
    other: (name, state) => `${name} : ${state}.`,
  },
  de: {
    printing: (name, state, file, percent, left) =>
      `${name}: ${state}, ${file}, ${percent} %${left ? `, noch ${left}` : ''}.`,
    other: (name, state) => `${name}: ${state}.`,
  },
  es: {
    printing: (name, state, file, percent, left) =>
      `${name}: ${state}, ${file}, ${percent} %${left ? `, quedan ${left}` : ''}.`,
    other: (name, state) => `${name}: ${state}.`,
  },
};
