import type { CompareModeInfo, RotorFilterUnit } from '@model/abstract';
import type { Context } from '@model/context';
import type { NotificationService } from './notification';
import type { TextService } from './text';
import { AbstractTrace } from '@model/abstract';
import { isGridNavigable, isPointNavigable } from '@type/navigation';
import { t } from '@util/i18n';

/**
 * What identifies a rotor mode: the six built-in modes by name, and a
 * trace's own filter units by their {@link RotorFilterUnit.key}.
 */
export type RotorModeKey
  = | 'data'
    | 'lower'
    | 'higher'
    | 'grid'
    | 'point'
    | 'intersection'
    | `filter:${string}`;

/**
 * A mode the rotor can cycle to.
 *
 * `key` is the mode's identity and is what every dispatch compares on;
 * `label` is only what gets announced. Keeping them apart means two modes
 * whose names happen to render alike in some language stay two modes, and
 * a keystroke never has to render a name to find out where it is.
 */
export interface RotorMode {
  key: RotorModeKey;
  label: string;
}

/** What a filter unit's key is prefixed with to become a rotor mode key. */
const FILTER_PREFIX = 'filter:';

/**
 * Manages rotor-based navigation for the active trace via alt+shift+up and alt+shift+down
 *
 * Purpose:
 * - Provide modal navigation over a trace by rotating through available modes.
 *
 * Available modes vary by trace type:
 * - Traces with a compare search: DATA_MODE → LOWER_VALUE_MODE → HIGHER_VALUE_MODE
 * - Scatter traces (with grid): ROW_COL_MODE → GRID_MODE, starting in GRID_MODE
 * - Scatter traces (no grid): ROW_COL_MODE only
 *
 * Mode descriptions:
 * - DATA_MODE / ROW_COL_MODE: Default data browsing. The display name is trace-specific.
 * - LOWER_VALUE_MODE: Navigate to data points with lower values (where the trace can compare).
 * - HIGHER_VALUE_MODE: Navigate to data points with higher values (where the trace can compare).
 * - GRID_MODE: Navigate by grid cells in scatter plots (scatter with grid config only).
 *
 * Responsibilities:
 * - Track the current rotor mode and expose helpers to cycle forward/backward across modes.
 * - Coordinate scope focus: entering a compare mode (LOWER/HIGHER) may switch focus to
 *   the rotor scope; returning to data mode restores focus to the trace scope.
 * - Delegate directional movement to the active {@link AbstractTrace} implementation using
 *   rotor-aware APIs, with a fallback to compare-based traversal when rotor methods are
 *   unavailable.
 *
 * Dependencies:
 * - Context: Provides the active trace and current scope.
 * - TextService: Reserved for user-facing feedback/messages and parity with other services.
 *
 * Notes:
 * - UI-agnostic: this service contains no rendering logic and does not depend on the UI.
 * - Returns user-facing messages from movement methods when a move is not possible; callers
 *   may surface these through the ViewModel/UI.
 */
export class RotorNavigationService {
  private readonly context: Context;
  private readonly text: TextService;
  private readonly notification: NotificationService;
  /** The mode the reader turned to, or null for the one the trace starts in. */
  private rotorIndex: number | null;

  /**
   * Creates a new RotorNavigationService instance.
   * @param context - The context providing access to the active trace
   * @param text - Provides terse/verbose/off mode for message formatting
   * @param notification - Used to push rotor boundary messages (intersection
   *   and compare mode) through the text announcement region. The
   *   announcement re-mounts on every dispatch (keyed by a revision counter),
   *   which is what causes screen readers to re-announce on repeat key
   *   presses. Without this, identical messages dispatched only to the rotor
   *   area do not re-announce.
   */
  public constructor(context: Context, text: TextService, notification: NotificationService) {
    this.context = context;
    this.rotorIndex = null;
    this.text = text;
    this.notification = notification;
  }

  /**
   * Advances to the next rotor navigation mode.
   * @returns The name of the new rotor mode, or grid info if entering grid mode
   */
  public moveToNextRotorUnit(): string {
    const modes = this.getAvailableModes();
    this.rotorIndex = (this.indexIn(modes) + 1) % modes.length;

    this.setMode();
    this.rememberStart();
    return this.formatModeDisplay();
  }

