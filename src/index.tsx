import type { MaidrLiveApi, MaidrRuntimeInfo } from './service/liveData';
import type { Maidr } from './type/grammar';
import {
  claimPlotlyExamination,
  deferWhilePlotlyDraws,
  extractPlotlyData,
  followPlotlyRedraws,
  forgetPlotlyExamination,
  isPlotlyPlot,
  normalizePlotlySvg,
} from './adapters/plotly';
import { installHostGuards } from './service/hostGuard';
import { liveDataManager } from './service/liveData';
import { DomEventType } from './type/event';
import { Constant } from './util/constant';
import { disposeMaidrOnElement, initMaidrOnElement } from './util/initMaidr';
import { MAIDR_VERSION } from './util/version';

declare global {
  interface Window {
    maidr?: Maidr;
    /**
     * Realtime/streaming data API. Use `setData` to replace chart data,
     * `appendData` to stream individual points into live charts, and
     * `navigateTo` to move a chart's cursor to a position the host chose.
     * `version` and `features` say what this build is and does, for a
     * binding deciding whether it still needs its own copy of something.
     */
    maidrLive?: MaidrLiveApi & MaidrRuntimeInfo;
    /**
     * Disconnects all MAIDR MutationObservers to free memory.
     * Call this when cleaning up in SPAs or before page unload.
     */
    disconnectMaidrObservers?: () => void;
  }
}

// Expose the realtime data API globally for script-tag consumers.
if (window.maidrLive) {
  console.warn('[maidr] window.maidrLive is being redefined — was the maidr script loaded twice?');
}
window.maidrLive = {
  setData: maidr => liveDataManager.setData(maidr),
  appendData: (point, options) => liveDataManager.appendData(point, options),
  // Only the id: a target the page sets is the host's, whatever else it passes.
  navigateTo: (target, options) => liveDataManager.navigateTo(target, { id: options?.id }),
  version: MAIDR_VERSION,
  // Raised when what a feature covers grows, so a binding can tell a build
  // that guards one more host from one that does not. Frozen: a binding reads
  // these to decide whether to stand its own copy down.
  features: Object.freeze({ hostGuards: 1, focusRing: 1 }),
};

// Now, while the page may still be loading: ioslides binds its key handler
// when it builds the deck at DOMContentLoaded, and only a handler guarded
// before then is guarded at all. Again once the page has loaded, for the
// hosts that appear later in it, reveal.js and Quarto's search among them;
// every chart's focus installs them once more, for a host built later still.
installHostGuards();
if (document.readyState === 'loading') {
  document.addEventListener(DomEventType.DOM_LOADED, installHostGuards);
}
if (document.readyState !== 'complete') {
  window.addEventListener('load', installHostGuards);
}

/** Stores active MutationObservers for cleanup. */
let maidrAttributeObserver: MutationObserver | null = null;
let plotlyDivObserver: MutationObserver | null = null;

/** A plotly chart MAIDR bound by itself, and what it last read from it. */
interface PlotlyBinding {
  /** The layer of the drawing MAIDR is mounted on. */
  svg: SVGSVGElement;
  /** Where plotly keeps that layer, which MAIDR never moves. */
  home: Node;
  /** The id the chart was read under, which MAIDR is mounted under. */
  id: string;
  /** The last reading, serialised: a redraw that reads the same changed nothing. */
  read: string;
  /** Stops listening for plotly drawing the chart again. */
  stopFollowing: () => void;
}

/**
 * The plotly charts MAIDR bound by itself. Each is held until its drawing
 * leaves the page or the page stops MAIDR's observers, whichever is first.
 */
const plotlyBindings = new Map<HTMLElement, PlotlyBinding>();

/**
 * Disconnects all MAIDR MutationObservers to prevent memory leaks, and stops
 * listening for plotly's redraws.
 * Exposed as `window.disconnectMaidrObservers()` for SPA cleanup.
 */
function disconnectMaidrObservers(): void {
  if (maidrAttributeObserver) {
    maidrAttributeObserver.disconnect();
    maidrAttributeObserver = null;
  }
  if (plotlyDivObserver) {
    plotlyDivObserver.disconnect();
    plotlyDivObserver = null;
  }
  // The charts stay mounted, as every other chart does; they are no longer
  // read again, and nothing here holds them once the page lets go of them.
  for (const binding of plotlyBindings.values()) {
    binding.stopFollowing();
  }
  plotlyBindings.clear();
}

