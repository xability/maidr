# React Integration

> **Note:** The `maidr/react` export is available starting from version **3.51.0**. Make sure you install the latest version.

MAIDR provides a first-class React component for adding accessible, non-visual access to statistical visualizations in your React applications.

## Installation

```bash
npm install maidr@latest
```

MAIDR requires React 18 or 19 as a peer dependency:

```bash
npm install react react-dom
```

## Quick Start

Import the `Maidr` component from `maidr/react` and wrap your chart SVG with it:

```tsx
import { Maidr } from 'maidr/react';
import type { MaidrData } from 'maidr/react';

const chartData: MaidrData = {
  id: 'my-bar-chart',
  title: 'Sales by Quarter',
  subplots: [[{
    layers: [{
      id: '0',
      type: 'bar',
      axes: { x: { label: 'Quarter' }, y: { label: 'Revenue' } },
      data: [
        { x: 'Q1', y: 120 },
        { x: 'Q2', y: 200 },
        { x: 'Q3', y: 150 },
        { x: 'Q4', y: 280 },
      ],
    }],
  }]],
};

function App() {
  return (
    <Maidr data={chartData}>
      <svg viewBox="0 0 400 300">
        {/* Your chart SVG content */}
      </svg>
    </Maidr>
  );
}
```

When a user focuses on the chart (by clicking or tabbing), MAIDR activates and provides:

- **Audio sonification** - Tones that represent data values
- **Text descriptions** - Spoken descriptions of the current data point via screen readers
- **Braille output** - Refreshable braille display support
- **Keyboard navigation** - Arrow keys to move between data points
- **AI-powered descriptions** - Natural language summaries of the visualization

## Props Reference

### `<Maidr>`

| Prop | Type | Required | Description |
|------|------|----------|-------------|
| `data` | `MaidrData` | Yes | The MAIDR JSON configuration describing the plot data and structure. |
| `children` | `ReactNode` | Yes | The SVG or plot element(s) to make accessible. Rendered inside the figure. |

## TypeScript Types

All types are exported from `maidr/react`:

```tsx
import {
  Maidr,            // The React component
  type MaidrProps,  // Props for the Maidr component
  type MaidrData,   // Root data structure (id, title, subplots)
  type MaidrLayer,  // Layer/trace definition (type, data, axes)
  type MaidrSubplot, // Subplot containing layers
  TraceType,        // Enum of supported plot types
  Orientation,      // Enum for bar/box orientation
} from 'maidr/react';
```

### `MaidrData`

The root data structure passed to the `data` prop.

```typescript
interface MaidrData {
  id: string;              // Unique identifier (used for DOM IDs)
  title?: string;          // Chart title
  subtitle?: string;       // Chart subtitle
  caption?: string;        // Chart caption
  subplots: MaidrSubplot[][]; // 2D grid of subplots
}
```

### `MaidrSubplot`

A subplot contains one or more layers (traces) that share the same coordinate space.

```typescript
interface MaidrSubplot {
  legend?: string[];       // Legend labels
  selector?: string;       // CSS selector for the subplot element
  layers: MaidrLayer[];    // Array of trace layers
}
```

### `MaidrLayer`

A single trace/layer within a subplot. The `data` field shape varies by `type`.

```typescript
interface MaidrLayer {
  id: string;              // Unique layer identifier
  type: TraceType;         // Plot type (see TraceType enum)
  title?: string;          // Layer title
  name?: string;           // What this layer is, e.g. 'Male' — announced on a
                           // layer switch in place of the trace type, so two
                           // layers of one kind can be told apart
  selectors?: string | string[]; // CSS selectors for SVG highlight elements
  orientation?: Orientation;     // 'vert' or 'horz' (for bar/box plots)
  axes?: {
    x?: AxisConfig;        // X-axis configuration
    y?: AxisConfig;        // Y-axis configuration
    z?: AxisConfig;        // Z / fill / level axis configuration (heatmap, grouped)
  };
  // Where AxisConfig is:
  //   interface AxisConfig {
  //     label?: string;      // Axis label (defaults to 'X' / 'Y' / 'Level')
  //     min?: number;        // Minimum value
  //     max?: number;        // Maximum value
  //     tickStep?: number;   // Tick spacing
  //     scale?: 'linear' | 'log'; // Of a scatter plot's axis
  //     format?: AxisFormat; // Per-axis value formatting
  //   }
  data: BarPoint[] | BoxPoint[] | LinePoint[][] | ScatterPoint[] | ...;
}
```

### `TraceType` Enum

```typescript
enum TraceType {
  BAR = 'bar',
  BOX = 'box',
  CANDLESTICK = 'candlestick',
  DODGED = 'dodged_bar',
  HEATMAP = 'heat',
  HISTOGRAM = 'hist',
  LINE = 'line',
  NORMALIZED = 'stacked_normalized_bar',
  SCATTER = 'point',
  SMOOTH = 'smooth',
  STACKED = 'stacked_bar',
  STEP = 'step',
}
```

### `Orientation` Enum