  /**
   * Moves to the previous rotor navigation mode.
   * @returns The name of the new rotor mode, or grid info if entering grid mode
   */
  public moveToPrevRotorUnit(): string {
    const modes = this.getAvailableModes();
    this.rotorIndex = (this.indexIn(modes) - 1 + modes.length) % modes.length;

    this.setMode();
    this.rememberStart();
    return this.formatModeDisplay();
  }

  /**
   * Turns the rotor to grid navigation, for a reader who asked for a grid from
   * another mode.
   * @returns The mode's announcement, or null when the rotor was already there
   *   or the layer has no grid
   */
  public enterGridMode(): string | null {
    const index = this.getAvailableModes().findIndex(mode => mode.key === 'grid');
    if (index === -1 || this.getModeKey() === 'grid') {
      return null;
    }
    this.rotorIndex = index;
    this.setMode();
    this.rememberStart();
    return this.formatModeDisplay();
  }

  /**
   * Keeps the reader's choice between the grid and rows and columns for the
   * other scatter layers. The modes past them are for the layer they are on.
   */
  private rememberStart(): void {
    const { active } = this.context;
    const key = this.getModeKey();
    if (isGridNavigable(active) && active.startsInGrid() && (key === 'grid' || key === 'data')) {
      this.context.setStartsInGrid(key === 'grid');
    }
  }

  /**
   * Where the rotor stands among the modes on offer.
   * @param modes - The active trace's modes
   * @returns The index of the mode the reader turned to, clamped in case the
   *   list changed since, or of the one the trace started in
   */
  private indexIn(modes: readonly RotorMode[]): number {
    return this.rotorIndex === null
      ? Math.max(0, this.context.gridCell === null ? 0 : modes.findIndex(mode => mode.key === 'grid'))
      : this.rotorIndex % modes.length;
  }

  /**
   * Formats the mode display string.
   * For grid mode, returns "GRID NAVIGATION: 5 by 4 GRID".
   * For other modes, returns the mode name.
   */
  private formatModeDisplay(): string {
    const mode = this.activeMode();
    if (mode.key === 'grid') {
      const activeTrace = this.context.active;
      if (isGridNavigable(activeTrace)) {
        const dims = activeTrace.getGridDimensions();
        if (dims) {
          return t('rotor.gridModeDimensions', { rows: dims.rows, cols: dims.cols });
        }
      }
    }
    return mode.label;
  }

  /**
   * The names of the modes the rotor cycles through for the active trace, in
   * cycle order, with the index of the current one. Feeds the visual rotor
   * dial; the announcement of a mode change does not depend on it.
   * @returns The mode names and the current mode's index among them
   */
  public getModeLabels(): { labels: string[]; index: number } {
    const modes = this.getAvailableModes();
    return {
      labels: modes.map(mode => mode.label),
      index: this.indexIn(modes),
    };
  }

  /**
   * Gets the current rotor mode index.
   * @returns The current rotor index
   */
  public getCurrentUnit(): number {
    return this.indexIn(this.getAvailableModes());
  }

  /**
   * Moves to the next data point in the specified direction based on current compare mode.
   * @param direction - The direction to move ('left' or 'right')
   * @returns Error message if move failed, null otherwise
   */
  public callMoveToNextCompareMethod(direction: 'left' | 'right'): string | null {
    const activeTrace = this.context.active;

    const compareType = this.getCompareType();
    if (compareType !== 'lower' && compareType !== 'higher') {
      console.error(`Unexpected compare type: ${compareType}`);
      return null;
    }
    // The trace's search guards its own indices and reports its own boundary
    // tone; a press it cannot move on is announced here, so it is never
    // silent.
    if (activeTrace instanceof AbstractTrace) {
      const moved = activeTrace.moveToNextCompareValue(direction, compareType);
      if (!moved) {
        const msg = this.getMessage(this.getCompareNoun(compareType), direction);
        console.warn(msg);
        return this.announceRotorMessage(msg);
      }
    } else {
      console.error('The active trace does not support \'callMoveToNextCompareMethod\'.');
    }
    return null;
  }