// Expose cleanup function globally
window.disconnectMaidrObservers = disconnectMaidrObservers;

// Clean up observers on page unload to prevent memory leaks
window.addEventListener('beforeunload', disconnectMaidrObservers);

if (document.readyState === 'loading') {
  // Support for regular HTML loading.
  document.addEventListener(DomEventType.DOM_LOADED, main);
} else {
  // Support for Jupyter Notebook, since it is in `complete` state.
  main();
}

// Support for third-party adapters (e.g. maidr/anychart) that bind charts
// after the initial DOM scan.  When an adapter sets `maidr-data` on an
// element and dispatches this event, we initialise MAIDR for that element.
//
// This listener is intentionally permanent (never removed) because adapter
// bindings can happen at any point during the page's lifetime — there is no
// deterministic teardown moment.  A WeakSet or similar guard in the adapter
// prevents duplicate initialisation for the same element.
document.addEventListener('maidr:bindchart', ((event: CustomEvent<Maidr>) => {
  const target = event.target;

  // `Element`, not `HTMLElement`: adapters bind the element their charting
  // library rendered, which is usually an `<svg>` — an `SVGElement`. Narrowing
  // to `HTMLElement` here silently dropped every SVG-rooted chart.
  if (!(target instanceof Element))
    return;

  const json = target.getAttribute(Constant.MAIDR_DATA);
  if (json) {
    parseAndInit(target, json, 'maidr-data');
  }
}) as EventListener);

// The other half of that contract: an adapter whose host page discards a chart
// says so, and the instance mounted on it is torn down.
//
// Nothing else can notice. A discarded chart is detached from the document, so
// its own events no longer reach this listener — which is why the element
// travels in `detail` and the event is dispatched on `document` — and the
// re-init path never fires for a chart that does not come back. Without this,
// a reactive document leaks one whole chart per re-render: the Observable
// runtime replaces a cell's output node on every input change, and a reader
// dragging a slider discards one chart per frame.
document.addEventListener('maidr:unbindchart', ((event: CustomEvent<Element>) => {
  const plot = event.detail;
  if (plot instanceof Element) {
    disposeMaidrOnElement(plot);
  }
}) as EventListener);

function parseAndInit(
  plot: Element,
  json: string,
  source: 'maidr' | 'maidr-data',
): void {
  try {
    const maidr = JSON.parse(json) as Maidr;

    // Plotly SVGs need DOM normalization before maidr can process them.
    if (isPlotlyPlot(plot)) {
      normalizePlotlySvg(plot as unknown as SVGSVGElement, maidr);
    }

    initMaidrOnElement(maidr, plot);

    // Stamp the initialised value so the [maidr] attribute observer skips this
    // element when React re-adopts it (childList mutation) and keys any later
    // re-init off a consistent value. Set after init so it survives the DOM
    // replace but before the observer's async callback runs.
    plot.setAttribute('data-maidr-value', json);
  } catch (error) {
    console.error(`Error parsing ${source} attribute:`, error);
  }
}

/**
 * The chart data a page assigned to `window.maidr`, or `null` when there is none.
 *
 * `window.maidr` is not only written by pages: browsers expose any element with
 * `id="maidr"` (or a named form, image or iframe) as a global of that name, so
 * an ordinary `<main id="maidr">` puts a DOM element there. Reading that as
 * chart data used to throw during start-up and take every chart on the page
 * down with it. Only an object with a `subplots` array is treated as data; an
 * element or a collection of them is skipped quietly, since the page did
 * nothing wrong, and anything else is skipped with a warning.
 *
 * @returns The data, or `null`.
 */
function legacyMaidrData(): Maidr | null {
  const value: unknown = window.maidr;
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value === 'object' && Array.isArray((value as { subplots?: unknown }).subplots)) {
    return value as Maidr;
  }
  if (!(value instanceof Element) && !(value instanceof HTMLCollection)) {
    console.warn('[maidr] window.maidr is set but is not MAIDR chart data (it has no subplots array); ignoring it.');
  }
  return null;
}

