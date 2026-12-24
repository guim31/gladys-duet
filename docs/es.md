# Duet3D

Siga en Gladys sus impresoras 3D con placa **Duet** (RepRapFirmware 3):
estado, progreso, capa, temperaturas de cada boquilla, de la cama y de la
cámara, y disparadores de escena al final de una impresión o en una parada de
emergencia. Todo se queda en su red local: Gladys habla directamente con la
placa, mediante la misma API HTTP que su interfaz web (Duet Web Control).

**Desarrollada sin el hardware: sus comentarios son bienvenidos.** La
integración se ha construido a partir de las fuentes de RepRapFirmware y de
Duet Software Framework y de su modelo de objetos, y se ha probado contra un
simulador que responde como los dos modos de la placa. Todavía no se ha
probado en una impresora real: cuéntenos en el foro de Gladys cómo funciona
en la suya.

## Requisitos

- Gladys Assistant 5.1 o posterior.
- Una impresora con placa Duet bajo **RepRapFirmware 3** (3.4 o posterior
  recomendado): Duet 2 WiFi o Ethernet, Duet 3 Mini 5+, Duet 3 MB6HC o MB6XD,
  en modo **autónomo** (la placa sirve ella misma Duet Web Control) o en
  **modo SBC** (una Raspberry Pi con Duet Software Framework).
- La placa accesible desde el equipo de Gladys (misma red, o enrutada). Si
  abre Duet Web Control en un navegador, la integración también accede a ella.

## Configuración

1. Anote la dirección que escribe en su navegador para abrir Duet Web
   Control, por ejemplo `192.168.1.50`. Una dirección IP fija (una reserva
   DHCP en su router) evita perder la impresora más adelante.
2. En Gladys, abra la pestaña **Configuración** de la integración.
3. En **Dirección de la Duet**, introduzca esa dirección (se admite un
   puerto: `192.168.1.50:8080`). Prefiera una dirección IP: los nombres
   `duet.local` no se resuelven dentro del contenedor de la integración.
4. **Contraseña**: solo si ha definido una con `M551` en `config.g` (o en
   DSF). Si no, déjela vacía.
5. Una segunda o tercera impresora: rellene **Impresora 2** e **Impresora 3**
   de la misma forma.
6. **Permitir pausar, reanudar y cancelar**: desactivado por defecto.
   Actívelo para pausar, reanudar o cancelar una impresión desde el panel y
   las escenas.
7. **Idioma** fija el idioma de los nombres de funciones y de los textos que
   crea la integración (francés por defecto). Los nombres de las funciones se
   fijan al añadir el dispositivo a Gladys.
8. Guarde. El estado de la pantalla Configuración pasa a conectado tras la
   primera respuesta de la placa. **Probar la conexión** indica la placa, la
   versión del firmware y el modo encontrado.

Después, añada la impresora desde la pestaña **Descubrir**. La integración
encuentra el modo por sí sola (autónomo o SBC).

## El dispositivo impresora

Un dispositivo por impresora, con el nombre de máquina definido con `M550`
(mostrado arriba en Duet Web Control). La integración lee la placa cada
5 segundos: una petición ligera en modo autónomo (solo los valores que
cambian a menudo), que también mantiene abierta su sesión web. Una placa que
no responde se vuelve a intentar cada 30 segundos, y se tolera una respuesta
perdida (una Duet 2 WiFi pierde una de vez en cuando).

| Función                | Qué muestra                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Estado                 | En reposo, Ocupada, Imprimiendo, Pausando, En pausa, Reanudando, Cancelando, Simulación, Parada de emergencia, Apagada, Impresora inaccesible, Contraseña rechazada |
| Archivo                | El archivo que se imprime (`benchy.gcode`), o «Ningún archivo»                                                                                                      |
| Progreso               | Porcentaje del archivo leído (0 sin impresión)                                                                                                                      |
| Tiempo transcurrido    | En minutos                                                                                                                                                          |
| Tiempo restante        | Estimado por el firmware, en minutos: primero la estimación del laminador, después las del filamento y del archivo (0 sin impresión)                                |
| Capa                   | La capa que se está imprimiendo                                                                                                                                     |
| Boquilla, Cama, Cámara | Temperaturas, en grados enteros. Una boquilla por herramienta (`Boquilla T0`, `Boquilla T1`… en una impresora con varias herramientas); cama y cámara si existen    |
| … (consigna)           | La consigna del calentador (temperatura activa o de espera), 0 cuando está apagado; solo lectura                                                                    |
| Pausar, Reanudar       | Pulsadores, solo si los comandos están permitidos                                                                                                                   |

No hay a propósito ningún botón **cancelar** en el dispositivo: una pulsación
sin confirmación arruinaría una impresión. La cancelación la ofrecen el
widget (con confirmación) y las escenas. Las temperaturas y consignas son de
solo lectura, y la integración no envía **ningún comando de calentamiento**:
un calentador nunca se puede encender desde Gladys, ni mediante HomeKit,
Alexa o Google. Para Gladys son «temperaturas de dispositivo», así que nunca
cuentan en la temperatura de la habitación.

Cuando se activan o desactivan los comandos, o aparece una herramienta, la
cama o la cámara, Gladys propone actualizar el dispositivo en la pestaña
**Descubrir**.

## Widget del panel

Añada el widget **Impresora 3D** a un panel y elija la impresora en sus
ajustes. Muestra:

- el indicador de progreso, el tiempo restante, las temperaturas de la
  primera boquilla y de la cama (en directo);