  /**
   * Moves up to a data point with lower/higher value based on rotor mode,
   * or moves up one grid cell in grid mode.
   * @returns Error message if move failed, null otherwise
   */
  public moveUp(): string | null {
    // Resolve the current rotor mode once. activeMode() walks the capability
    // list via getAvailableModes(), so caching it here avoids doing that
    // twice per keystroke when dispatching to GRID_MODE / INTERSECTION_MODE.
    const mode = this.activeMode();
    if (mode.key === 'grid') {
      return this.moveGrid('up');
    }
    if (mode.key === 'point') {
      return this.movePoint('up');
    }
    if (mode.key === 'intersection') {
      // The model is intentionally NOT moved here — vertical navigation is
      // unavailable in intersection mode. We still must push the message
      // through notification.notify so the text announcement re-mounts and
      // screen readers re-announce on repeat key presses; returning the
      // message only to the rotor area would announce once and stay silent
      // for subsequent identical hits.
      return this.announceRotorMessage(this.getIntersectionVerticalUnavailableMessage());
    }

    const filterUnit = this.getActiveFilterUnit(mode);
    if (filterUnit) {
      return this.moveFilter(filterUnit, 'up');
    }

    const activeTrace = this.context.active;
    try {
      if (activeTrace instanceof AbstractTrace) {
        const moved = activeTrace.moveUpRotor(this.getCompareType());
        if (!moved) {
          const msg = this.getMessage(this.getCompareNoun(this.getCompareType()), 'above');
          console.warn(msg);
          return this.announceRotorMessage(msg);
        }
      }
    } catch {
      // default behavior is to mirror move right
      return this.moveRight();
    }
    return null;
  }

  /**
   * Moves down to a data point with lower/higher value based on rotor mode,
   * or moves down one grid cell in grid mode.
   * @returns Error message if move failed, null otherwise
   */
  public moveDown(): string | null {
    const mode = this.activeMode();
    if (mode.key === 'grid') {
      return this.moveGrid('down');
    }
    if (mode.key === 'point') {
      return this.movePoint('down');
    }
    if (mode.key === 'intersection') {
      // See moveUp() — model not moved; route through notification so the
      // announcement re-mounts and the SR re-announces on repeat presses.
      return this.announceRotorMessage(this.getIntersectionVerticalUnavailableMessage());
    }

    const filterUnit = this.getActiveFilterUnit(mode);
    if (filterUnit) {
      return this.moveFilter(filterUnit, 'down');
    }

    const activeTrace = this.context.active;
    try {
      if (activeTrace instanceof AbstractTrace) {
        const moved = activeTrace.moveDownRotor(this.getCompareType());
        if (!moved) {
          const msg = this.getMessage(this.getCompareNoun(this.getCompareType()), 'below');
          console.warn(msg);
          return this.announceRotorMessage(msg);
        }
      }
    } catch {
      // default behavior is to mirror move left
      return this.moveLeft();
    }
    return null;
  }

  /**
   * Moves left to a data point with lower/higher value based on rotor mode,
   * or moves left one grid cell in grid mode.
   * @returns Error message if move failed, null otherwise
   */
  public moveLeft(): string | null {
    const mode = this.activeMode();
    if (mode.key === 'grid') {
      return this.moveGrid('left');
    }
    if (mode.key === 'point') {
      return this.movePoint('left');
    }
    if (mode.key === 'intersection') {
      return this.moveIntersection('left');
    }

    const filterUnit = this.getActiveFilterUnit(mode);
    if (filterUnit) {
      return this.moveFilter(filterUnit, 'left');
    }

    const activeTrace = this.context.active;
    try {
      if (activeTrace instanceof AbstractTrace) {
        const moved = activeTrace.moveLeftRotor(this.getCompareType());
        if (!moved) {
          const msg = this.getMessage(this.getCompareNoun(this.getCompareType()), 'left');
          console.warn(msg);
          return this.announceRotorMessage(msg);
        }
      }
    } catch {
      // default behavior is to mirror move left
      return this.callMoveToNextCompareMethod('left');
    }
    return null;
  }