function main(): void {
  const plotsWithMaidr = document.querySelectorAll<HTMLElement>(
    Constant.MAIDR_JSON_SELECTOR,
  );
  const plots = document.querySelectorAll<HTMLElement>(`[${Constant.MAIDR_DATA}]`);

  if (plotsWithMaidr.length > 0) {
    plotsWithMaidr.forEach((plot) => {
      const maidrAttr = plot.getAttribute(Constant.MAIDR);
      if (maidrAttr) {
        parseAndInit(plot, maidrAttr, 'maidr');
      }
    });
  } else if (plots.length > 0) {
    plots.forEach((plot) => {
      const maidrData = plot.getAttribute(Constant.MAIDR_DATA);
      if (maidrData) {
        parseAndInit(plot, maidrData, 'maidr-data');
      }
    });
  } else {
    // Read only here, where the fallback is actually taken: a page whose
    // charts are bound by attribute never consults `window.maidr`, and must
    // not be warned about whatever an unrelated script left there.
    const legacy = legacyMaidrData();
    if (legacy !== null) {
      // Fall back to window.maidr if no attribute found.
      // TODO: Need to be removed along with `window.d.ts`,
      //  once attribute method is migrated.
      const plot = document.getElementById(legacy.id);
      if (plot) {
        initMaidrOnElement(legacy, plot);
      } else {
        console.error('Plot not found for maidr:', legacy.id);
      }
    } else {
      // Auto-detect plotly.js charts without any maidr attributes.
      // Kept in the nothing-found fallback so a chart already bound via a
      // [maidr]/[maidr-data] attribute is never auto-initialised a second time.
      autoInitPlotlyCharts();
    }
  }

  // Always watch for dynamically-added [maidr] attributes (e.g., Google
  // Charts that set [maidr] in a ready callback) and re-init on data change,
  // regardless of what was already initialised above.
  observeForMaidrAttributes();
}

/**
 * Scans the page for plotly.js charts and automatically extracts their
 * data to make them accessible — no binder or maidr-data attribute needed.
 *
 * Plotly.newPlot() adds `.js-plotly-plot` to the graph div, creates
 * `svg.main-svg`, sets `gd._fullData`/`gd._fullLayout`, and computes
 * `gd.calcdata` — all synchronously before returning its Promise.
 * By the time DOMContentLoaded fires, everything is ready.
 *
 * For dynamically-created charts (rendered after DOMContentLoaded), a
 * MutationObserver watches for new `.js-plotly-plot` elements.
 */
function autoInitPlotlyCharts(): void {
  // Plotly adds .js-plotly-plot synchronously during newPlot().
  // By DOMContentLoaded, class + SVG + data are all present.
  const plotlyDivs = document.querySelectorAll<HTMLElement>('.js-plotly-plot');

  // Initialize any charts that already exist
  for (const gd of plotlyDivs) {
    initPlotlyChart(gd);
  }

  // ALWAYS watch for dynamically-created charts (e.g. SPA, Jupyter notebooks),
  // even if some charts already exist at load time.
  observeForPlotlyDivs();
}

/**
 * Extracts data and initialises MAIDR for a fully-rendered Plotly chart.
 * Only proceeds when `svg.main-svg` exists — never replaces the graph
 * div itself, which would break Plotly's internal event pipeline.
 *
 * Which charts this looks at, and how often, is
 * {@link claimPlotlyExamination}'s to decide.
 */
function initPlotlyChart(gd: HTMLElement): void {
  if (gd.hasAttribute('data-maidr-auto'))
    return;

  // Require the SVG to exist. Replacing the graph div in the DOM would
  // break Plotly's rendering pipeline — only the SVG is safe to adopt.
  const svg = gd.querySelector<SVGSVGElement>('svg.main-svg');
  if (!svg)
    return;

  // A chart plotly is still drawing -- a map waiting for its outlines -- is
  // read once plotly has finished, so the reading has what the chart draws.
  if (deferWhilePlotlyDraws(gd, () => initPlotlyChart(gd)))
    return;

  if (!claimPlotlyExamination(gd))
    return;

  const maidrData = extractPlotlyData(gd);
  if (!maidrData)
    return;

  // `live` is what lets a later reading take the place of this one while
  // the reader is inside the chart (see `rereadPlotlyChart`).
  const reading: Maidr = { ...maidrData, live: true };
  const home = svg.parentNode;
  gd.setAttribute('data-maidr-auto', '1');
  normalizePlotlySvg(svg, reading);
  initMaidrOnElement(reading, svg);
  if (home) {
    plotlyBindings.set(gd, {
      svg,
      home,
      id: reading.id,
      read: JSON.stringify(reading),
      stopFollowing: followPlotlyRedraws(gd, () => rereadPlotlyChart(gd)),
    });
  }
}

