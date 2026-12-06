# Language binding output

Real pages produced by r-maidr and py-maidr, driven by
`e2e_tests/specs/bindingOutput.spec.ts`. Each is the binding's output as it came
out, except for one line: the `<script src>` that loaded the binding's bundled
`maidr.js` now loads this repository's `dist/maidr.js`, so the spec asks what a
reader of that page gets from the build about to be released.

They are here because these producers are not in this repository and no other
test sees them. py-maidr loads the latest published maidr.js by default, so a
release reaches every installed copy of it the day it is published, whatever
py-maidr version wrote the page.

## The two kinds

- **`*-legacy-*`** pages carry the shapes the bindings emitted before they
  changed to match 4.x: a layer's selector inside a one-element list, and no
  `domMapping.order` on a segmented layer drawn as `<rect>`. Every py-maidr up
  to 1.24 still emits the list for a scatter. These pin the compatibility
  described under "Lists written for maidr.js before 4.0" in `docs/SCHEMA.md`.
- **The rest** are what the bindings emit today. The r-maidr ones come from
  the CRAN release of 0.5.0, which exports its SVG with svglite rather than
  gridSVG but writes the same element ids; the legacy r-maidr pages are
  gridSVG exports, so both are read here.

## Where each came from

| Fixture                          | Producer                             | Chart                                         |
| -------------------------------- | ------------------------------------ | --------------------------------------------- |
| `r-legacy-ggplot2-bar`           | r-maidr before xability/r-maidr#317  | `ggplot(mpg, aes(class)) + geom_bar()`        |
| `r-legacy-ggplot2-point`         | r-maidr before xability/r-maidr#317  | `ggplot(mtcars, aes(wt, mpg)) + geom_point()` |
| `r-legacy-ggplot2-pie`           | r-maidr before xability/r-maidr#317  | `geom_col()` + `coord_polar("y")`             |
| `r-legacy-base-stacked`          | r-maidr before xability/r-maidr#317  | `barplot(matrix)`                             |
| `py-legacy-seaborn-scatter`      | py-maidr 1.24.0                      | `sns.scatterplot()`                           |
| `py-legacy-matplotlib-eventplot` | py-maidr 1.24.0                      | `ax.eventplot()`                              |
| `r-ggplot2-dodged`               | r-maidr 0.5.0 (CRAN)                 | `geom_col(position = "dodge")`                |
| `r-ggplot2-stacked`              | r-maidr 0.5.0 (CRAN)                 | `geom_col(position = "stack")`                |
| `r-base-dodged`                  | r-maidr 0.5.0 (CRAN)                 | `barplot(matrix, beside = TRUE)`              |
| `r-ggplot2-area`                 | r-maidr 0.5.0 (CRAN)                 | `geom_area()`, a `<polygon>` (#1273)          |
| `r-ggplot2-heat`                 | r-maidr 0.5.0 (CRAN)                 | `geom_tile()`                                 |
| `py-seaborn-dodged`              | py-maidr after xability/py-maidr#807 | `sns.barplot(hue=)`                           |
| `py-matplotlib-line`             | py-maidr after xability/py-maidr#807 | `ax.plot()`                                   |
| `py-seaborn-heat`                | py-maidr after xability/py-maidr#807 | `sns.heatmap()`                               |
| `r-base-survival`                | r-maidr 0.5.0.9000 (6cf62beb)        | `plot(survfit(... ~ sex, lung))` (#1433)      |
| `py-seaborn-boxen`               | py-maidr 1.28.2 (6180075)            | `sns.boxenplot()`, a box a rung (#1682)       |
| `py-altair-bar`                  | py-maidr 1.29.0 (fad6519)            | `mark_bar()`, `x="day:N"`                     |
| `py-altair-line-temporal`        | py-maidr 1.29.0 (fad6519)            | `mark_line(point=True)`, `x="date:T"`         |
| `py-altair-bar-timeunit`         | py-maidr 1.29.0 (fad6519)            | `x="yearmonth(date):T"`, `y="sum(sales):Q"`   |
| `py-altair-heat`                 | py-maidr 1.29.0 (fad6519)            | `mark_rect()`, `color="mean(visits):Q"`       |
| `py-altair-layered`              | py-maidr 1.29.0 (fad6519)            | `alt.layer(mark_bar(), mark_line())`          |
| `py-seaborn-violin-quart`        | py-maidr after xability/py-maidr#978 | `sns.violinplot(inner="quart")` (af1d01b)     |

## Refreshing one

Render the chart with the binding, bundled rather than from the CDN, then point
its script at this repository's build:

```r
maidr::save_html(p, "r-ggplot2-dodged.html", use_cdn = FALSE)
```

```python
maidr.save_html(fig, file="py-seaborn-dodged.html", use_cdn=False)
```

```bash
sed -i 's#src="lib/maidr-[0-9.]*/maidr\.js"#src="../../../dist/maidr.js"#' r-ggplot2-dodged.html
```

An Altair page has no SVG of its own: py-maidr writes the chart's Vega-Lite
spec into the page, which loads Vega, Vega-Lite and Vega-Embed from jsDelivr
and draws it through `vegalite.js`. These were saved with Altair 6.3, which
writes Vega-Lite 6. `save_html` takes no `use_cdn` here, so the script to point
at this build is the CDN one:

```python
maidr.save_html(chart, file="py-altair-bar.html")
```

```bash
sed -i 's#src="https://cdn.jsdelivr.net/npm/maidr@[0-9.]*/dist/vegalite\.js"#src="../../../dist/vegalite.js"#' py-altair-bar.html
```

then `npx eslint --fix py-altair-bar.html`, since the lint formats the
script py-maidr writes; it changes the layout of the page, not what it runs.

The dates of `py-altair-line-temporal` and `py-altair-bar-timeunit` are
pandas timestamps with no zone, which Altair writes without one
(`"2024-01-15T00:00:00"`) and Vega-Lite reads as local times: the reader
hears the same day in every zone, and the spec reads them in two.

Keep the legacy pages as they are: what they pin is that a shape producers
already shipped keeps working, and regenerating one with a current binding
would replace that shape with today's.