  /**
   * Moves right to a data point with lower/higher value based on rotor mode,
   * or moves right one grid cell in grid mode.
   * @returns Error message if move failed, null otherwise
   */
  public moveRight(): string | null {
    const mode = this.activeMode();
    if (mode.key === 'grid') {
      return this.moveGrid('right');
    }
    if (mode.key === 'point') {
      return this.movePoint('right');
    }
    if (mode.key === 'intersection') {
      return this.moveIntersection('right');
    }

    const filterUnit = this.getActiveFilterUnit(mode);
    if (filterUnit) {
      return this.moveFilter(filterUnit, 'right');
    }

    const activeTrace = this.context.active;
    try {
      if (activeTrace instanceof AbstractTrace) {
        const moved = activeTrace.moveRightRotor(this.getCompareType());
        if (!moved) {
          const msg = this.getMessage(this.getCompareNoun(this.getCompareType()), 'right');
          console.warn(msg);
          return this.announceRotorMessage(msg);
        }
      }
    } catch {
      // default behavior is to mirror move right
      return this.callMoveToNextCompareMethod('right');
    }
    return null;
  }

  /**
   * Sets the rotor mode based on the current index and updates context state.
   */
  public setMode(): void {
    const mode = this.activeMode();
    this.notifyFilterUnit(mode);
    if (mode.key === 'data') {
      this.context.setRotorEnabled(false);
      this.notifyGridMode(false);
      this.notifyPointMode(false);
      this.notifyIntersectionMode(false);
      return;
    }
    this.context.setRotorEnabled(true);
    // Clear every mode before enabling the new one, so the trace is never in
    // two at once. Nothing observes the gap today — none of the three setters
    // notifies, and these calls run synchronously — so this guards an
    // invariant rather than fixing a live bug. It is worth the three lines
    // because the invariant is not obvious: the trace's state getters resolve
    // the modes in a fixed order, so a trace left in both intersection and
    // point mode would read the point cursor through the intersection branch,
    // and the day any setter starts notifying, enabling first would surface
    // exactly that.
    this.notifyGridMode(false);
    this.notifyPointMode(false);
    this.notifyIntersectionMode(false);
    this.notifyGridMode(mode.key === 'grid');
    this.notifyPointMode(mode.key === 'point');
    this.notifyIntersectionMode(mode.key === 'intersection');
  }

  /**
   * Gets the current rotor mode name.
   *
   * The rotor mode is rotorIndex here but a boolean on the trace, so the two
   * must be resynced whenever the active trace changes underneath it. The
   * paths that swap traces — PageUp/PageDown between layers, and a live data
   * update rebuilding the figure — call {@link resetToDataMode} first, which
   * clears the outgoing trace's flags while it is still active and lands the
   * new one in data mode. Without that, a capability-gated mode would keep
   * routing arrow keys to a trace that never entered it: dead keys, or a
   * mode announced that the trace is not actually in.
   * @returns The display name of the current rotor mode
   */
  public getMode(): string {
    return this.activeMode().label;
  }

  /**
   * Gets the current rotor mode's key: a fixed identifier, unlike the name
   * {@link getMode} returns, which is translated and may name the trace.
   * @returns The key of the current rotor mode
   */
  public getModeKey(): RotorModeKey {
    return this.activeMode().key;
  }

  /**
   * The mode the rotor index points at, with its key.
   * @returns The current rotor mode
   */
  private activeMode(): RotorMode {
    const modes = this.getAvailableModes();
    return modes[this.indexIn(modes)];
  }

  /**
   * Gets the compare-mode labels and message nouns for the active trace.
   * Traces can rename the two compare units (e.g., the candlestick delta
   * layer exposes them as "above line" / "below line"); everything else
   * falls back to the classic lower/higher value modes.
   */
  private getCompareInfo(): CompareModeInfo {
    const activeTrace = this.context.active;
    if (activeTrace instanceof AbstractTrace) {
      return activeTrace.compareModeInfo();
    }
    return {
      lower: { label: t('rotor.lowerValueMode'), noun: t('rotor.lowerValueNoun') },
      higher: { label: t('rotor.higherValueMode'), noun: t('rotor.higherValueNoun') },
    };
  }