/**
 * Whether plotly took away the layer MAIDR is mounted on and drew another, as
 * a second `Plotly.newPlot` on the same element does.
 *
 * MAIDR lifts the layer out of the page to mount on it and puts it back a
 * moment later, so a layer that is out of its place counts as taken away
 * only once MAIDR is mounted.
 */
function isPlotlyLayerReplaced(binding: PlotlyBinding): boolean {
  return liveDataManager.getData(binding.id) !== undefined && !binding.home.contains(binding.svg);
}

/**
 * Whether the drawing MAIDR is mounted on is still the chart's: the chart
 * was not taken out of the document, plotly did not clear the graph div
 * (`Plotly.purge`), and it did not draw a new layer in place of this one.
 */
function isPlotlyDrawingStanding(gd: HTMLElement, binding: PlotlyBinding): boolean {
  return gd.isConnected && gd.contains(binding.home) && !isPlotlyLayerReplaced(binding);
}

/**
 * Lets go of a plotly chart: stops listening for its redraws, takes MAIDR
 * off it, and leaves it to be bound again like a chart never seen.
 */
function releasePlotlyChart(gd: HTMLElement): void {
  const binding = plotlyBindings.get(gd);
  if (!binding)
    return;

  const replaced = isPlotlyLayerReplaced(binding);
  binding.stopFollowing();
  plotlyBindings.delete(gd);
  // Taking MAIDR off puts the layer back where MAIDR's wrapper stood. A
  // layer plotly had taken away is not the chart's any more, and would sit
  // there beside the one plotly drew in its place.
  disposeMaidrOnElement(binding.svg);
  if (replaced)
    binding.svg.remove();
  gd.removeAttribute('data-maidr-auto');
}

/**
 * Lets go of every chart whose drawing is no longer the chart's, so that
 * neither MAIDR nor its listener outlives it. A chart put back, or drawn
 * into again, is read as it then stands.
 */
function releaseRemovedPlotlyCharts(): void {
  for (const [gd, binding] of plotlyBindings) {
    if (!isPlotlyDrawingStanding(gd, binding)) {
      releasePlotlyChart(gd);
      forgetPlotlyExamination(gd);
    }
  }
}

/**
 * Reads a bound plotly chart again after plotly has drawn it again, and
 * hands MAIDR the new reading when it differs from the last.
 *
 * MAIDR read a chart once, when it bound it. After `Plotly.react`,
 * `Plotly.restyle`, `Plotly.update`, `Plotly.addTraces`,
 * `Plotly.extendTraces` or a second `Plotly.newPlot` on the same element it
 * went on announcing the values it first read: a bar redrawn at 3 was still
 * "Count is 23", a point added was never reached and one taken away still
 * was.
 *
 * The reading is swapped in place (`setData` on a `live` figure), so a reader
 * inside the chart keeps their focus, their modes and their place: the same
 * position in the same series, the last one when the series got shorter, and
 * the start of the chart when its layers are no longer the same kinds. The
 * swap says nothing by itself, and a redraw that reads the same -- a zoom, a
 * resize, a new colour -- is not handed over at all.
 */
function rereadPlotlyChart(gd: HTMLElement): void {
  const binding = plotlyBindings.get(gd);
  if (!binding)
    return;

  if (!isPlotlyDrawingStanding(gd, binding)) {
    releasePlotlyChart(gd);
    forgetPlotlyExamination(gd);
    // Bound again at once where plotly has drawn a new layer; a chart that
    // is gone has none, and is left alone.
    if (gd.isConnected)
      initPlotlyChart(gd);
    return;
  }

  // A zoom or a pan keeps the traces and points plotly computed, and so
  // everything MAIDR reads.
  if (!claimPlotlyExamination(gd))
    return;

  const maidrData = extractPlotlyData(gd);
  if (!maidrData) {
    // The chart no longer draws anything MAIDR reads. Left bound, it would
    // go on announcing what it used to draw.
    releasePlotlyChart(gd);
    return;
  }

  const reading: Maidr = { ...maidrData, live: true };
  const read = JSON.stringify(reading);
  if (read === binding.read)
    return;
  binding.read = read;

  // A chart redrawn before MAIDR finished mounting on it has no instance to
  // hand the reading to yet. Nobody is inside it, so it is mounted afresh.
  if (liveDataManager.getData(reading.id) === undefined) {
    initMaidrOnElement(reading, binding.svg);
    return;
  }
  liveDataManager.setData(reading);
}