```typescript
enum Orientation {
  VERTICAL = 'vert',
  HORIZONTAL = 'horz',
}
```

## Data Examples by Plot Type

### Bar Chart

```typescript
const data: MaidrData = {
  id: 'tips-bar',
  title: 'Number of Tips by Day',
  subplots: [[{
    layers: [{
      id: '0',
      type: 'bar',
      selectors: 'rect.bar',  // CSS selector for SVG bar elements
      axes: { x: { label: 'Day' }, y: { label: 'Count' } },
      data: [
        { x: 'Mon', y: 20 },
        { x: 'Tue', y: 35 },
        { x: 'Wed', y: 28 },
      ],
    }],
  }]],
};
```

### Line Chart

Line chart data is a 2D array — each inner array is one line series:

Each point also takes an optional `label`, for a line whose y axis is a
category rather than a magnitude — a sleep stage, a Likert response, a severity
grade. `y` stays numeric because it drives sonification, braille and the
min/max range, and `label` names the level that number encodes; it is announced
in place of the number, so the chart reads "Sleep stage is REM" rather than
"Sleep stage is 4". Omit it for the continuous y most line charts have.

```typescript
const data: MaidrData = {
  id: 'temperature-line',
  title: 'Monthly Temperature',
  subplots: [[{
    layers: [{
      id: '0',
      type: 'line',
      axes: { x: { label: 'Month' }, y: { label: 'Temperature (F)' } },
      data: [[
        { x: 1, y: 32, fill: '2023' },
        { x: 2, y: 35, fill: '2023' },
        { x: 3, y: 45, fill: '2023' },
      ]],
    }],
  }]],
};
```

### Step Chart

A step chart holds its value across an interval and then jumps, so it is the
right type for piecewise-constant data — a hypnogram's sleep stages, a status
timeline, a rate that changes on fixed dates. Data is nested like a line chart,
one inner array per series.

`label` is the same per-point ordinal name described under Line Chart above,
and is read identically here; a hypnogram is its canonical case, which is why
every point in the example carries one.