  /**
   * Gets the comparison type for the current rotor mode.
   * @returns 'lower' or 'higher' based on the current mode
   */
  public getCompareType(): 'lower' | 'higher' {
    return this.activeMode().key === 'higher' ? 'higher' : 'lower';
  }

  /**
   * Gets the noun used in boundary messages for a compare type, honoring
   * trace-specific renames (e.g., "point above the line").
   * @param type - The compare type to describe
   * @returns The noun for "No {noun} found ..." messages
   */
  private getCompareNoun(type: 'lower' | 'higher'): string {
    return this.getCompareInfo()[type].noun;
  }

  public getMessage(noun: string, direction: string): string {
    const isVertical = direction === 'above' || direction === 'below';
    const params = { noun, direction: this.getDirectionWord(direction) };
    return this.buildMessage(
      t(isVertical ? 'rotor.noneFoundVerticalTerse' : 'rotor.noneFoundHorizontalTerse', params),
      t(isVertical ? 'rotor.noneFoundVerticalVerbose' : 'rotor.noneFoundHorizontalVerbose', params),
    );
  }

  /**
   * Names a direction in the reader's language. The directions themselves stay
   * the internal English words — they select the message and, for the compare
   * traces, the movement — so only the spoken form is translated here.
   * @param direction - The internal direction name
   * @returns The word to speak for it
   */
  private getDirectionWord(direction: string): string {
    switch (direction) {
      case 'above':
        return t('rotor.directionAbove');
      case 'below':
        return t('rotor.directionBelow');
      case 'left':
        return t('rotor.directionLeft');
      case 'right':
        return t('rotor.directionRight');
      default:
        return direction;
    }
  }

  /**
   * Builds the list of available rotor modes based on active trace capabilities.
   * Modes are appended in a fixed order so that cycling with Alt+Shift+Up/Down
   * is predictable; future modes should be inserted with that ordering in mind.
   *
   * Order (when all capabilities are supported):
   *   1. Data mode (DATA_MODE or ROW_COL_MODE — the trace's data mode name)
   *   2. LOWER_VALUE_MODE   (if supportsCompareMode)
   *   3. HIGHER_VALUE_MODE  (if supportsCompareMode)
   *   4. GRID_MODE          (if grid-navigable and supportsGridMode)
   *   5. POINT_MODE         (if supportsPointMode — e.g. scatter points)
   *   6. INTERSECTION_MODE  (if supportsIntersectionMode — e.g. multiline lines)
   *   7. Filter units       (getRotorFilterUnits — e.g. candlestick trend filters)
   */
  private getAvailableModes(): RotorMode[] {
    const activeTrace = this.context.active;
    const modes: RotorMode[] = [];

    if (activeTrace instanceof AbstractTrace) {
      modes.push({ key: 'data', label: activeTrace.dataModeName() });

      if (activeTrace.supportsCompareMode()) {
        const compareInfo = activeTrace.compareModeInfo();
        modes.push({ key: 'lower', label: compareInfo.lower.label });
        modes.push({ key: 'higher', label: compareInfo.higher.label });
      }

      if (isGridNavigable(activeTrace) && activeTrace.supportsGridMode()) {
        modes.push({ key: 'grid', label: t('rotor.gridMode') });
      }

      if (activeTrace.supportsPointMode()) {
        modes.push({ key: 'point', label: t('rotor.pointMode') });
      }

      if (activeTrace.supportsIntersectionMode()) {
        modes.push({ key: 'intersection', label: t('rotor.intersectionMode') });
      }

      for (const unit of activeTrace.getRotorFilterUnits()) {
        modes.push({ key: `${FILTER_PREFIX}${unit.key}`, label: unit.label });
      }
    } else {
      modes.push({ key: 'data', label: t('rotor.dataMode') });
    }

    return modes;
  }