/**
 * Watches the DOM for `.js-plotly-plot` elements that appear after
 * DOMContentLoaded (e.g. in SPAs or dynamically-loaded notebooks).
 * A chart is initialised once its `svg.main-svg` is present; Plotly's
 * inserting that SVG is itself a mutation this observer sees.
 *
 * The observer runs indefinitely to support long-lived applications
 * like Jupyter notebooks where charts may be created at any time.
 */
function observeForPlotlyDivs(): void {
  // Avoid creating duplicate observers
  if (plotlyDivObserver)
    return;

  plotlyDivObserver = new MutationObserver(() => {
    releaseRemovedPlotlyCharts();

    // A chart MAIDR bound is read again when plotly draws it again (see
    // `rereadPlotlyChart`); every other one is offered to
    // `initPlotlyChart`, which decides from the traces it holds now.
    const divs = document.querySelectorAll<HTMLElement>(
      '.js-plotly-plot:not([data-maidr-auto])',
    );
    if (divs.length === 0)
      return;

    // Process each new chart; do NOT disconnect — more charts may appear.
    // A chart whose SVG is not in yet is skipped by `initPlotlyChart` and
    // offered again when Plotly inserts it, which is itself a mutation here.
    for (const gd of divs) {
      initPlotlyChart(gd);
    }
  });

  plotlyDivObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

/**
 * Watches for elements that receive a [maidr] attribute after DOMContentLoaded.
 * This supports libraries like Google Charts that render asynchronously and
 * set the maidr attribute in a callback (e.g., the 'ready' event).
 *
 * Stores the attribute value to allow re-initialization when chart data changes.
 */
function observeForMaidrAttributes(): void {
  // Avoid creating duplicate observers
  if (maidrAttributeObserver)
    return;

  maidrAttributeObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      // Check for attribute changes on existing elements
      if (mutation.type === 'attributes' && mutation.attributeName === Constant.MAIDR) {
        const target = mutation.target as HTMLElement;
        const maidrAttr = target.getAttribute(Constant.MAIDR);

        // Only JSON-shaped values are maidr configs. Chart exports (e.g.
        // matplotlib) stamp unrelated `maidr="<uuid>"` attributes on SVG
        // groups; parsing those would just log JSON errors.
        if (!maidrAttr || !maidrAttr.startsWith('{'))
          continue;

        // Skip if attribute value hasn't changed (allows re-init on data change)
        const previousValue = target.getAttribute('data-maidr-value');
        if (previousValue === maidrAttr) {
          continue;
        }

        // Store the current value and initialize
        target.setAttribute('data-maidr-value', maidrAttr);
        parseAndInit(target, maidrAttr, 'maidr');
      }

      // Check for newly added elements with [maidr] attribute
      if (mutation.type === 'childList') {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) {
            continue;
          }

          const element = node as HTMLElement;

          // Check the element itself (JSON-shaped values only — see above)
          const maidrAttr = element.getAttribute(Constant.MAIDR);
          if (maidrAttr && maidrAttr.startsWith('{')) {
            const previousValue = element.getAttribute('data-maidr-value');
            if (previousValue !== maidrAttr) {
              element.setAttribute('data-maidr-value', maidrAttr);
              parseAndInit(element, maidrAttr, 'maidr');
            }
          }

          // Check descendants (the selector already filters to JSON-shaped values)
          const descendants = element.querySelectorAll<HTMLElement>(Constant.MAIDR_JSON_SELECTOR);
          for (const desc of descendants) {
            const descAttr = desc.getAttribute(Constant.MAIDR);
            if (descAttr) {
              const prevValue = desc.getAttribute('data-maidr-value');
              if (prevValue !== descAttr) {
                desc.setAttribute('data-maidr-value', descAttr);
                parseAndInit(desc, descAttr, 'maidr');
              }
            }
          }
        }
      }
    }
  });

  maidrAttributeObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [Constant.MAIDR],
  });
}
