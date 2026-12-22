# Graphviz Integration

MAIDR provides an adapter for [Graphviz](https://graphviz.org/) diagrams that turns the SVG Graphviz draws into an accessible, navigable graph with audio sonification, text descriptions and braille output.

The adapter reads the drawing alone. It needs neither the DOT source nor Graphviz in the page, so it works on whatever drew the SVG: the `dot` command, a [Quarto](https://quarto.org/docs/authoring/diagrams.html) `{dot}` cell, R's [DiagrammeR](https://rich-iannone.github.io/DiagrammeR/), or a WebAssembly build such as [`@hpcc-js/wasm-graphviz`](https://www.npmjs.com/package/@hpcc-js/wasm-graphviz) or viz.js running in the page.

## Quick Start

Load `maidr.js` and `graphviz.js`, then call `bindGraphviz()` once the drawings are in the page:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>My Graphviz Diagram</title>
    <script src="https://cdn.jsdelivr.net/npm/maidr/dist/maidr.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/maidr/dist/graphviz.js"></script>
  </head>
  <body>
    <!-- The SVG `dot -Tsvg` wrote, pasted or included as it is -->
    <svg width="222pt" height="465pt" viewBox="0.00 0.00 222.00 465.00">
      <g id="graph0" class="graph">...</g>
    </svg>

    <script>
      maidrGraphviz.bindGraphviz();
    </script>
  </body>
</html>
```

`bindGraphviz()` finds every Graphviz drawing in the document, converts each one and sets its `maidr` attribute, which MAIDR picks up as it does any other chart. Click the diagram, or tab to it, and use the arrow keys.

## How It Works

Graphviz's SVG is regular: the graph is a `<g class="graph">`, each node a `<g class="node">` and each edge a `<g class="edge">`, every one titled with what the DOT source called it. A node's title is its name; an edge's is its two ends joined by `->` (or `--` in an undirected `graph`), each end followed by its port when the edge named one. The adapter reads:

- **nodes**, in drawing order, each announced by the text drawn on it. The cells of a record or of an HTML table are read with a comma between them (`users, id, int`), where the drawing shows them apart: a table whose cells have no border is read as one run of text. A node drawn with no text, such as `shape=point`, is announced by its name;
- **edges**, each pointing the way its arrow is drawn (or, in a `graph`, joining its two nodes; see [Arrows](#arrows)), with the text drawn on it (its `label`, and any `xlabel`, `headlabel` and `taillabel`) as the edge's label;
- **clusters** (`subgraph cluster_*`), each by its drawn label, or by its name without the `cluster` prefix when it draws none;
- **the graph's `label`**, as the figure's title.

Graphviz draws a cluster's nodes beside the cluster's group, not inside it, so what puts a node in a cluster is the outline drawn around it: the adapter reads each node's position from the drawing's own coordinates and puts it inside every cluster whose outline holds it.

### Arrows

An edge is read the way it is drawn, not the way it is written, since the arrow is what a sighted reader follows:

| In the drawing | Read as |
|----------------|---------|
| An arrow at the head | An edge from the first node written to the second |
| An arrow at the tail (`dir=back`) | An edge from the second to the first |
| An arrow at each end (`dir=both`), or a line with none (`dir=none`) | One edge that runs both ways |
| No arrow anywhere in a `digraph` (`edge [dir=none]`) | Edges as they are written, the way the layout runs |
| Shapes that do not point: a crow's foot, a diamond, a dot, a box, a tee | Edges as they are written |
| An arrow in a `graph` (`a -- b [dir=forward]`) | A directed graph, rather than a network |
| An edge cut at a cluster (`lhead`, `ltail`) | An edge into the nodes the cluster starts on, or out of those it ends on, counted once |

Each node of a directed graph, and each link of a network, is paired with its own group in the drawing, so what the reader is on is outlined: the shapes of its group are stroked in the highlight colour over the colour Graphviz drew them in, and its fill and label are left as drawn. Graphviz numbers its groups `node1`, `edge1`, ... afresh in every drawing, so the adapter marks each group with `data-maidr-graphviz-node` or `data-maidr-graphviz-edge` and gives the SVG an id when it has none: two graphs on one page are kept apart.

## Supported Graph Types

### Stable chart types

None yet. Every graph type below is experimental.

### Experimental chart types

| Graph | MAIDR type | What the reader moves through |
|-------|-----------|-------------------------------|
| Directed Graph [experimental] | `directed_graph` | A `digraph`: nodes in the order the edges run, each announcing the nodes feeding it and fed by it, with the edges' labels. |
| Directed Graph with Clusters [experimental] | `directed_graph` | A `digraph` with `subgraph cluster_*` blocks: each cluster is a scope the reader opens with Down and leaves with Up, nested as the clusters are. |
| Network [experimental] | `network` | A `graph`: nodes by connected group, one group per row, most connected first, each announcing its degree and the nodes it is linked to. |
| Treemap (patchwork) [experimental] | `treemap` | A graph drawn with `layout=patchwork`: clusters are branches and nodes are leaves, each announced with its `area` and its share of the branch it is in, or of the whole when it is in none. The chart description gives every item's share of the whole. |

Which one a drawing is follows from its edges: `->` in a `digraph`, `--` in a `graph`. A drawing with no edges at all cannot say, and is read as a directed graph of nodes with nothing between them, unless its nodes are rectangles that fill it without a gap: then it is a patchwork.

## Code Examples

### Stable chart types

None yet.

### Experimental chart types

#### Directed Graph [experimental]

A `digraph` becomes a `directed_graph`. The reader starts on a node nothing feeds and moves along the edges, hearing each node's inputs and outputs with their labels: below, `Pick and pack` is reached from `In stock?` (yes) and from `Order from supplier` (arrives).

```dot
digraph Orders {
  label="Order handling";
  node [shape=box, style=rounded];
  received [label="Order received"];
  stock [shape=diamond, style="", label="In stock?"];
  pick [label="Pick and pack"];
  reorder [label="Order from supplier"];
  ship [label="Ship"];
  notify [label="Email the customer"];
  received -> stock;
  stock -> pick [label="yes"];
  stock -> reorder [label="no"];
  reorder -> pick [label="arrives"];
  pick -> ship;
  ship -> notify;
}
```

```js
// The drawing is already in the page, inside #diagram.
maidrGraphviz.bindGraphviz(document.getElementById('diagram'), { nodeLabel: 'Step' });
```

`nodeLabel` names what a node is on this graph, so MAIDR says "Step" where it would otherwise say "Node".

#### Directed Graph with Clusters [experimental]

Each cluster becomes a scope of the directed graph, named by its label. The reader meets a cluster as one item in the order the edges run, hears how many nodes are inside it, opens it with Down to walk its nodes, and leaves it with Up. Clusters nest as they are drawn: below, `Data` is a scope inside `Backend`.

```dot
digraph Services {
  label="Checkout service";
  node [shape=box];
  browser [label="Browser"];
  subgraph cluster_backend {
    label="Backend";
    api [label="API"];
    payments [label="Payments"];
    subgraph cluster_data {
      label="Data";
      db [label="Orders DB"];
      cache [label="Cache"];
    }
  }
  worker [label="Email worker"];
  browser -> api;
  api -> payments;
  api -> cache [label="read"];
  api -> db [label="write"];
  db -> worker;
}
```

The node the reader is on is outlined. On a cluster every node inside it is outlined, not the cluster's own border, since MAIDR derives a scope from its nodes rather than from a drawn element. A cluster announces the label Graphviz drew on it. In DOT a subgraph inherits its parent's `label` unless it sets its own, so a cluster inside a labelled graph draws -- and is announced by -- the graph's label; give it `label=""` to draw none and have it called by its name instead. Where two clusters side by side draw the same label, each is announced with its name beside it (`Shop (web)`, `Shop (store)`), so they stay two scopes. A cluster drawn with no outline, such as `style=invis`, is not a scope: nothing on the page shows the group.

#### Network [experimental]

An undirected `graph` becomes a `network`: one link per edge, and every link of the node the reader is on is outlined, so the person is where the outlined links meet; in a group of two, both people outline the one link between them. A link between two people is a fact about the pair, not a way to go, so the reader moves through each connected group by degree rather than along the edges. Up and Down move to the next and previous group, entering a group on its most connected person the first time and, after that, on the person the reader left there. The rotor's **Links** unit follows the links: each Left or Right press goes to the next person linked to the one the walk started from, and an arrow move ends the walk, so the next press follows the links of the person the reader is on. Below, Ana, Ben, Chloe and Dev form one group, with Chloe the most connected, and Eli and Fay another.

```dot
graph Team {
  label="Who reviews whose code";
  ana [label="Ana"]; ben [label="Ben"]; chloe [label="Chloe"];
  dev [label="Dev"]; eli [label="Eli"]; fay [label="Fay"];
  ana -- ben; ana -- chloe; ben -- chloe; chloe -- dev;
  eli -- fay;
}
```

```js
maidrGraphviz.bindGraphviz(document.getElementById('diagram'), { nodeLabel: 'Person' });
```

A network names its nodes by the text drawn on them. Where two nodes are drawn with the same text, every node is named by its DOT name instead, so the two stay two. The text drawn on an edge is announced after the name of the person at its other end. A node drawn in a cluster says which, `Cluster is Red team`, and every node's is in the description. A node no edge touches is read as a group of its own, with no links; a loop (`a -- a`) is reported apart from the node's links.

A move announces the person, their number of links, whom they are linked to and their group: `Person is Ana, Links is 2, Linked to is Chloe, Ben, Group is 1 of 2, 4 nodes`. Terse mode drops the labels but keeps a word of the last two, so the names and the group stay apart: `Ana, 2, linked to Chloe, Ben, group 1 of 2, 4 nodes`.

#### Treemap (patchwork) [experimental]

The `patchwork` layout draws each node as a rectangle whose area is its `area` attribute, packed inside the rectangles of its clusters: the drawing is a treemap. The SVG does not say which layout drew it, but no other packs its nodes without a gap, so the adapter recognises one and reads it as a treemap, the clusters as branches and the nodes as leaves. Pass `layout: 'patchwork'` for one it cannot tell, such as a patchwork of a single node. The reader moves between siblings with Left and Right, opens a branch with Down and leaves it with Up, and hears each item's share.

```dot
graph Budget {
  label="Team budget";
  layout=patchwork;
  subgraph cluster_people {
    salaries [label="Salaries", area=50];
    training [label="Training", area=15];
  }
  subgraph cluster_infrastructure {
    cloud [label="Cloud", area=20];
    laptops [label="Laptops", area=8];
  }
  travel [label="Travel", area=7];
}
```

```js
maidrGraphviz.bindGraphviz(document.getElementById('diagram'), { nodeLabel: 'Item' });
```

Each leaf's value is its `area`, read back from its rectangle -- patchwork draws one unit of `area` as 1000 square points, whatever `size` the graph is drawn at -- rounded to the precision Graphviz's coordinates allow, so `area=60.25` and `area=12345` come back as written, and MAIDR adds each branch up from its leaves. An item inside a branch is announced with its share of that branch, `Item is Salaries, Area is 50, Share of people is 76.9%`, and an item at the top, branch or leaf, with its share of the whole, `Item is people, Area is 65, Share of total is 65.0%, Children is 2`. The chart description, opened with `D`, lists every item's share of the whole. Patchwork draws no cluster labels, so a branch is called by its name without the `cluster` prefix: `people`, `infrastructure`. Every branch and leaf is outlined when the reader is on it.

## Quarto

Quarto draws a `{dot}` cell with Graphviz when it renders, and writes the SVG straight into an HTML or Reveal.js page. On a page Quarto rendered, the adapter starts by itself: load it and every `{dot}` diagram is made accessible, with nothing to call. Either install the MAIDR Quarto extension, which also covers `{mermaid}` and Observable Plot `{ojs}` cells:

```bash
quarto add xability/maidr
```

```yaml
filters:
  - maidr
```

or load the scripts yourself:

````markdown
---
title: "Release process"
format:
  html:
    include-in-header:
      text: |
        <script src="https://cdn.jsdelivr.net/npm/maidr/dist/maidr.js"></script>
        <script src="https://cdn.jsdelivr.net/npm/maidr/dist/graphviz.js"></script>
---

```{dot}
digraph {
  label="Release process";
  build -> test -> ship;
  test -> fix [label="fails"];
  fix -> build;
}
```
````

The adapter knows a Quarto page by the `<meta name="generator" content="quarto-…">` Quarto writes. It then binds the drawings already on the page and any drawn into it later, through `watchGraphviz()`. On any other page it waits for `bindGraphviz()`, as before. To keep it from starting on a Quarto page -- to bind with options of your own -- set `window.maidrGraphvizAutoInit = false` before the script loads.

Other formats -- PDF, Word, Typst -- draw the diagram as an image, which the adapter has nothing to read in.

## Drawing in the Page

When Graphviz runs in the page, bind the drawing once it is inserted:

```js
import { Graphviz } from '@hpcc-js/wasm-graphviz';
import { renderGraphviz } from 'maidr/graphviz';

const graphviz = await Graphviz.load();
const container = document.getElementById('diagram');
container.innerHTML = graphviz.dot('digraph { a -> b -> c }');
renderGraphviz(container.querySelector('svg'));
```

`renderGraphviz` converts one drawing and sets its `maidr` attribute; `createMaidrFromGraphviz` converts it and returns the figure without setting anything.

## Configuration Options

Each function takes the same options:

| Option | Default | Meaning |
|--------|---------|---------|
| `id` | the SVG's id | The figure's id. `bindGraphviz` uses it only when it is given a single drawing. |
| `title` | the graph's `label` | The figure's title. The graph's name (`digraph Orders`) is drawn nowhere a sighted reader sees it, so it is never used. |
| `subtitle` | none | The figure's subtitle. |
| `caption` | none | The figure's caption. |
| `nodeLabel` | "Node" | What a node is on this graph, announced as the node noun. |
| `layout` | recognised | `'patchwork'` reads the drawing as a treemap, for one the adapter does not recognise as a patchwork. |
| `language` | the reader's | The language of the words the adapter writes itself, a patchwork treemap's `Area` and a network's `Cluster`: `en`, `ko`, `ja`, `zh`, `es`, `de`, `fr`, `it` or `hi`. By default it is the language MAIDR speaks to the reader, and changes when they change it. Everything else is read from the drawing as written. |

## Using with npm/Bundlers

```js
import { bindGraphviz, createMaidrFromGraphviz, renderGraphviz } from 'maidr/graphviz';
```

`readGraphviz(svg)` returns what the adapter read -- nodes, edges and label -- for a caller that wants to build its own layer, and `isGraphvizSvg(svg)` says whether Graphviz drew an SVG.

## Keyboard Controls

Once a drawing is focused, use the standard MAIDR keyboard shortcuts:

| Function | Key (Windows) | Key (Mac) |
|----------|--------------|-----------|
| Move between nodes, or between the items of one treemap branch | Left / Right Arrow | Left / Right Arrow |
| Open a cluster or a treemap branch / leave it | Down / Up Arrow | Down / Up Arrow |
| Move to the next / previous connected group (network) | Up / Down Arrow | Up / Down Arrow |
| Follow the edges (Outputs, Inputs; a network's Links) or walk one treemap level (Level) | Rotor (Alt + Shift + Up / Down), then Left / Right | Rotor (Option + Shift + Up / Down), then Left / Right |
| Open the object list | O | O |
| Toggle Sonification | S | S |
| Toggle Braille Mode | B | B |
| Toggle Text Mode | T | T |
| Toggle Review Mode | R | R |
| Open Chart Description | D | D |
| Open/Close Help, which lists every shortcut | Control + / | Command + / |

For the full list, see the [Keyboard Controls](CONTROLS.md) reference.

## API Documentation

For the complete TypeScript API reference, see the [API Documentation](api/index.html).
