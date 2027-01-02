import type { MessageKey } from '../index';

/**
 * Spanish renderings of the tactile display: what the view says of itself
 * after a zoom or a pan, why a request was refused, and how the device
 * connection reports itself.
 */
export const tactile = {
  // Viewport.
  'tactile.viewWholePlot': 'Gráfico completo',
  'tactile.viewZoomed': 'Zoom de {zoom} aumentos, centrado en el {x}% horizontal y el {y}% vertical',
  'tactile.viewEmpty': '{view}; no hay nada a la vista',
  'tactile.viewUnchanged': '{view}; los pines no cambiaron',

  // Refusals.
  'tactile.noView': 'Aún no hay nada en el dispositivo táctil',
  'tactile.zoomAtClosest': 'Ya está en el zoom más cercano',
  'tactile.zoomAtWholePlot': 'Ya se muestra el gráfico completo',
  'tactile.panWholePlot': 'Ya se muestra el gráfico completo; acerque el zoom para desplazarse',
  'tactile.panEdgeUp': 'No hay más que mostrar arriba',
  'tactile.panEdgeDown': 'No hay más que mostrar abajo',
  'tactile.panEdgeLeft': 'No hay más que mostrar a la izquierda',
  'tactile.panEdgeRight': 'No hay más que mostrar a la derecha',
  'tactile.brailleOff': 'Active el braille para usar el dispositivo táctil',
  'tactile.notConnected': 'No hay ningún dispositivo táctil conectado',

  // Braille text line.
  'tactile.lineWholeShown': 'Ya se muestra la línea completa',
  'tactile.lineStart': 'Inicio de la línea',
  'tactile.lineEnd': 'Fin de la línea',
  'tactile.lineUncontracted': 'El braille contraído no está disponible, por lo que la línea de texto del dispositivo táctil se muestra sin contraer',

  // Device connection.
  'tactile.deviceDisconnected': 'DotPad desconectado',
  'tactile.needsHttps': 'Esta página no puede conectarse con un dispositivo táctil porque no se abrió por HTTPS. Ábrala por HTTPS en un navegador Chromium.',
  'tactile.deviceNoBluetooth': 'Esta página no puede conectarse con un DotPad por Bluetooth. Web Bluetooth requiere un navegador Chromium y una página, o un iframe, con permiso para usarlo.',
  'tactile.deviceNoUsb': 'Esta página no puede conectarse con un DotPad por USB. Web Serial requiere un navegador Chromium de escritorio y una página, o un iframe, con permiso para usarlo.',
  'tactile.deviceNoSdk': 'No se encontró el SDK de DotPad en esta página.',
  'tactile.deviceNoneSelected': 'No se seleccionó ningún DotPad.',
  'tactile.deviceConnectFailed': 'No se pudo conectar con el DotPad.',
  'tactile.deviceNotPermitted': 'El navegador no permitió que esta página se conectara con un DotPad. Intente conectarse de nuevo. Si el gráfico está en un iframe, el atributo allow del iframe debe permitir el dispositivo.',

  'tactile.monarchDisconnected': 'Monarch desconectado',
  'tactile.monarchNoHid': 'Esta página no puede conectarse con un Monarch. WebHID requiere un navegador Chromium de escritorio y una página, o un iframe, con permiso para usarlo.',
  'tactile.monarchNoneSelected': 'No se seleccionó ningún Monarch.',
  'tactile.monarchConnectFailed': 'No se pudo abrir el Monarch. Compruebe que Braille Terminal esté en ejecución en él y que ningún lector de pantalla lo esté usando como pantalla braille.',
  'tactile.monarchUnrecognised': 'Esa pantalla no está organizada como un Monarch. Elija el Monarch, con Braille Terminal en ejecución.',
  'tactile.monarchNotPermitted': 'El navegador no permitió que esta página se conectara con un Monarch. Intente conectarse de nuevo. Si el gráfico está en un iframe, el atributo allow del iframe debe permitir el dispositivo.',

  // Ctrl+D asks before it disconnects a connected display.
  'tactile.disconnectTitle': '¿Desconectar el dispositivo táctil?',
  'tactile.disconnectBody': 'Conectado a {device}.',
  'tactile.disconnectConfirm': 'Desconectar',
  'tactile.disconnectCancel': 'Cancelar',
} satisfies Partial<Record<MessageKey, string>>;