  /**
   * Resolves the trace's rotor filter unit behind a mode, or null when the
   * mode is a built-in (data/compare/grid/point/intersection) one. Units are
   * matched on the key the trace gave them, read back out of the mode's key,
   * so a stale index from a previous trace cannot resolve to the wrong unit.
   * @param mode - The current rotor mode
   * @returns The active filter unit, or null
   */
  private getActiveFilterUnit(mode: RotorMode): RotorFilterUnit | null {
    const activeTrace = this.context.active;
    if (!(activeTrace instanceof AbstractTrace) || !mode.key.startsWith(FILTER_PREFIX)) {
      return null;
    }
    const key = mode.key.slice(FILTER_PREFIX.length);
    return activeTrace.getRotorFilterUnits().find(unit => unit.key === key) ?? null;
  }

  /**
   * Delegates movement within a rotor filter unit to the active trace and maps
   * a failed move to a user-facing boundary message.
   *
   * Return convention matches the sibling move methods: null on success
   * (nothing to announce), a message string when bounded/unavailable.
   *
   * Most filter units navigate along one axis only (e.g. candles left/right),
   * so up/down are announced as unavailable-in-this-mode — phrasing distinct
   * from a real positional boundary, mirroring intersection mode — without
   * touching the model. A unit that declares `vertical` answers them too, and
   * brings its own words for having nowhere further to go.
   *
   * All messages route through notification.notify so the text announcement
   * re-mounts (it is keyed by a revision counter) and screen readers
   * re-announce on every repeat key press — trend filters bound frequently
   * (e.g. few bullish candles), so silent repeats would strand a
   * screen-reader user at a boundary with no feedback.
   * @param unit - The active filter unit
   * @param direction - The direction to move
   * @returns Boundary/unavailable message on failure, null on success
   */
  private moveFilter(
    unit: RotorFilterUnit,
    direction: 'up' | 'down' | 'left' | 'right',
  ): string | null {
    const vertical = direction === 'up' || direction === 'down';
    if (vertical && unit.vertical === undefined) {
      return this.announceRotorMessage(this.getFilterVerticalUnavailableMessage(unit));
    }

    const activeTrace = this.context.active;
    if (!(activeTrace instanceof AbstractTrace)) {
      return this.announceRotorMessage(this.getMessage(unit.noun, direction));
    }
    const moved = activeTrace.moveToRotorFilter(unit.key, direction);
    if (!moved && vertical && unit.vertical !== undefined) {
      const message = unit.vertical[direction];
      return this.announceRotorMessage(this.buildMessage(message, message));
    }
    if (!moved) {
      return this.announceRotorMessage(this.getMessage(unit.noun, direction));
    }
    return null;
  }

  /**
   * User-facing message when Up/Down is pressed inside a filter unit that
   * walks one axis. Trend filtering is horizontal-only, so vertical directions
   * are announced as unavailable rather than reusing the generic boundary
   * message (which would read as "No bullish point found above ..." and imply
   * a real vertical bound exists). Mirrors {@link getIntersectionVerticalUnavailableMessage}.
   * @param unit - The active filter unit, used to name the mode
   * @returns The terse/verbose/off message
   */
  private getFilterVerticalUnavailableMessage(unit: RotorFilterUnit): string {
    return this.buildMessage(
      t('rotor.filterVerticalUnavailableTerse', { noun: unit.noun }),
      t('rotor.filterVerticalUnavailableVerbose', { noun: unit.noun }),
    );
  }

  /**
   * Resets the rotor to the default data mode. Called when the navigation
   * target changes wholesale (e.g., the candlestick delta layer activates or
   * deactivates) so a compare mode from the previous trace cannot silently
   * map onto a different unit of the new one.
   */
  public resetToDataMode(): void {
    this.rotorIndex = 0;
    this.setMode();
    this.rotorIndex = null;
  }

