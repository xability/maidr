import type {
  DotPadState,
  DotPadTransport,
  DotPadVendorDevice,
  DotPadVendorModule,
  DotPadVendorScanner,
  DotPadVendorSdk,
} from '@type/dotPad';
import { afterAll, afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import sdkManifest from '../../src/service/dotPadSdk.json';

/**
 * Why this file exists.
 *
 * `dotPadSession` is the whole Bluetooth connection state machine sitting
 * behind the Settings device picker, and none of it can be exercised for real:
 * jest has no Web Bluetooth, no vendor SDK, and no tactile display. The module
 * is written so that it does not need any of them — every device-specific
 * decision is taken behind two probes, `'bluetooth' in navigator` and a vendor
 * module discovered off the page's globals. This file drives both probes and
 * holds the state machine to its contract, because the alternative is finding
 * out what it does only when a blind reader plugs a display in.
 *
 * The regressions pinned here are the quiet ones:
 *
 * - `connect()` returning rather than throwing. Every failure on this path is
 *   something the reader has to be *told* next to the connect control, so a
 *   thrown exception is a silent dead end. A dismissed picker in particular is
 *   `disconnected`, not `failed` — the user changed their mind, nothing broke.
 * - Geometry read from the device's own report. Models differ, and one DotPad
 *   has no braille text line at all. A hardcoded 30x10 renders garbage on
 *   anything else, so the successful-connect case uses a deliberately unusual
 *   20x15 device.
 * - `writeGraphicRow(0, …)` addressing line **1**. Line 0 on the device is the
 *   braille text line, so an off-by-one here draws the chart one row out of
 *   place, or over the text, without any error anywhere.
 * - Writes staying serialised, and a failed write staying swallowed. The device
 *   acknowledges one line before accepting the next, and a dropped frame must
 *   not break the navigation the reader is in the middle of.
 *
 * Two things about the setup.
 *
 * `dotPadSession` is a module-level singleton on purpose: it must outlive
 * MAIDR's controller, which is rebuilt on every focus change, because
 * reconnecting needs a fresh user gesture that cannot be asked for
 * mid-navigation. That is exactly what makes it leak between test cases — a
 * connection opened by one case is still open in the next, and `connect()`
 * short-circuits. So every case calls `loadSession()`, which resets the module
 * registry and dynamically re-imports the module to get a genuinely fresh
 * singleton.
 *
 * The session reads globals through `window`, which the node test environment
 * does not have, so `beforeEach` points `window` at `globalThis` and the vendor
 * module is installed as a global from there. Both that and `navigator` are put
 * back in `afterEach`; leaving either behind would decide the next case's
 * `isSupported`.
 */

/**
 * The module's own type for the session, so helpers can be annotated without
 * exporting the class it comes from.
 */
type Session = typeof import('@service/dotPadSession')['dotPadSession'];

type MessageCallback = (device: DotPadVendorDevice, dataCode: string, msg: string) => void;

type KeyDownCallback = (device: DotPadVendorDevice, key: string, binary: string) => void;

/**
 * One recorded call to the vendor SDK's display methods.
 */
type RecordedWrite
  = | { readonly kind: 'graphic'; readonly hex: string; readonly mode: string | undefined }
    | { readonly kind: 'line'; readonly lineId: number; readonly startCell: number; readonly hex: string; readonly mode: string }
    | { readonly kind: 'text'; readonly hex: string; readonly mode: string | undefined };

/**
 * Behaviour the fake SDK defers to, so a case can make the picker resolve
 * empty, a connect reject, or a write hang without rebuilding the vendor.
 */
interface VendorHooks {
  scan: () => Promise<unknown>;
  connectDevice: () => Promise<DotPadVendorDevice | null | undefined>;
  onGraphic: () => void;
  onLine: () => void;
  onText: () => Promise<void> | void;
  translate: (text: string) => Promise<string>;
}

/**
 * What the SDK was told about braille translation, and what it was asked to
 * translate.
 */
interface Translation {
  language: unknown;
  grade: number | null;
  perLine: number | null;
  assetBaseUrl: string | null;
  requests: { text: string; wordWrap?: boolean }[];
}

/**
 * Stands in for a `BrailleLanguage` entry. MAIDR passes these straight back to
 * the SDK without looking inside, so an opaque marker is the honest fake.
 */
const ENGLISH_TABLE = { name: 'English' };

/**
 * A fake vendor module plus everything the assertions need to see through it.
 */
interface Vendor {
  readonly module: DotPadVendorModule;
  readonly hooks: VendorHooks;
  readonly writes: RecordedWrite[];
  readonly disconnected: (DotPadVendorDevice | null | undefined)[];
  readonly counts: { sdks: number; scanners: number; scans: number; bleScans: number; usbScans: number; bleConnects: number; usbConnects: number };
  readonly translation: Translation;
  fireMessage: (dataCode: string, device?: DotPadVendorDevice) => void;
  fireKeyDown: (key: string) => void;
}

/**
 * A device that is deliberately not the shape anybody would hardcode: 20 cell
 * rows by 15 cell columns, so a constant 30x10 fails the geometry assertions.
 */
const DEVICE: DotPadVendorDevice = {
  isConnect: true,
  cellType: 'DotPad 320 test unit',
  numberCellRows: 20,
  numberCellColumns: 15,
  numberBrailleCellColumns: 20,
};

/**
 * The opaque token a real scanner hands back for the chosen device.
 */
const SELECTION = { id: 'selected-dotpad' };

/**
 * Builds a fake vendor module implementing the `DotPadVendorModule` contract.
 * @param device - Device the SDK connects to by default
 * @returns The module and the recording around it
 */
function createVendor(device: DotPadVendorDevice = DEVICE): Vendor {
  const writes: RecordedWrite[] = [];
  const disconnected: (DotPadVendorDevice | null | undefined)[] = [];
  const counts = { sdks: 0, scanners: 0, scans: 0, bleScans: 0, usbScans: 0, bleConnects: 0, usbConnects: 0 };
  const translation: Translation = {
    language: undefined,
    grade: null,
    perLine: null,
    assetBaseUrl: null,
    requests: [],
  };
  let messageCallback: MessageCallback | null = null;
  let keyDownCallback: KeyDownCallback | null = null;

  const hooks: VendorHooks = {
    scan: (): Promise<unknown> => Promise.resolve(SELECTION),
    connectDevice: (): Promise<DotPadVendorDevice | null | undefined> => Promise.resolve(device),
    onGraphic: (): void => {},
    onLine: (): void => {},
    onText: (): Promise<void> | void => {},
    translate: (): Promise<string> => Promise.resolve('1e15'),
  };

  class FakeScanner implements DotPadVendorScanner {
    /**
     * The name prefix the real scanner filters its picker by. Adoption reads
     * it off the scanner rather than hardcoding a copy, so the fake carries it
     * too or that path is never really tested.
     */
    public readonly DOTPAD_PREFIX = 'Dot';

    public constructor() {
      counts.scanners += 1;
    }

    public startBleScan(): Promise<unknown> {
      counts.scans += 1;
      counts.bleScans += 1;
      return hooks.scan();
    }

    public startUsbScan(): Promise<unknown> {
      counts.scans += 1;
      counts.usbScans += 1;
      return hooks.scan();
    }
  }

  class FakeSdk implements DotPadVendorSdk {
    public constructor() {
      counts.sdks += 1;
    }

    public getConnectedDevices(): DotPadVendorDevice[] {
      return [];
    }

    public setBrailleLanguage(language: unknown, gradeOption?: number | null): void {
      translation.language = language;
      translation.grade = gradeOption ?? null;
    }

    public setNumberOfBraillePerLine(count: number): void {
      translation.perLine = count;
    }

    public translateText(inputText: string, applyWordWrap?: boolean): Promise<string> {
      translation.requests.push({ text: inputText, wordWrap: applyWordWrap });
      return hooks.translate(inputText);
    }

    public connectBleDevice(_selected: unknown): Promise<DotPadVendorDevice | null | undefined> {
      counts.bleConnects += 1;
      return hooks.connectDevice();
    }

    public connectUsbDevice(_selected: unknown): Promise<DotPadVendorDevice | null | undefined> {
      counts.usbConnects += 1;
      return hooks.connectDevice();
    }

    public disconnect(target?: DotPadVendorDevice | null): void {
      disconnected.push(target);
    }

    public displayGraphicData(hex: string, _device?: DotPadVendorDevice | null, mode?: string): void {
      hooks.onGraphic();
      writes.push({ kind: 'graphic', hex, mode });
    }

    public displayTextData(hex: string, _device?: DotPadVendorDevice | null, mode?: string): Promise<void> | void {
      const pending = hooks.onText();
      writes.push({ kind: 'text', hex, mode });
      return pending;
    }

    public displayLineData(
      lineId: number,
      startCellIndex: number,
      hex: string,
      mode: string,
      _device?: DotPadVendorDevice | null,
    ): void {
      hooks.onLine();
      writes.push({ kind: 'line', lineId, startCell: startCellIndex, hex, mode });
    }

    public setCallBack(
      message: MessageCallback | null,
      _key: ((device: DotPadVendorDevice, keyCode: string, msg: string) => void) | null,
      keyDown?: KeyDownCallback | null,
    ): void {
      messageCallback = message;
      keyDownCallback = keyDown ?? null;
    }
  }

  return {
    module: {
      DotPadSDK: FakeSdk,
      DotPadScanner: FakeScanner,
      BrailleLanguage: { English: ENGLISH_TABLE },
      GradeOption: { Grade1: 1, Grade2: 2, Grade3: 3 },
      LiblouisManager: {
        setAssetBaseUrl: (url: string): void => {
          translation.assetBaseUrl = url;
        },
      },
    },
    hooks,
    translation,
    writes,
    disconnected,
    counts,
    fireMessage: (dataCode: string, target: DotPadVendorDevice = device): void => {
      messageCallback?.(target, dataCode, '');
    },
    fireKeyDown: (key: string): void => {
      keyDownCallback?.(device, key, '');
    },
  };
}

/**
 * The page's globals, as the session reads them.
 * @returns `globalThis` as a writable bag of properties
 */
function pageScope(): Record<string, unknown> {
  return globalThis as unknown as Record<string, unknown>;
}

/**
 * Replaces `document.featurePolicy` for one test. This suite runs without a
 * DOM, so a `document` is put in place only where the policy is what is under
 * test; `unsetPolicy` takes it away again.
 * @param allowsFeature - Answers the policy gives, keyed by feature name
 */
function setPolicy(allowsFeature: (name: string) => boolean): void {
  Object.defineProperty(globalThis, 'document', {
    value: { featurePolicy: { allowsFeature } },
    configurable: true,
    writable: true,
  });
}

/**
 * Removes the stand-in `document` again.
 */
function unsetPolicy(): void {
  delete pageScope().document;
}

/**
 * Replaces `navigator` for one test.
 * @param value - The stand-in navigator, or undefined to remove it entirely
 */
function setNavigator(value: object | undefined): void {
  if (value === undefined) {
    delete pageScope().navigator;
    return;
  }
  Object.defineProperty(globalThis, 'navigator', {
    value,
    configurable: true,
    writable: true,
  });
}

/**
 * Puts a vendor module where the session looks for one.
 * @param vendor - The fake vendor, or undefined to leave the page bare
 */
function installVendor(vendor: Vendor | undefined): void {
  if (vendor === undefined) {
    delete pageScope().DotPadSDK;
    return;
  }
  pageScope().DotPadSDK = vendor.module;
}

/**
 * Loads a fresh copy of the singleton.
 *
 * Resetting the registry is what stops one case's connection from being the
 * next case's starting state.
 *
 * @returns The session exported by a newly evaluated copy of the module
 */
async function loadSession(): Promise<Session> {
  jest.resetModules();
  const module = await import('@service/dotPadSession');
  return module.dotPadSession;
}

/**
 * Waits for the session's write queue to drain.
 *
 * The queue is a private promise chain, so this waits on a macrotask instead:
 * every microtask already scheduled, including each link of the chain, runs
 * before a zero-delay timer does.
 */
async function flushWrites(): Promise<void> {
  await new Promise<void>(resolve => setTimeout(resolve, 0));
}

/**
 * Connects a fresh session to the fake vendor.
 * @param vendor - The fake vendor to connect through
 * @returns The connected session and the state it settled on
 */
async function connectSession(
  vendor: Vendor,
  transport: DotPadTransport = 'bluetooth',
): Promise<{ session: Session; state: DotPadState }> {
  setNavigator(transport === 'bluetooth' ? { bluetooth: {} } : { serial: {} });
  installVendor(vendor);
  const session = await loadSession();
  const state = await session.connect(transport);
  return { session, state };
}

/**
 * A Web Serial port the page has already been granted.
 * @param usbVendorId - Vendor identifier the port reports
 * @param usbProductId - Product identifier the port reports
 */
function grantedPort(usbVendorId: number, usbProductId: number): object {
  return { getInfo: () => ({ usbVendorId, usbProductId }) };
}

/**
 * A navigator whose previously-granted devices are the given ones.
 *
 * `getDevices`/`getPorts` are the whole point of adoption: they hand back a
 * device the origin was granted earlier without opening a picker and without
 * a user gesture, which is what lets a second chart on the page take up the
 * display the reader paired at the first.
 *
 * @param options - What the origin has already been granted
 * @param options.devices - Granted Bluetooth devices
 * @param options.ports - Granted serial ports
 */
function setGrantedNavigator(options: {
  devices?: { name?: string }[];
  ports?: object[];
}): void {
  const value: Record<string, unknown> = {};
  if (options.devices !== undefined) {
    value.bluetooth = { getDevices: async () => options.devices };
  }
  if (options.ports !== undefined) {
    value.serial = { getPorts: async () => options.ports };
  }
  setNavigator(value);
}

const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

/**
 * Stand-in for the page's `BroadcastChannel`, one hub per case.
 *
 * Node has a real one, and it reaches every copy of the session a suite has
 * loaded: a display one case connected would answer the next case's ask for
 * it. Each case gets a hub of its own, so only the copies it loaded talk.
 */
class FakeChannel {
  public static hub = new Set<FakeChannel>();

  private readonly listeners = new Set<(event: { data: unknown }) => void>();

  public constructor(private readonly name: string) {
    FakeChannel.hub.add(this);
  }

  public postMessage(data: unknown): void {
    for (const channel of FakeChannel.hub) {
      if (channel !== this && channel.name === this.name) {
        setTimeout(() => channel.listeners.forEach(listener => listener({ data })), 0);
      }
    }
  }

  public addEventListener(
    _type: string,
    listener: (event: { data: unknown }) => void,
    options?: { signal?: AbortSignal },
  ): void {
    this.listeners.add(listener);
    options?.signal?.addEventListener('abort', () => this.listeners.delete(listener));
  }
}

const channelDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'BroadcastChannel');