`stepDirection` is a layer property, not a per-point one: `'hv'` holds until the
next x value then jumps (matplotlib `steps-post`, ggplot2's default), `'vh'`
jumps at the current x value then holds (`steps-pre`), and `'mid'` jumps midway
between the two x values (`steps-mid`). Omit it when your chart library does not
report one — MAIDR then describes the chart without naming a direction:

```typescript
const data: MaidrData = {
  id: 'hypnogram',
  title: 'Sleep Stage Through One Night',
  subplots: [[{
    layers: [{
      id: '0',
      type: 'step',
      stepDirection: 'hv',
      axes: { x: { label: 'Time since lights out (h)' }, y: { label: 'Sleep stage' } },
      data: [[
        { x: 0, y: 5, label: 'Awake' },
        { x: 0.5, y: 3, label: 'N1' },
        { x: 1, y: 2, label: 'N2' },
        { x: 1.5, y: 1, label: 'N3' },
      ]],
    }],
  }]],
};
```

### Scatter Plot

```typescript
const data: MaidrData = {
  id: 'height-weight',
  title: 'Height vs Weight',
  subplots: [[{
    layers: [{
      id: '0',
      type: 'point',
      axes: { x: { label: 'Height (in)' }, y: { label: 'Weight (lbs)' } },
      data: [
        { x: 65, y: 150 },
        { x: 70, y: 175 },
        { x: 62, y: 130 },
      ],
    }],
  }]],
};
```

## SVG Element Highlighting

MAIDR can visually highlight the current data point in your SVG as the user navigates. To enable this, set the `selectors` property in your layer configuration to a CSS selector that matches the SVG elements corresponding to your data points:

```tsx
const data: MaidrData = {
  id: 'bar',
  subplots: [[{
    layers: [{
      id: '0',
      type: 'bar',
      selectors: 'rect.bar',  // Matches <rect class="bar"> elements
      axes: { x: { label: 'Category' }, y: { label: 'Value' } },
      data: [
        { x: 'A', y: 10 },
        { x: 'B', y: 20 },
      ],
    }],
  }]],
};

function MyChart() {
  return (
    <Maidr data={data}>
      <svg viewBox="0 0 200 100">
        <rect className="bar" x="20" y="50" width="60" height="50" fill="#87ceeb" />
        <rect className="bar" x="120" y="0" width="60" height="100" fill="#87ceeb" />
      </svg>
    </Maidr>
  );
}
```

The order of SVG elements matched by the selector must correspond to the order of items in the `data` array.

## Multiple Instances

Each `<Maidr>` component creates its own isolated state. You can render multiple charts on the same page without conflicts:

```tsx
function Dashboard() {
  return (
    <div>
      <Maidr data={barChartData}>
        <BarChartSvg />
      </Maidr>
      <Maidr data={lineChartData}>
        <LineChartSvg />
      </Maidr>
    </div>
  );
}
```

## Live & Streaming Data

Charts configured with `live: true` support realtime updates. Passing a new `data` prop replaces the chart data **in place**, preserving the user's navigation position and active modes:

```tsx
import { Maidr, type MaidrData } from 'maidr/react';
import { useEffect, useState } from 'react';

function LiveSensorChart() {
  const [data, setData] = useState<MaidrData>({
    id: 'live-sensor',
    title: 'Live Sensor Readings',
    live: true, // enable in-place updates and the 'M' monitor key
    maxWidth: 20, // sliding window: keep the latest 20 points
    subplots: [[{
      layers: [{
        id: 'sensor-layer',
        type: 'line',
        axes: { x: { label: 'Tick' }, y: { label: 'Reading' } },
        data: [[{ x: 0, y: 50 }]],
      }],
    }]],
  });

  useEffect(() => {
    const timer = setInterval(() => {
      setData((prev) => {
        const points = (prev.subplots[0][0].layers[0].data as { x: number; y: number }[][])[0];
        // Note: `maxWidth` only applies to appendMaidrData; when replacing
        // data via the prop (setData), trim the window yourself.
        const next = [...points, { x: Date.now(), y: 30 + Math.random() * 40 }].slice(-20);
        return {
          ...prev,
          subplots: [[{
            layers: [{ ...prev.subplots[0][0].layers[0], data: [next] }],
          }]],
        };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <Maidr data={data}>
      <MyLineSvg data={data} />
    </Maidr>
  );
}
```

For streaming individual points, prefer the imperative helpers: they avoid rebuilding the data object by hand and apply the `maxWidth` sliding window automatically:

```tsx
import { appendMaidrData, setMaidrData } from 'maidr/react';

appendMaidrData({ x: 42, y: 3.14 }, { id: 'live-sensor' }); // stream one point
setMaidrData(updatedMaidrJson); // replace everything
```

While focused on a live chart, users can press **M** to toggle **monitor mode**, which auto-sonifies and announces each new point without moving their position. See the [Live & Streaming Data](LIVE_DATA.md) guide for the full API.

## Axis Value Formatting

You can format how axis values are displayed in text descriptions:

```typescript
const data: MaidrData = {
  id: 'revenue',
  subplots: [[{
    layers: [{
      id: '0',
      type: 'bar',
      axes: {
        x: { label: 'Month' },
        y: {
          label: 'Revenue',
          format: { type: 'currency', decimals: 2, currency: 'USD' },
        },
      },
      data: [
        { x: 'Jan', y: 15000 },
        { x: 'Feb', y: 22000 },
      ],
    }],
  }]],
};
```

Supported format types: `currency`, `percent`, `fixed`, `number`, `date`, `scientific`.

You can also provide a custom formatting function as a string (per-axis):

```typescript
axes: {
  x: {
    label: 'Day',
    format: {
      function: "const days = {Mon: 'Monday', Tue: 'Tuesday'}; return days[value] || value"
    }
  }
}
```

## Keyboard Controls

Once a chart is focused, the following keyboard shortcuts are available:

| Function | Key (Windows) | Key (Mac) |
|----------|--------------|-----------|
| Move around plot | Arrow keys | Arrow keys |
| Go to extremes | Ctrl + Arrow | Cmd + Arrow |
| Toggle Braille Mode | B | B |
| Toggle Sonification | S | S |
| Toggle Text Mode | T | T |
| Toggle Review Mode | R | R |
| Auto-play | Ctrl + Shift + Arrow | Cmd + Shift + Arrow |
| Stop Auto-play | Ctrl | Cmd |
| Open Settings | Ctrl + , | Cmd + , |
| Open Command Palette | Ctrl + Shift + P | Cmd + Shift + P |

For a complete list, see the [Controls documentation](../README.md#controls).

## Focus Ring

MAIDR draws a 3px ring inside a chart when it takes keyboard focus. In a React
app the rule has no specificity at all and applies on keyboard focus only
(`:focus-visible`), so any focus style of your own replaces it. Its colour is
`--maidr-focus-ring-color` (default `#1a5fb4`):

```css
:root {
  --maidr-focus-ring-color: #c01c28;
}
```

A chart bound from the page instead — the script tag, py-maidr, r-maidr —
shares the page with stylesheets that may remove every outline, so there the
ring is `!important`, shows on every focus, rings MAIDR's own fields and
buttons as well, and has a light inner band, `--maidr-focus-ring-inner`
(default `#fff`), that keeps it visible on a dark plot.

## Vanilla JS vs React

MAIDR supports two usage modes:

| Feature | Vanilla JS (CDN) | React Component |
|---------|-----------------|-----------------|
| Import | `<script src="maidr.js">` | `import { Maidr } from 'maidr/react'` |
| Data | `var maidr = {...}` global | `data` prop on `<Maidr>` |
| SVG | HTML `maidr-data` attribute | `children` of `<Maidr>` |
| Multiple charts | Array of maidr objects | Multiple `<Maidr>` components |
| TypeScript | No type safety | Full type safety with `MaidrData` |
| State isolation | Shared global state | Per-instance isolated state |

## API Documentation

For complete TypeScript API reference, see the [API Documentation](api/index.html).