  /**
   * Resets the rotor for a move to another layer or panel, leaving the active
   * trace in the mode readers start it in: the grid for a scatter plot, unless
   * they chose rows and columns, and data mode otherwise. A reader already in
   * the grid is left in their cell, so the move carries their place.
   *
   * Call it while the trace being left is still active.
   */
  public resetToStartingMode(): void {
    if (this.getModeKey() === 'grid') {
      this.rotorIndex = null;
      this.context.setRotorEnabled(false);
      return;
    }
    this.resetToDataMode();
    this.context.startInGrid();
  }

  /**
   * Handles intersection navigation in the specified direction.
   * Delegates to the active trace's intersection movement methods and surfaces
   * a user-facing bound message through the rotor area when no further point
   * intersection exists in that direction.
   *
   * The {@link supportsIntersectionMode} contract guarantees that the active
   * plot is an {@link AbstractTrace} whenever this method is reached, and the
   * base-class navigation methods are safe no-ops for any trace that does not
   * override them, so no explicit try/catch is required.
   *
   * Return convention matches sibling methods (moveUp/moveDown/moveLeft/
   * moveRight / moveGrid): `null` signals a successful move (nothing to
   * announce in the rotor area); a non-null string is the user-facing
   * message for a failed / bounded / unavailable attempt.
   * @returns Error message if at bounds or unavailable, null on success
   */
  private moveIntersection(direction: 'left' | 'right'): string | null {
    const activeTrace = this.context.active;
    if (!(activeTrace instanceof AbstractTrace)) {
      // Defensive: INTERSECTION_MODE is only added to getAvailableModes() for
      // AbstractTrace subclasses that opt in via supportsIntersectionMode(),
      // so reaching this branch means the active plot changed between the
      // mode list build and the key press. Return an unavailable message
      // (not null — null means "move succeeded" to callers) so the user is
      // told their key press had no effect.
      return this.announceRotorMessage(this.buildMessage(
        t('rotor.intersectionUnavailableTerse'),
        t('rotor.intersectionUnavailableVerbose'),
      ));
    }
    const moved = direction === 'right'
      ? activeTrace.moveToNextIntersection()
      : activeTrace.moveToPrevIntersection();
    if (moved) {
      return null;
    }
    return this.announceRotorMessage(this.getIntersectionBoundMessage(direction));
  }

  /**
   * Push a rotor-area message through the notification service so the text
   * announcement re-mounts (it is keyed by a revision counter), forcing
   * screen readers to re-announce on every keystroke. Without this, repeated
   * identical messages dispatched only to the rotor area announce once and
   * then stay silent. Used by the intersection, compare-mode, and filter-unit
   * boundary paths. Returns the message unchanged so callers can chain. Empty
   * strings (text-off mode) are passed through; NotificationService already
   * no-ops on empty input.
   * @param message The text to announce; returned unchanged.
   */
  private announceRotorMessage(message: string): string {
    this.notification.notify(message);
    return message;
  }

  /**
   * Picks the terse or verbose string based on the current text mode, or an
   * empty string when text mode is off. Shared by mode-specific message
   * helpers to avoid duplicating the off/terse/verbose branching.
   */
  private buildMessage(terse: string, verbose: string): string {
    if (this.text.isOff()) {
      return '';
    }
    return this.text.isTerse() ? terse : verbose;
  }

  /**
   * User-facing message when Left/Right hits a boundary in intersection mode.
   * Uses the word "intersection" rather than the generic getMessage() output
   * which reads as "intersection value" — awkward since an intersection is a
   * coordinate, not a value.
   */
  private getIntersectionBoundMessage(direction: 'left' | 'right'): string {
    const params = { direction: this.getDirectionWord(direction) };
    return this.buildMessage(
      t('rotor.noIntersectionTerse', params),
      t('rotor.noIntersectionVerbose', params),
    );
  }

  /**
   * User-facing message when Up/Down is pressed in intersection mode.
   * Intersection navigation is horizontal-only, so vertical directions are
   * explicitly announced as unavailable rather than reusing the directional
   * bound message (which would imply a vertical bound exists).
   */
  private getIntersectionVerticalUnavailableMessage(): string {
    return this.buildMessage(
      t('rotor.intersectionVerticalUnavailableTerse'),
      t('rotor.intersectionVerticalUnavailableVerbose'),
    );
  }