- el estado, el mensaje que espera la impresora (un cuadro de diálogo,
  `M117`), el archivo, la capa (`12 / 48`), el tiempo transcurrido, la hora
  prevista de fin, las consignas activas;
- si los comandos están permitidos, los botones útiles en cada momento:
  **Pausar** durante una impresión, **Reanudar** y **Cancelar** (con
  confirmación) una vez en pausa. RepRapFirmware solo cancela una impresión
  en pausa. El ajuste **Mostrar los botones de pausa, reanudación y
  cancelación** los oculta en un panel concreto.

## Disparadores de escena

En la categoría **Integraciones** del editor de escenas. Cada uno se puede
limitar a una impresora.

- **Impresión iniciada** — variables: nombre de la impresora, archivo.
- **Impresión en pausa** — desde la impresora, Duet Web Control, un sensor de
  filamento o Gladys. Variables: nombre de la impresora, archivo, tiempo
  transcurrido, mensaje de la impresora.
- **Impresión terminada** — variables: nombre de la impresora, archivo,
  tiempo de impresión (en texto, como `1 h 05 min`, y en minutos).
- **Impresión cancelada o interrumpida** — se puede limitar a un motivo:
  cancelada (por alguien; en modo
  autónomo, también un `abort` en el archivo, que el firmware no distingue), interrumpida (parada de emergencia, reinicio de la
  placa). Variables: nombre de la impresora, archivo, tiempo de impresión,
  motivo.
- **Parada de emergencia o fallo de calentador** — la placa hizo una parada
  de emergencia (`M112`, botón de parada de emergencia) o un calentador entró
  en fallo, imprimiendo o no. Se puede limitar a un motivo. Variables: nombre
  de la impresora, archivo, motivo, descripción («Fallo de calentador:
  Cama»).

Las variables se leen en las acciones siguientes con, por ejemplo,
`{{triggerEvent.data.file}}` y `{{triggerEvent.data.duration}}`.

## Acciones de escena

- **Pausar, reanudar o cancelar una impresión** — requiere **Permitir pausar,
  reanudar y cancelar**. Envía `M25`, `M24` o `M0`, los códigos de Duet Web
  Control: sus macros `pause.g`, `resume.g` y `cancel.g` se ejecutan como de
  costumbre. Devuelve **Aplicado**: false si no había nada que pausar o
  reanudar (la escena continúa). Solo se cancela una impresión en pausa, y
  cancelar es definitivo.
- **Leer el estado de la impresora** — devuelve una **Frase** lista para
  enviar o decir («Voron: Imprimiendo, benchy.gcode, 37 %, quedan 1 h
  05 min.») y los valores para comprobar en las acciones siguientes: estado
  (`printing`, `paused`, `idle`…), estado tal como se muestra, archivo,
  progreso, tiempo restante en minutos.

## Ejemplos de escenas

- **Impresión terminada → notificación**: disparador Impresión terminada,
  acción «Enviar un mensaje»:
  `{{triggerEvent.data.file}} terminado en {{triggerEvent.data.duration}}`.
- **Fin de filamento → avisar a alguien**: disparador Impresión en pausa,
  acción «Enviar un mensaje»:
  `La impresora se ha pausado: {{triggerEvent.data.message}}`.
- **Fallo de calentador → cortar la corriente**: disparador Parada de
  emergencia o fallo de calentador, y después apagar el enchufe inteligente
  de la impresora.
- **¿Cómo va mi impresión?**: una acción «Leer el estado de la impresora» y
  después «Enviar un mensaje» con su frase, con un botón o cada hora durante
  una impresión.

## Solución de problemas

- **La Duet no responde**: abra Duet Web Control desde un navegador de la
  misma red, con la misma dirección. Prefiera una dirección IP a un nombre
  `.local`.
- **Contraseña rechazada**: es la de `M551` en `config.g` (modo autónomo) o
  la de DSF (modo SBC). Sin `M551`, deje el campo vacío.
- **Ninguna sesión HTTP libre**: una placa autónoma acepta 8 sesiones web a la
  vez. Cierre las pestañas de Duet Web Control que se hayan quedado abiertas
  en otros dispositivos.
- **No hay ninguna Duet con RepRapFirmware 3 en esta dirección**:
  RepRapFirmware 2 no tiene modelo de objetos y no es compatible; compruebe la
  dirección.
- **Los valores cambian despacio**: la placa se lee cada 5 segundos; un
  estado más corto puede pasar desapercibido.
- Registros: en la página de la integración de Gladys, o `docker logs` en el
  host. `LOG_LEVEL=debug` muestra el detalle. La contraseña nunca aparece en
  los registros. Una placa que registra sus eventos (`M929`) escribe una línea
  cuando la integración se conecta: al arrancar y después de que la placa no
  respondiera.

## Límites

- Hasta tres impresoras.
- Sin envío de archivos, sin inicio de impresión desde Gladys, sin comando de
  temperatura ni de G-code, sin cámara web, sin miniaturas.
- Con varios calentadores en una herramienta, se muestra el primero.
- Un comando cuenta como hecho cuando la impresora muestra el estado al que
  lleva (pausando, reanudando, cancelando): si tarda más de 5 segundos,
  Gladys muestra un error, aunque la impresora actúe después.
- Una sesión de la placa queda ocupada mientras la integración funciona (8
  como máximo en modo autónomo).
- Desarrollada sin el hardware: sus comentarios son bienvenidos.
- Sin afiliación con Duet3D Ltd. Duet y Duet3D son marcas de Duet3D Ltd.