// The failure paths log on purpose; a file-scope spy keeps the expected noise
// out of every run without being reinstalled per test.
const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
// Paths the reader did not start warn instead, for the same reason.
const consoleWarn = jest.spyOn(console, 'warn').mockImplementation(() => {});

describe('dotPadSession', () => {
  beforeEach(() => {
    pageScope().window = globalThis;
    FakeChannel.hub = new Set();
    pageScope().BroadcastChannel = FakeChannel;
    consoleError.mockClear();
    consoleWarn.mockClear();
  });

  afterEach(() => {
    delete pageScope().DotPadSDK;
    delete pageScope().window;
    unsetPolicy();
    if (navigatorDescriptor === undefined) {
      delete pageScope().navigator;
    } else {
      Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
    }
  });

  afterAll(() => {
    consoleError.mockRestore();
    consoleWarn.mockRestore();
    if (channelDescriptor === undefined) {
      delete pageScope().BroadcastChannel;
    } else {
      Object.defineProperty(globalThis, 'BroadcastChannel', channelDescriptor);
    }
  });

  describe('support detection', () => {
    it('should report no support when the browser has no Bluetooth', async () => {
      setNavigator({ userAgent: 'test' });

      const session = await loadSession();

      expect(session.isSupported).toBe(false);
    });

    it('should ask for HTTPS on a page opened over plain HTTP', async () => {
      // Browsers leave the device APIs out of a page that is not secure.
      setNavigator({ userAgent: 'test' });
      pageScope().window = { isSecureContext: false };

      const session = await loadSession();
      const state = await session.connect('bluetooth');

      expect(state.status).toBe('unavailable');
      expect(state.message).toContain('was not opened over HTTPS');
    });

    it('should not ask for HTTPS where the page is secure', async () => {
      setNavigator({ userAgent: 'test' });
      pageScope().window = { isSecureContext: true };

      const session = await loadSession();
      const state = await session.connect('bluetooth');

      expect(state.status).toBe('unavailable');
      expect(state.message).toContain('needs a Chromium browser');
      expect(state.message).not.toContain('HTTPS');
    });

    it('should report support when the browser exposes Bluetooth', async () => {
      setNavigator({ bluetooth: {} });

      const session = await loadSession();

      expect(session.isSupported).toBe(true);
    });

    it('should report each transport separately', async () => {
      // A page may permit one and not the other -- Permissions Policy gates
      // them independently, and Web Serial does not exist on Android at all.
      // Collapsing the two into one answer would make a USB-only page look as
      // though it could reach nothing.
      setNavigator({ serial: {} });

      const session = await loadSession();

      expect(session.supports('serial')).toBe(true);
      expect(session.supports('bluetooth')).toBe(false);
      expect(session.isSupported).toBe(true);
    });

    it('should not offer WebHID, which a DotPad does not speak', async () => {
      // WebHID is how a Monarch is reached. A DotPad answers only its
      // vendor's protocol, so a page with WebHID and nothing else cannot
      // reach one.
      setNavigator({ hid: {} });

      const session = await loadSession();

      expect(session.transports).toEqual(['bluetooth', 'serial']);
      expect(session.supports('hid')).toBe(false);
      expect(session.isSupported).toBe(false);
    });

    it('should report support when only Bluetooth is available', async () => {
      setNavigator({ bluetooth: {} });

      const session = await loadSession();

      expect(session.supports('bluetooth')).toBe(true);
      expect(session.supports('serial')).toBe(false);
    });

    it('should report no support for either transport without a navigator', async () => {
      setNavigator(undefined);

      const session = await loadSession();

      expect(session.supports('bluetooth')).toBe(false);
      expect(session.supports('serial')).toBe(false);
    });

    it('should report no support when there is no navigator at all', async () => {
      setNavigator(undefined);

      const session = await loadSession();

      expect(session.isSupported).toBe(false);
    });

    it('should report no support when Permissions Policy denies the feature', async () => {
      // Presence is not permission. Measured in Chromium, a cross-origin frame
      // without `allow` keeps `navigator.serial` and only loses
      // `navigator.bluetooth`, so trusting the object would put a USB button in
      // front of a reader that can only answer with a SecurityError.
      setNavigator({ bluetooth: {}, serial: {} });
      setPolicy(() => false);

      const session = await loadSession();

      expect(session.supports('bluetooth')).toBe(false);
      expect(session.supports('serial')).toBe(false);
    });

    it('should ask the policy about each feature by name', async () => {
      setNavigator({ bluetooth: {}, serial: {} });
      setPolicy(name => name === 'serial');

      const session = await loadSession();

      expect(session.supports('serial')).toBe(true);
      expect(session.supports('bluetooth')).toBe(false);
    });

    it('should not ask the policy about an API the browser does not have', async () => {
      // Chromium without Web Bluetooth does not know the policy name either,
      // and answers a question about it with a console warning rather than a
      // throw: "Unrecognized feature: 'bluetooth'." each time braille was
      // turned on. A missing API is already the answer.
      setNavigator({ serial: {} });
      const allowsFeature = jest.fn((_name: string) => true);
      setPolicy(allowsFeature);

      const session = await loadSession();

      expect(session.supports('bluetooth')).toBe(false);
      expect(session.supports('serial')).toBe(true);
      expect(allowsFeature).not.toHaveBeenCalledWith('bluetooth');
      expect(allowsFeature).toHaveBeenCalledWith('serial');
    });

    it('should fall back to the presence check when the policy does not know the feature', async () => {
      // Browsers that predate a feature name throw on it rather than answering
      // false, and a throw is not a denial.
      setNavigator({ bluetooth: {} });
      setPolicy(() => {
        throw new TypeError('unrecognised feature name');
      });

      const session = await loadSession();

      expect(session.supports('bluetooth')).toBe(true);
      expect(session.supports('serial')).toBe(false);
    });

    it('should fall back to the presence check where there is no policy to ask', async () => {
      setNavigator({ bluetooth: {} });
      Object.defineProperty(globalThis, 'document', {
        value: {},
        configurable: true,
        writable: true,
      });

      const session = await loadSession();

      expect(session.supports('bluetooth')).toBe(true);
    });
  });

  describe('taking up a display the page was already granted', () => {
    // Every chart in a notebook is its own iframe, so every chart is its own
    // copy of this module with its own connection — a live BluetoothDevice or
    // SerialPort cannot cross a frame boundary. The permission can: `srcdoc`
    // frames inherit the embedder's origin. These cases hold the consequence
    // to its contract, which is that the reader pairs once for the page.

    it('should connect to a granted DotPad without opening a picker', async () => {
      const vendor = createVendor();
      setGrantedNavigator({ ports: [grantedPort(1027, 24592)] });
      installVendor(vendor);
      const session = await loadSession();

      const adopted = await session.adopt();

      expect(adopted).toBe(true);
      expect(session.isConnected).toBe(true);
      // The whole point: no picker was opened, so no user gesture was needed.
      expect(vendor.counts.scans).toBe(0);
    });

    it('should take the display over from another chart on the page, with no second connect', async () => {
      // The reader connected in one chart and tabbed to the next. That chart
      // is another frame, and the first one kept the device open, so the
      // second found it busy and the reader had to connect again in every
      // chart. It is asked for now, and handed over.
      const vendor = createVendor();
      setGrantedNavigator({ ports: [grantedPort(1027, 24592)] });
      installVendor(vendor);
      const first = await loadSession();
      await first.connect('serial');
      const second = await loadSession();
      let closedBeforeOpen = false;
      vendor.hooks.connectDevice = () => {
        closedBeforeOpen = vendor.disconnected.length === 1;
        return Promise.resolve(DEVICE);
      };

      const adopted = await second.adopt();

      expect(adopted).toBe(true);
      expect(second.isConnected).toBe(true);
      expect(first.isConnected).toBe(false);
      // Closed where it was open before it is opened here: a device is open
      // in one frame at a time.
      expect(closedBeforeOpen).toBe(true);
      expect(vendor.counts.scans).toBe(1);
    });

    it('should give the display back when taking it over fails', async () => {
      // The ask closes a connection that was working. Opening it here can
      // still fail -- a Bluetooth link dropping as it reconnects -- and the
      // reader would then have no display anywhere.
      const vendor = createVendor();
      setGrantedNavigator({ ports: [grantedPort(1027, 24592)] });
      installVendor(vendor);
      const first = await loadSession();
      await first.connect('serial');
      const second = await loadSession();
      let refusals = 1;
      vendor.hooks.connectDevice = () => {
        if (refusals > 0) {
          refusals -= 1;
          return Promise.reject(new Error('link dropped'));
        }
        return Promise.resolve(DEVICE);
      };

      const adopted = await second.adopt();
      await new Promise<void>(resolve => setTimeout(resolve, 400));

      expect(adopted).toBe(false);
      expect(second.isConnected).toBe(false);
      expect(first.isConnected).toBe(true);
    });

    it('should keep a display nobody else asks for', async () => {
      const vendor = createVendor();
      setGrantedNavigator({ ports: [grantedPort(1027, 24592)] });
      installVendor(vendor);
      const session = await loadSession();

      await session.connect('serial');
      await new Promise<void>(resolve => setTimeout(resolve, 200));

      expect(session.isConnected).toBe(true);
      expect(vendor.disconnected).toEqual([]);
    });

    it('should leave alone a granted port that is not a DotPad', async () => {
      // A page may hold a serial permission for something else entirely.
      // Opening that would be worse than doing nothing.
      const vendor = createVendor();
      setGrantedNavigator({ ports: [grantedPort(9999, 1)] });
      installVendor(vendor);
      const session = await loadSession();

      const adopted = await session.adopt();

      expect(adopted).toBe(false);
      expect(session.isConnected).toBe(false);
    });

    it('should match a granted Bluetooth device by the scanner own prefix', async () => {
      const vendor = createVendor();
      setGrantedNavigator({ devices: [{ name: 'Nothing' }, { name: 'DotPad 320' }] });
      installVendor(vendor);
      const session = await loadSession();

      const adopted = await session.adopt();

      expect(adopted).toBe(true);
      expect(vendor.counts.bleConnects).toBe(1);
    });

    it('should open the device once when asked twice before the first answers', async () => {
      // Two quick presses of `b` ask twice before the first adoption has
      // resolved. Both must get the one connection rather than each opening
      // the device.
      const vendor = createVendor();
      setGrantedNavigator({ devices: [{ name: 'DotPad 320' }] });
      installVendor(vendor);
      const session = await loadSession();

      const results = await Promise.all([session.adopt(), session.adopt()]);

      expect(results).toEqual([true, true]);
      expect(vendor.counts.bleConnects).toBe(1);
      expect(session.isConnected).toBe(true);
    });

    it('should leave alone a granted Bluetooth device that is not a DotPad', async () => {
      const vendor = createVendor();
      setGrantedNavigator({ devices: [{ name: 'Some Keyboard' }] });
      installVendor(vendor);
      const session = await loadSession();

      expect(await session.adopt()).toBe(false);
    });

    it('should do nothing when a display is already connected here', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);
      setGrantedNavigator({ ports: [grantedPort(1027, 24592)] });

      expect(await session.adopt()).toBe(false);
    });

    it('should try the cabled display when the wireless one cannot be opened', async () => {
      // The likeliest failure is another frame already holding that device,
      // and that says nothing about the other transport. A reader who granted
      // both should not lose the cable because the radio is busy.
      const vendor = createVendor();
      let attempted = 0;
      vendor.hooks.connectDevice = (): Promise<DotPadVendorDevice> => {
        attempted += 1;
        if (attempted === 1) {
          throw new Error('already open in another frame');
        }
        return Promise.resolve(DEVICE);
      };
      setGrantedNavigator({
        devices: [{ name: 'DotPad 320' }],
        ports: [grantedPort(1027, 24592)],
      });
      installVendor(vendor);
      const session = await loadSession();

      const adopted = await session.adopt();

      expect(adopted).toBe(true);
      expect(attempted).toBe(2);
      // The busy radio is ordinary here and nobody asked: a warning, not an error.
      expect(consoleError).not.toHaveBeenCalled();
      expect(consoleWarn).toHaveBeenCalledWith('DotPad could not be reconnected:', 'already open in another frame');
    });

    it('should report no support rather than throwing where the lookups do not exist', async () => {
      // `getDevices` is not in every Chromium build.
      const vendor = createVendor();
      setNavigator({ bluetooth: {}, serial: {} });
      installVendor(vendor);
      const session = await loadSession();

      expect(await session.adopt()).toBe(false);
    });
  });

  describe('when there is nothing to adopt', () => {
    // Turning braille on asks to adopt a display every time. Most readers
    // have no DotPad, and many are in browsers that cannot reach one, so this
    // path must not fetch a third-party SDK or put an error in the console:
    // an exported chart may be meant to work offline, and a CSP or an offline
    // page would otherwise log a failure for a device nobody plugged in.

    /** Module name a probe SDK is served under, so an import can be seen. */
    const PROBE_URL = 'maidr-dotpad-sdk-probe';

    let imports = 0;

    beforeEach(() => {
      imports = 0;
      pageScope().MAIDR_DOTPAD_SDK_URL = PROBE_URL;
      jest.doMock(PROBE_URL, () => {
        imports += 1;
        throw new Error('the SDK was fetched');
      }, { virtual: true });
    });

    afterEach(() => {
      delete pageScope().MAIDR_DOTPAD_SDK_URL;
      jest.dontMock(PROBE_URL);
    });

    it('should not import the SDK where neither transport is supported', async () => {
      setNavigator({ userAgent: 'test' });
      const session = await loadSession();

      expect(await session.adopt()).toBe(false);
      expect(imports).toBe(0);
      expect(consoleError).not.toHaveBeenCalled();
    });

    it('should not import the SDK when the page was granted nothing', async () => {
      setGrantedNavigator({ devices: [], ports: [] });
      const session = await loadSession();

      expect(await session.adopt()).toBe(false);
      expect(imports).toBe(0);
      expect(consoleError).not.toHaveBeenCalled();
    });

    it('should not import the SDK when the only granted port is some other device', async () => {
      setGrantedNavigator({ ports: [grantedPort(9999, 1)] });
      const session = await loadSession();

      expect(await session.adopt()).toBe(false);
      expect(imports).toBe(0);
    });

    it('should not import the SDK when looking up granted devices is refused', async () => {
      setNavigator({
        bluetooth: { getDevices: async () => Promise.reject(new Error('SecurityError')) },
        serial: { getPorts: async () => Promise.reject(new Error('SecurityError')) },
      });
      const session = await loadSession();

      expect(await session.adopt()).toBe(false);
      expect(imports).toBe(0);
      expect(consoleError).not.toHaveBeenCalled();
    });

    it('should warn rather than error when a granted display cannot fetch the SDK', async () => {
      // Something was granted, so the SDK is worth asking for -- but the
      // reader did not ask, so a failure is a warning, not an error.
      setGrantedNavigator({ ports: [grantedPort(1027, 24592)] });
      const session = await loadSession();

      expect(await session.adopt()).toBe(false);
      expect(imports).toBe(1);
      expect(consoleError).not.toHaveBeenCalled();
      expect(consoleWarn).toHaveBeenCalledWith('DotPad SDK could not be loaded:', 'the SDK was fetched');
    });

    it('should still report an SDK failure as an error when the reader connects', async () => {
      setNavigator({ bluetooth: {} });
      const session = await loadSession();

      const state = await session.connect('bluetooth');

      expect(state.status).toBe('unavailable');
      expect(imports).toBe(1);
      expect(consoleError).toHaveBeenCalledWith('DotPad SDK could not be loaded:', 'the SDK was fetched');
    });
  });

  describe('closing a display', () => {
    it('should let a frame already queued reach the display before closing it', async () => {
      // A frame and then the close: a chart handing the display to another
      // frame, or the reader disconnecting straight after a move. A close that
      // does not wait for the queue shuts the device under a frame still on
      // its way out.
      const vendor = createVendor();
      setGrantedNavigator({ ports: [grantedPort(1027, 24592)] });
      installVendor(vendor);
      const session = await loadSession();
      await session.adopt();
      const closesBeforeTheFrame: number[] = [];
      vendor.hooks.onGraphic = (): void => {
        closesBeforeTheFrame.push(vendor.disconnected.length);
      };

      session.writeGraphic('00');
      session.disconnect();
      await flushWrites();

      expect(closesBeforeTheFrame).toEqual([0]);
      expect(vendor.disconnected).toEqual([DEVICE]);
    });

    it('should close the display even when the queued frame is refused', async () => {
      // The frame is a courtesy; closing the device is not. A write the SDK
      // throws on must not leave the display open to a chart the reader has
      // left.
      const vendor = createVendor();
      setGrantedNavigator({ ports: [grantedPort(1027, 24592)] });
      installVendor(vendor);
      const session = await loadSession();
      await session.adopt();
      vendor.hooks.onGraphic = (): void => {
        throw new Error('frame dropped');
      };

      session.writeGraphic('00');
      session.disconnect();
      await flushWrites();

      expect(vendor.disconnected).toEqual([DEVICE]);
    });

    it('should close the display rather than wait for ever on a write that never finishes', async () => {
      // A transport that has stopped acknowledging would otherwise keep the
      // device checked out of the whole page: nothing drains the queue, so a
      // close that waits on it never runs and no other chart can adopt.
      jest.useFakeTimers();
      try {
        const vendor = createVendor();
        setGrantedNavigator({ ports: [grantedPort(1027, 24592)] });
        installVendor(vendor);
        const session = await loadSession();
        // Adopting first asks the page's other frames for the display, and
        // that ask waits on a timer of its own.
        const adoption = session.adopt();
        await jest.advanceTimersByTimeAsync(1000);
        await adoption;
        vendor.hooks.onText = (): Promise<void> => new Promise<void>(() => {});

        session.writeText('2801');
        session.disconnect();
        await jest.advanceTimersByTimeAsync(5000);

        expect(vendor.disconnected).toEqual([DEVICE]);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('braille translation', () => {
    it('should ask the SDK for contracted braille once connected', async () => {
      const vendor = createVendor();

      const { session } = await connectSession(vendor);

      // Grade 2 rather than grade 1: contractions are most of the difference
      // between a value fitting a twenty-cell line and needing to be panned.
      expect(vendor.translation.grade).toBe(2);
      expect(vendor.translation.language).toBe(ENGLISH_TABLE);
      expect(session.canTranslate).toBe(true);
    });

    /**
     * Swaps the fake's LiblouisManager for the DotBrailleModule SDK 3.0.4
     * replaced it with.
     * @param vendor - The fake to change
     * @returns What the SDK was last pointed at, read after connecting
     */
    function asEngineSdk(vendor: Vendor): () => string | null {
      let engineAssets: string | null = null;
      delete (vendor.module as { LiblouisManager?: unknown }).LiblouisManager;
      Object.assign(vendor.module, {
        DotBrailleModule: {
          setEngineAssetBaseUrl: (url: string): void => {
            engineAssets = url;
          },
        },
      });
      return () => engineAssets;
    }

    describe('with a host-served SDK URL', () => {
      beforeEach(() => {
        pageScope().MAIDR_DOTPAD_SDK_URL = 'https://host.example/dotpad/DotPadSDK-3.0.5.js';
      });

      afterEach(() => {
        delete pageScope().MAIDR_DOTPAD_SDK_URL;
      });

      it('should point an SDK 3.0.4 engine at the lib/ beside the module', async () => {
        const vendor = createVendor();
        const engineAssets = asEngineSdk(vendor);

        await connectSession(vendor);

        // 3.0.4 has no default of its own, so leaving it unset would refuse
        // every translation on a page that serves its own copy.
        expect(engineAssets()).toBe('https://host.example/dotpad/lib/');
      });

      it('should leave an older SDK on its own default', async () => {
        const vendor = createVendor();

        await connectSession(vendor);

        expect(vendor.translation.assetBaseUrl).toBeNull();
      });
    });

    it('should point an older SDK at the pinned mirror\'s liblouis build', async () => {
      const vendor = createVendor();

      await connectSession(vendor);

      // The pinned release's own lib/ holds the engine that replaced liblouis,
      // which an SDK with LiblouisManager cannot load.
      expect(vendor.translation.assetBaseUrl)
        .toBe(new URL('../3.0.3/lib/', sdkManifest.baseUrl).href);
    });

    it('should point an SDK 3.0.4 braille engine at the pinned release\'s files', async () => {
      const vendor = createVendor();
      // 3.0.4 replaced LiblouisManager.setAssetBaseUrl with this; without the
      // call its engine refuses every translation and the line falls back.
      const engineAssets = asEngineSdk(vendor);

      const { session } = await connectSession(vendor);

      expect(engineAssets()).toBe(`${sdkManifest.baseUrl}${sdkManifest.assetDir}`);
      expect(session.canTranslate).toBe(true);
    });

    it('should translate through the SDK rather than word-wrapping there', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);

      const hex = await session.translate('the');

      // MAIDR windows the line itself against the cell count the device
      // reported, so a wrap inserted by the SDK would fight that.
      expect(hex).toBe('1e15');
      expect(vendor.translation.requests).toEqual([{ text: 'the', wordWrap: false }]);
    });

    it('should report no translation when the SDK has no language tables', async () => {
      const vendor = createVendor();
      const bare = { DotPadSDK: vendor.module.DotPadSDK, DotPadScanner: vendor.module.DotPadScanner };
      setNavigator({ bluetooth: {} });
      pageScope().window = globalThis;
      pageScope().DotPadSDK = bare;
      const session = await loadSession();
      await session.connect();

      // An older SDK build still drives the pins; only the contracted text
      // line is lost, and the caller falls back rather than going silent.
      expect(session.isConnected).toBe(true);
      expect(session.canTranslate).toBe(false);
      expect(await session.translate('the')).toBeNull();
    });

    it('should fall back rather than throw when translation fails', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);
      vendor.hooks.translate = (): Promise<string> => Promise.reject(new Error('no tables'));

      expect(await session.translate('the')).toBeNull();
    });

    it('should fall back when the SDK answers with nothing', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);
      vendor.hooks.translate = (): Promise<string> => Promise.resolve('');

      expect(await session.translate('the')).toBeNull();
    });

    it('should not translate before anything is connected', async () => {
      const session = await loadSession();

      expect(session.canTranslate).toBe(false);
      expect(await session.translate('the')).toBeNull();
    });
  });

  describe('connect over USB', () => {
    it('should scan and connect over serial rather than Bluetooth', async () => {
      const vendor = createVendor();

      const { session, state } = await connectSession(vendor, 'serial');

      expect(state.status).toBe('connected');
      expect(state.transport).toBe('serial');
      expect(vendor.counts.usbScans).toBe(1);
      expect(vendor.counts.usbConnects).toBe(1);
      expect(vendor.counts.bleScans).toBe(0);
      expect(vendor.counts.bleConnects).toBe(0);
      expect(session.isConnected).toBe(true);
    });

    it('should record the transport it connected over', async () => {
      const vendor = createVendor();

      const { state } = await connectSession(vendor, 'bluetooth');

      // The two differ enough in responsiveness that a reader on a slow
      // display should be able to see which one they got.
      expect(state.transport).toBe('bluetooth');
    });

    it('should refuse USB on a page that only permits Bluetooth', async () => {
      const vendor = createVendor();
      setNavigator({ bluetooth: {} });
      installVendor(vendor);
      const session = await loadSession();

      const state = await session.connect('serial');

      expect(state.status).toBe('unavailable');
      expect(state.message).toContain('USB');
      expect(vendor.counts.scans).toBe(0);
    });

    it('should refuse Bluetooth on a page that only permits USB', async () => {
      const vendor = createVendor();
      setNavigator({ serial: {} });
      installVendor(vendor);
      const session = await loadSession();

      const state = await session.connect('bluetooth');

      expect(state.status).toBe('unavailable');
      expect(state.message).toContain('Bluetooth');
      expect(vendor.counts.scans).toBe(0);
    });

    it('should clear the transport when the device drops', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor, 'serial');

      vendor.fireMessage('Disconnected');

      expect(session.current.transport).toBeNull();
      expect(session.isConnected).toBe(false);
    });

    it('should clear the transport on an explicit disconnect', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor, 'serial');

      session.disconnect();

      expect(session.current.transport).toBeNull();
    });
  });

  describe('connect', () => {
    it('should resolve as unavailable with a message when Bluetooth is missing', async () => {
      setNavigator({ userAgent: 'test' });
      const vendor = createVendor();
      installVendor(vendor);
      const session = await loadSession();

      const state = await session.connect();

      expect(state.status).toBe('unavailable');
      expect(state.message.length).toBeGreaterThan(0);
      expect(vendor.counts.sdks).toBe(0);
      expect(vendor.counts.scans).toBe(0);
      expect(session.isConnected).toBe(false);
    });

    it('should resolve as unavailable when the page carries no vendor SDK', async () => {
      setNavigator({ bluetooth: {} });
      installVendor(undefined);
      const session = await loadSession();

      const state = await session.connect();

      expect(state.status).toBe('unavailable');
      expect(state.message.length).toBeGreaterThan(0);
      expect(session.isConnected).toBe(false);
    });

    it('should connect and report the geometry the device itself reports', async () => {
      const vendor = createVendor();
      setNavigator({ bluetooth: {} });
      installVendor(vendor);
      const session = await loadSession();
      const seen: DotPadState[] = [];
      session.onStateChange(state => seen.push(state));

      const state = await session.connect();

      expect(state.status).toBe('connected');
      expect(state.deviceName).toBe(DEVICE.cellType);
      expect(session.isConnected).toBe(true);
      expect(session.geometry).toEqual({
        cellColumns: 15,
        cellRows: 20,
        textCells: 20,
        dotWidth: 30,
        dotHeight: 80,
      });
      expect(seen.map(entry => entry.status)).toEqual(['connecting', 'connected']);
    });

    it('should derive dot dimensions from the cell counts of a second device shape', async () => {
      const vendor = createVendor({
        isConnect: true,
        cellType: 'DotPad no text line',
        numberCellRows: 4,
        numberCellColumns: 40,
        numberBrailleCellColumns: 0,
      });

      const { session } = await connectSession(vendor);

      expect(session.geometry).toEqual({
        cellColumns: 40,
        cellRows: 4,
        textCells: 0,
        dotWidth: 80,
        dotHeight: 16,
      });
    });

    it('should treat a dismissed picker as disconnected rather than failed', async () => {
      const vendor = createVendor();
      vendor.hooks.scan = (): Promise<unknown> => Promise.resolve(undefined);

      const { session, state } = await connectSession(vendor);

      expect(state.status).toBe('disconnected');
      expect(state.message).toMatch(/selected/i);
      expect(session.isConnected).toBe(false);
    });

    it('should fail without staying connected when the scanner rejects', async () => {
      const vendor = createVendor();
      vendor.hooks.scan = (): Promise<unknown> => Promise.reject(new Error('scan blew up'));

      const { session, state } = await connectSession(vendor);

      expect(state.status).toBe('failed');
      expect(state.message).toBe('scan blew up');
      expect(session.isConnected).toBe(false);
    });

    it('should say the browser refused the page, not ask for HTTPS', async () => {
      // What Chromium throws when the click expired while the SDK loaded.
      const vendor = createVendor();
      vendor.hooks.scan = (): Promise<unknown> => Promise.reject(Object.assign(
        new Error('Must be handling a user gesture to show a permission request.'),
        { name: 'SecurityError' },
      ));

      const { session, state } = await connectSession(vendor);

      expect(state.status).toBe('unavailable');
      expect(state.message).toContain('did not let this page reach a DotPad');
      expect(state.message).toContain('Try connecting again');
      expect(state.message).not.toContain('HTTPS');
      expect(session.isConnected).toBe(false);
    });

    it('should fail without staying connected when connecting rejects', async () => {
      const vendor = createVendor();
      vendor.hooks.connectDevice = (): Promise<DotPadVendorDevice> =>
        Promise.reject(new Error('device refused the connection'));

      const { session, state } = await connectSession(vendor);

      expect(state.status).toBe('failed');
      expect(state.message).toBe('device refused the connection');
      expect(session.isConnected).toBe(false);
      expect(session.geometry).toBeNull();
    });

    it('should fail when the SDK returns no device', async () => {
      const vendor = createVendor();
      vendor.hooks.connectDevice = (): Promise<null> => Promise.resolve(null);

      const { session, state } = await connectSession(vendor);

      expect(state.status).toBe('failed');
      expect(state.message.length).toBeGreaterThan(0);
      expect(session.isConnected).toBe(false);
    });

    it('should not reopen the picker when a device is already connected', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);

      const state = await session.connect();

      expect(state.status).toBe('connected');
      expect(vendor.counts.scans).toBe(1);
      expect(vendor.counts.sdks).toBe(1);
    });
  });

  describe('writes', () => {
    it('should write nothing at all while disconnected', async () => {
      const vendor = createVendor();
      setNavigator({ bluetooth: {} });
      installVendor(vendor);
      const session = await loadSession();

      session.writeGraphic('ff00');
      session.writeGraphicRow(0, 'ff');
      session.writeText('2801');
      await flushWrites();

      expect(vendor.writes).toEqual([]);
      expect(consoleError).not.toHaveBeenCalled();
    });

    it('should send a full graphic frame in graphic mode once connected', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);

      session.writeGraphic('ff00ff');
      await flushWrites();

      expect(vendor.writes).toEqual([{ kind: 'graphic', hex: 'ff00ff', mode: 'GraphicMode' }]);
    });

    it('should address graphic row 0 as line 1, past the braille text line', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);

      session.writeGraphicRow(0, 'aa');
      await flushWrites();

      expect(vendor.writes).toEqual([
        { kind: 'line', lineId: 1, startCell: 0, hex: 'aa', mode: 'GraphicMode' },
      ]);
    });

    it('should keep the row offset on the last row of the graphic area', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);

      session.writeGraphicRow(19, 'bb');
      await flushWrites();

      expect(vendor.writes).toEqual([
        { kind: 'line', lineId: 20, startCell: 0, hex: 'bb', mode: 'GraphicMode' },
      ]);
    });

    it('should send braille cells to the text line in text mode', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);

      session.writeText('281b');
      await flushWrites();

      expect(vendor.writes).toEqual([{ kind: 'text', hex: '281b', mode: 'TextMode' }]);
    });

    it('should hold a write back until the one in flight finishes', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);
      let release = (): void => {};
      vendor.hooks.onText = (): Promise<void> => new Promise<void>((resolve) => {
        release = resolve;
      });

      session.writeText('2801');
      session.writeGraphic('ff');
      await flushWrites();

      expect(vendor.writes).toEqual([{ kind: 'text', hex: '2801', mode: 'TextMode' }]);

      release();
      await flushWrites();

      expect(vendor.writes).toEqual([
        { kind: 'text', hex: '2801', mode: 'TextMode' },
        { kind: 'graphic', hex: 'ff', mode: 'GraphicMode' },
      ]);
    });

    it('should swallow a failed write and still deliver the next one', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);
      vendor.hooks.onGraphic = (): void => {
        throw new Error('frame dropped');
      };

      expect(() => session.writeGraphic('ff')).not.toThrow();
      await flushWrites();
      vendor.hooks.onGraphic = (): void => {};
      session.writeGraphic('00');
      await flushWrites();

      expect(vendor.writes).toEqual([{ kind: 'graphic', hex: '00', mode: 'GraphicMode' }]);
      expect(consoleError).toHaveBeenCalled();
    });

    it('should announce a failed write', async () => {
      // Swallowing the error keeps the reader's navigation going, which is
      // right, but it also hides the one fact a caller sending partial frames
      // cannot do without. Anything holding a model of what the device shows
      // has to be told the model is now wrong, or it will keep sending
      // differences against a frame that never arrived.
      const vendor = createVendor();
      const { session } = await connectSession(vendor);
      const failures = jest.fn();
      session.onWriteFailure(failures);
      vendor.hooks.onGraphic = (): void => {
        throw new Error('frame dropped');
      };

      session.writeGraphic('ff');
      await flushWrites();

      expect(failures).toHaveBeenCalledTimes(1);
    });

    it('should not announce a write that landed', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);
      const failures = jest.fn();
      session.onWriteFailure(failures);

      session.writeGraphic('ff');
      session.writeGraphicRow(0, 'aa');
      await flushWrites();

      expect(failures).not.toHaveBeenCalled();
    });

    it('should announce a failed row write too', async () => {
      // A dropped row is the quieter of the two and the harder to recover
      // from: it leaves most of the picture right, so nothing about the
      // display says it should not be trusted.
      const vendor = createVendor();
      const { session } = await connectSession(vendor);
      const failures = jest.fn();
      session.onWriteFailure(failures);
      vendor.hooks.onLine = (): void => {
        throw new Error('line dropped');
      };

      session.writeGraphicRow(0, 'aa');
      await flushWrites();

      expect(failures).toHaveBeenCalledTimes(1);
    });
  });

  describe('vibration', () => {
    /**
     * The vendor module with an SDK that can vibrate, recording each request.
     * @param vendor - The module to extend
     * @param requests - Where each vibration request is recorded
     */
    function vibratingVendor(vendor: Vendor, requests: unknown[][]): Vendor {
      const Base = vendor.module.DotPadSDK;
      class VibratingSdk extends Base {
        public override requestVibrator = (...args: unknown[]): void => {
          requests.push(args);
        };
      }
      return { ...vendor, module: { ...vendor.module, DotPadSDK: VibratingSdk } };
    }

    it('should buzz the connected device through the SDK', async () => {
      const requests: unknown[][] = [];
      const { session } = await connectSession(vibratingVendor(createVendor(), requests));

      expect(session.vibrate()).toBe(true);
      await flushWrites();

      // One long pulse, not the SDK's default double pulse: the display gives
      // that one when it connects, and the two must not feel alike.
      expect(requests).toEqual([[DEVICE, 300, 0, 1]]);
    });

    it('should report a vibration the device refused after it was queued', async () => {
      // The request is queued behind the frame, so the answer comes later
      // than the return value. Refused, the reader would get no buzz and no
      // speech.
      const Base = createVendor();
      class RefusingSdk extends Base.module.DotPadSDK {
        public override requestVibrator = (): void => {
          throw new Error('not supported by this firmware');
        };
      }
      const { session } = await connectSession({ ...Base, module: { ...Base.module, DotPadSDK: RefusingSdk } });
      const onFailure = jest.fn();
      const writeFailure = jest.fn();
      session.onWriteFailure(writeFailure);

      expect(session.vibrate(onFailure)).toBe(true);
      await flushWrites();

      expect(onFailure).toHaveBeenCalledTimes(1);
      // A refused buzz leaves every pin as it was, so it is no reason to
      // repaint the display.
      expect(writeFailure).not.toHaveBeenCalled();
    });

    it('should report a vibration the device rejected asynchronously', async () => {
      const Base = createVendor();
      class RejectingSdk extends Base.module.DotPadSDK {
        public override requestVibrator = (): Promise<void> => Promise.reject(new Error('busy'));
      }
      const { session } = await connectSession({ ...Base, module: { ...Base.module, DotPadSDK: RejectingSdk } });
      const onFailure = jest.fn();

      session.vibrate(onFailure);
      await flushWrites();

      expect(onFailure).toHaveBeenCalledTimes(1);
    });

    it('should report that it could not when the SDK has no vibrator', async () => {
      const { session } = await connectSession(createVendor());

      expect(session.vibrate()).toBe(false);
    });

    it('should report that it could not while disconnected', async () => {
      const requests: unknown[][] = [];
      setNavigator({ bluetooth: {} });
      installVendor(vibratingVendor(createVendor(), requests));
      const session = await loadSession();

      expect(session.vibrate()).toBe(false);
      await flushWrites();

      expect(requests).toEqual([]);
    });
  });

  describe('vendor callbacks', () => {
    it('should return to disconnected and drop the geometry when the device drops', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);
      const seen: DotPadState[] = [];
      session.onStateChange(state => seen.push(state));

      vendor.fireMessage('Disconnected');

      expect(session.current.status).toBe('disconnected');
      expect(session.current.deviceName).toBeNull();
      expect(session.geometry).toBeNull();
      expect(session.isConnected).toBe(false);
      expect(seen).toHaveLength(1);
    });

    it('should ignore a disconnect reported for some other device', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);

      vendor.fireMessage('Disconnected', { ...DEVICE, cellType: 'someone else' });

      expect(session.current.status).toBe('connected');
      expect(session.isConnected).toBe(true);
    });

    it('should map the vendor panning keys onto MAIDR keys', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);
      const keys: string[] = [];
      session.onKey(key => keys.push(key));

      vendor.fireKeyDown('PanningLeft');
      vendor.fireKeyDown('PanningRight');

      expect(keys).toEqual(['panLeft', 'panRight']);
    });

    it('should map the vendor function keys onto MAIDR keys', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);
      const keys: string[] = [];
      session.onKey(key => keys.push(key));

      vendor.fireKeyDown('KeyFunction1');
      vendor.fireKeyDown('KeyFunction4');

      expect(keys).toEqual(['function1', 'function4']);
    });

    it('should fire nothing for a key it does not recognise', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);
      const keys: string[] = [];
      session.onKey(key => keys.push(key));

      vendor.fireKeyDown('KeyFunction9');
      vendor.fireKeyDown('PanningUp');

      expect(keys).toEqual([]);
    });

    // The key table is a plain object literal, so a naive `VENDOR_KEYS[key]`
    // lookup walks `Object.prototype`: a vendor key called `constructor` — or
    // `toString`, or `valueOf` — resolves to a function, passes an
    // `!== undefined` guard, and is fired as though it were a `DotPadKey`,
    // handing every listener a value outside the union it is typed against.
    // The own-property check is what stops that, and this pins it.
    it('should fire nothing for a key named after an inherited property', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);
      const keys: string[] = [];
      session.onKey(key => keys.push(key));

      vendor.fireKeyDown('constructor');
      vendor.fireKeyDown('toString');

      expect(keys).toEqual([]);
    });
  });

  describe('disconnect', () => {
    it('should close the vendor connection and clear the state', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);

      session.disconnect();

      // The state is disconnected at once; the device is closed behind
      // whatever was already queued for it.
      expect(session.current.status).toBe('disconnected');
      expect(session.current.deviceName).toBeNull();
      expect(session.geometry).toBeNull();
      expect(session.isConnected).toBe(false);

      await flushWrites();

      expect(vendor.disconnected).toEqual([DEVICE]);
    });

    it('should stop writes from reaching the device once disconnected', async () => {
      const vendor = createVendor();
      const { session } = await connectSession(vendor);

      session.disconnect();
      session.writeGraphic('ff');
      session.writeGraphicRow(0, 'ff');
      session.writeText('2801');
      await flushWrites();

      expect(vendor.writes).toEqual([]);
    });
  });
});