  /**
   * Notifies the active trace to enter or exit grid mode.
   */
  private notifyGridMode(enabled: boolean): void {
    const activeTrace = this.context.active;
    if (isGridNavigable(activeTrace)) {
      activeTrace.setGridMode(enabled);
    }
  }

  /**
   * Tells the active trace which of its own filter units the rotor is on, or
   * that it is on none. Control with an arrow goes to the trace, not through
   * the rotor, so a unit that changes what Left and Right walk -- a tree's
   * Level -- is how the trace knows where that jump should end.
   */
  private notifyFilterUnit(mode: RotorMode): void {
    const activeTrace = this.context.active;
    if (activeTrace instanceof AbstractTrace) {
      activeTrace.setRotorFilterUnit(this.getActiveFilterUnit(mode)?.key ?? null);
    }
  }

  /**
   * Notifies the active trace to enter or exit point-by-point navigation mode.
   * No-op for traces that don't implement {@link PointNavigable}.
   */
  private notifyPointMode(enabled: boolean): void {
    const activeTrace = this.context.active;
    if (isPointNavigable(activeTrace)) {
      activeTrace.setPointMode(enabled);
    }
  }

  /**
   * Notifies the active trace that it has entered or left INTERSECTION_MODE.
   *
   * `context.active` is a {@link Plot}, which may be the figure or a subplot
   * rather than a trace, so the narrowing is load-bearing rather than
   * defensive. Every *trace* is safe to call: {@link AbstractTrace} defaults
   * it to a no-op, and only traces whose state output differs in intersection
   * mode — scatter, which otherwise plays the whole column as a chord —
   * override it to flip an internal flag. Line-style traces need not know.
   */
  private notifyIntersectionMode(enabled: boolean): void {
    const activeTrace = this.context.active;
    if (activeTrace instanceof AbstractTrace) {
      activeTrace.setIntersectionMode(enabled);
    }
  }

  /**
   * Handles point-by-point navigation in the specified direction.
   * Boundaries are signalled by the trace via notifyOutOfBounds (which feeds
   * the audio/text bounds chime), so we return null on both success and
   * boundary cases — matching the moveGrid contract.
   * @returns Error message if point mode is unavailable, null otherwise
   */
  private movePoint(direction: 'up' | 'down' | 'left' | 'right'): string | null {
    const activeTrace = this.context.active;
    if (!isPointNavigable(activeTrace)) {
      return this.announceRotorMessage(this.getMessage(t('rotor.pointNoun'), direction));
    }

    switch (direction) {
      case 'up':
        activeTrace.movePointUp();
        break;
      case 'down':
        activeTrace.movePointDown();
        break;
      case 'left':
        activeTrace.movePointLeft();
        break;
      case 'right':
        activeTrace.movePointRight();
        break;
    }

    return null;
  }

  /**
   * Handles grid navigation in the specified direction.
   * @returns Error message if grid not supported, null otherwise (boundary handled by notifyOutOfBounds)
   */
  private moveGrid(direction: 'up' | 'down' | 'left' | 'right'): string | null {
    const activeTrace = this.context.active;
    if (!isGridNavigable(activeTrace) || !activeTrace.supportsGridMode()) {
      // Route through announceRotorMessage so this boundary re-announces on
      // repeat presses like every other rotor boundary path. Defensive only:
      // GRID_MODE is offered by getAvailableModes() only when supportsGridMode()
      // is true, so this branch is not reachable through the normal getMode()
      // dispatch — hence there is no black-box test for it.
      return this.announceRotorMessage(this.getMessage(t('rotor.gridValueNoun'), direction));
    }

    // Grid move methods call notifyOutOfBounds() on boundary, which handles audio/text
    switch (direction) {
      case 'up':
        activeTrace.moveGridUp();
        break;
      case 'down':
        activeTrace.moveGridDown();
        break;
      case 'left':
        activeTrace.moveGridLeft();
        break;
      case 'right':
        activeTrace.moveGridRight();
        break;
    }

    return null;
  }
}
