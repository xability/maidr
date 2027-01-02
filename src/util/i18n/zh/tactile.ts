import type { MessageKey } from '../index';

export const tactile = {
  'tactile.viewWholePlot': '整个图表',
  'tactile.viewZoomed': '放大 {zoom} 倍，中心位于横向 {x}%、纵向 {y}%',
  'tactile.viewEmpty': '{view}，视图中没有内容',
  'tactile.viewUnchanged': '{view}，触点没有变化',

  'tactile.noView': '触觉显示器上还没有任何内容',
  'tactile.zoomAtClosest': '已经放大到最大',
  'tactile.zoomAtWholePlot': '已经显示整个图表',
  'tactile.panWholePlot': '已经显示整个图表，请先放大再平移',
  'tactile.panEdgeUp': '上方没有更多内容',
  'tactile.panEdgeDown': '下方没有更多内容',
  'tactile.panEdgeLeft': '左侧没有更多内容',
  'tactile.panEdgeRight': '右侧没有更多内容',
  'tactile.brailleOff': '请先开启盲文再使用触觉显示器',
  'tactile.notConnected': '没有连接触觉显示器',

  'tactile.lineWholeShown': '已经显示整行',
  'tactile.lineStart': '行首',
  'tactile.lineEnd': '行尾',
  'tactile.lineUncontracted': '缩写盲文不可用，触觉显示器的文本行以非缩写盲文显示',

  'tactile.deviceDisconnected': 'DotPad 已断开连接',
  'tactile.needsHttps': '此页面未通过 HTTPS 打开，因此无法连接触觉显示器。请在 Chromium 内核的浏览器中通过 HTTPS 打开。',
  'tactile.deviceNoBluetooth': '此页面无法通过 Bluetooth 连接 DotPad。Web Bluetooth 需要 Chromium 内核的浏览器，以及获准使用它的页面或 iframe。',
  'tactile.deviceNoUsb': '此页面无法通过 USB 连接 DotPad。Web Serial 需要桌面版 Chromium 内核的浏览器，以及获准使用它的页面或 iframe。',
  'tactile.deviceNoSdk': '此页面上找不到 DotPad SDK。',
  'tactile.deviceNoneSelected': '未选择任何 DotPad。',
  'tactile.deviceConnectFailed': '无法连接到 DotPad。',
  'tactile.deviceNotPermitted': '浏览器未允许此页面连接 DotPad。请重新尝试连接。如果图表位于 iframe 中，iframe 的 allow 属性必须允许使用该设备。',

  'tactile.monarchDisconnected': 'Monarch 已断开连接',
  'tactile.monarchNoHid': '此页面无法连接 Monarch。WebHID 需要桌面版 Chromium 内核的浏览器，以及获准使用它的页面或 iframe。',
  'tactile.monarchNoneSelected': '未选择任何 Monarch。',
  'tactile.monarchConnectFailed': '无法打开 Monarch。请确认 Monarch 上正在运行 Braille Terminal，并且没有屏幕阅读器将其用作盲文显示器。',
  'tactile.monarchUnrecognised': '该显示器的布局与 Monarch 不同。请选择正在运行 Braille Terminal 的 Monarch。',
  'tactile.monarchNotPermitted': '浏览器未允许此页面连接 Monarch。请重新尝试连接。如果图表位于 iframe 中，iframe 的 allow 属性必须允许使用该设备。',

  // Ctrl+D asks before it disconnects a connected display.
  'tactile.disconnectTitle': '断开触觉显示器？',
  'tactile.disconnectBody': '已连接到 {device}。',
  'tactile.disconnectConfirm': '断开',
  'tactile.disconnectCancel': '取消',
} satisfies Partial<Record<MessageKey, string>>;
