import type { MessageKey } from '../index';

export const tactile = {
  // Viewport.
  'tactile.viewWholePlot': 'Gesamtes Diagramm',
  'tactile.viewZoomed': 'Zoom {zoom}-fach, Mitte bei {x} % von links und {y} % von oben',
  'tactile.viewEmpty': '{view}; nichts ist zu sehen',
  'tactile.viewUnchanged': '{view}; die Pins sind unverändert',

  // Refusals.
  'tactile.noView': 'Auf dem taktilen Display ist noch nichts zu sehen',
  'tactile.zoomAtClosest': 'Bereits auf der höchsten Zoomstufe',
  'tactile.zoomAtWholePlot': 'Das gesamte Diagramm wird bereits angezeigt',
  'tactile.panWholePlot': 'Das gesamte Diagramm wird bereits angezeigt; zoomen Sie hinein, um den Ausschnitt zu verschieben',
  'tactile.panEdgeUp': 'Oben gibt es nichts mehr anzuzeigen',
  'tactile.panEdgeDown': 'Unten gibt es nichts mehr anzuzeigen',
  'tactile.panEdgeLeft': 'Links gibt es nichts mehr anzuzeigen',
  'tactile.panEdgeRight': 'Rechts gibt es nichts mehr anzuzeigen',
  'tactile.brailleOff': 'Schalten Sie Braille ein, um das taktile Display zu verwenden',
  'tactile.notConnected': 'Es ist kein taktiles Display verbunden',

  // Braille text line.
  'tactile.lineWholeShown': 'Die ganze Zeile wird bereits angezeigt',
  'tactile.lineStart': 'Anfang der Zeile',
  'tactile.lineEnd': 'Ende der Zeile',
  'tactile.lineUncontracted': 'Kurzschrift ist nicht verfügbar, daher wird die Textzeile des taktilen Displays in Vollschrift ausgegeben',

  // Device connection.
  'tactile.deviceDisconnected': 'DotPad getrennt',
  'tactile.needsHttps': 'Diese Seite kann kein taktiles Display erreichen, weil sie nicht über HTTPS geöffnet wurde. Öffnen Sie sie über HTTPS in einem Chromium-Browser.',
  'tactile.deviceNoBluetooth': 'Diese Seite kann kein DotPad über Bluetooth erreichen. Web Bluetooth benötigt einen Chromium-Browser und eine Seite oder ein iframe mit der Berechtigung, es zu verwenden.',
  'tactile.deviceNoUsb': 'Diese Seite kann kein DotPad über USB erreichen. Web Serial benötigt einen Chromium-Browser auf einem Desktop-Rechner und eine Seite oder ein iframe mit der Berechtigung, es zu verwenden.',
  'tactile.deviceNoSdk': 'Das DotPad-SDK wurde auf dieser Seite nicht gefunden.',
  'tactile.deviceNoneSelected': 'Es wurde kein DotPad ausgewählt.',
  'tactile.deviceConnectFailed': 'Verbindung mit dem DotPad nicht möglich.',
  'tactile.deviceNotPermitted': 'Der Browser hat dieser Seite den Zugriff auf ein DotPad nicht erlaubt. Versuchen Sie erneut, die Verbindung herzustellen. Befindet sich das Diagramm in einem iframe, muss dessen allow-Attribut das Gerät zulassen.',

  'tactile.monarchDisconnected': 'Monarch getrennt',
  'tactile.monarchNoHid': 'Diese Seite kann keinen Monarch erreichen. WebHID benötigt einen Chromium-Browser auf einem Desktop-Rechner und eine Seite oder ein iframe mit der Berechtigung, es zu verwenden.',
  'tactile.monarchNoneSelected': 'Es wurde kein Monarch ausgewählt.',
  'tactile.monarchConnectFailed': 'Der Monarch konnte nicht geöffnet werden. Prüfen Sie, ob Braille Terminal darauf läuft und ob kein Screenreader ihn als Braillezeile verwendet.',
  'tactile.monarchUnrecognised': 'Dieses Display ist nicht wie ein Monarch aufgebaut. Wählen Sie den Monarch, auf dem Braille Terminal läuft.',
  'tactile.monarchNotPermitted': 'Der Browser hat dieser Seite den Zugriff auf einen Monarch nicht erlaubt. Versuchen Sie erneut, die Verbindung herzustellen. Befindet sich das Diagramm in einem iframe, muss dessen allow-Attribut das Gerät zulassen.',

  // Ctrl+D asks before it disconnects a connected display.
  'tactile.disconnectTitle': 'Taktiles Display trennen?',
  'tactile.disconnectBody': 'Verbunden mit {device}.',
  'tactile.disconnectConfirm': 'Trennen',
  'tactile.disconnectCancel': 'Abbrechen',
} satisfies Partial<Record<MessageKey, string>>;
