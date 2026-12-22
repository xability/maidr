<div align="center">
  <img src="docs/logo.svg" width="350px" alt="A stylized MAIDR logo, with curved characters for M A, a hand pointing for an I, the D character, and R represented in braille."/>
  <hr style="color:transparent" />
  <br />

[![npm version](https://img.shields.io/npm/v/maidr.svg)](https://www.npmjs.com/package/maidr)
[![npm total downloads](https://img.shields.io/npm/dt/maidr.svg)](https://www.npmjs.com/package/maidr)
[![jsDelivr monthly hits](https://img.shields.io/jsdelivr/npm/hm/maidr.svg)](https://www.jsdelivr.com/package/npm/maidr)
[![CI build status](https://github.com/xability/maidr/actions/workflows/ci.yml/badge.svg)](https://github.com/xability/maidr/actions/workflows/ci.yml)
[![Package license](https://img.shields.io/npm/l/maidr.svg)](LICENSE)
[![Documentation site](https://img.shields.io/badge/docs-maidr.ai-1f6feb.svg)](https://maidr.ai)

</div>

# MAIDR: Multimodal Access and Interactive Data Representation

MAIDR (Multimodal Access and Interactive Data Representation, pronounced "mader") is an open-source JavaScript/TypeScript library that makes statistical charts accessible to blind and low-vision people. It adds keyboard navigation, sonification, text descriptions, braille output and AI-generated descriptions to charts drawn with React, Recharts, Plotly, Vega-Lite, D3, Chart.js, Apache ECharts, Highcharts, ApexCharts and other libraries, to every kind of Mermaid diagram, to graphs drawn by Graphviz, or to charts described directly with its JSON data schema. MAIDR is developed by the [(x)Ability Design Lab](https://xabilitylab.ischool.illinois.edu/) at the University of Illinois Urbana-Champaign and is the engine behind [py-maidr](https://py.maidr.ai/) for Python and [maidr for R](https://r.maidr.ai/).

- **Note:** The `maidr` package has been completely rewritten in TypeScript for better architecture and performance. The previous version is now archived at [xability/maidr-legacy](https://github.com/xability/maidr-legacy).

`maidr` is the npm package that ships MAIDR. It aims to provide an inclusive experience for users with visual impairments by offering multiple modes of interaction:
braille, text, and sonification (BTS).
This comprehensive approach enhances the accessibility of data visualization
and encourages a multi-modal exploration on visualization.

## Table of Contents

1. [Usage](#usage)
2. [Data Schema](#data-schema)
3. [React Integration](#react-integration)
4. [Controls](#controls)
5. [Live & Streaming Data](#live--streaming-data)
6. [Braille Generation](#braille-generation)
7. [Languages](#languages)
8. [Examples](#examples)
9. [Related projects](#related-projects)
10. [Papers](#papers)
11. [License](#license)
12. [Contact](#contact)
13. [Acknowledgments](#acknowledgments)

## Usage

To use maidr, follow these steps:

1. **Import your plot**: maidr is designed to work seamlessly with scalable vector graphics (SVG) objects for visual highlighting. However, maidr is inherently visual-agnostic, and it also supports other raster image formats such as PNG and JPG without the visual highlight feature. Regardless of the image format, maidr provides support for all non-visual modalities, including Braille, text, and sonification (BTS). Additionally, it offers interactive and artificial intelligence (AI) plot descriptions powered by OpenAI GPT, Anthropic Claude, Google Gemini, or local models running on your own machine via [Ollama](https://ollama.com) (no API key required, suitable for sensitive data). You can also [use your ChatGPT plan](docs/CHATGPT_PLAN.md) in place of an API key (experimental). The stable plot types are bar plot, boxplot, candlestick chart, heatmap, histogram, line plot, pie chart, scatter plot, smooth curve (such as a regression line or density curve), step plot, violin plot, and segmented bar plots (stacked bar plot, side-by-side dodged plot, and normalized stacked bar plot). Many more types, such as Sankey diagrams, treemaps, radar charts and waterfall charts, are supported as experimental: they work, but their data format and navigation may still change. See [Trace type stability](docs/SCHEMA.md#trace-type-stability) for the full list and what each tier promises.

2. **Create an HTML file**: Include the main script file `maidr.js`. No stylesheet link is needed — maidr styles its own interface at runtime, and fetches the stylesheet for mathematical notation on demand when it is actually required. Add the SVG of your plot to the main HTML body, and add an ID attribute of your choice to the SVG. Note that this can be automated with R. Your HTML file should now have the following structure:

   ```html
   <!doctype html>
   <html lang="en">
     <head>
       <meta charset="UTF-8" />
       <title>maidr Example</title>
       <script src="https://cdn.jsdelivr.net/npm/maidr@latest/dist/maidr.js"></script>
     </head>
     <body>
       <div>
         <!-- Your SVG plot is here -->
       </div>
     </body>
   </html>
   ```

   maidr is also served by [cdnjs](https://cdnjs.com/libraries/maidr), which matters when a page cannot reach jsDelivr: sandboxed embedding contexts allow a fixed set of CDN hosts, and a page whose `script-src` names `cdnjs.cloudflare.com` cannot load maidr from jsDelivr however well jsDelivr works everywhere else.

   ```html
   <script src="https://cdnjs.cloudflare.com/ajax/libs/maidr/3.75.1/maidr.min.js"></script>
   ```

   That URL names a version, because cdnjs serves no floating alias: it stays on 3.75.1 until someone changes it, and [the library page](https://cdnjs.com/libraries/maidr) lists the current release.

   `maidr.js` is the only script mirrored on cdnjs, which decides how much of a guide below cdnjs can serve. The [Plotly](docs/plotly.md) guide needs nothing else from maidr — Plotly charts are detected without help — so swapping in the URL above covers its whole maidr side. Every other guide also loads a per-chart-library adapter bundle (`d3.js`, `anychart.mjs`, `chartjs.js`, `highcharts.js` and so on) to bind the chart, and those are not mirrored, so they load from jsDelivr. Where the charting library itself comes from is a third question, which each guide answers for itself.

   `maidr.js`, its locale packs and the adapter bundles also run on a page with an AMD loader, such as the require.js Quarto adds to a page rendered from a Jupyter notebook, or the `require` of Observable and Quarto `{ojs}` cells. Each runs as soon as it loads, and an adapter sets its page global (`window.maidrECharts` and so on) there as anywhere else. Loaded by a script tag, each then registers as the AMD module named by its import path (`maidr`, `maidr/locale/ko`, `maidr/echarts`); loaded by require.js itself, it resolves under whatever module name or URL it was loaded by. `maidr.js` and a pack resolve to `undefined`, an adapter to its page global.

3. **Add your data**: Define the maidr JSON schema for your plot. See the [Data Schema](docs/SCHEMA.md) documentation for the full schema structure, object properties, and data formats for each plot type.

## Data Schema

The maidr JSON schema defines how plot data is structured for each supported plot type. The stable types, which MAIDR was built around, are listed in [Trace type stability](docs/SCHEMA.md#trace-type-stability) together with the experimental types added since, whose shapes may still change between releases.
For the full schema structure, object properties, and data formats, see the [Data Schema documentation](docs/SCHEMA.md).

## React Integration

MAIDR provides a React component for use in React applications. Install via npm:

```bash
npm install maidr
```

Then import and use the `<Maidr>` component:

```tsx
import { Maidr } from 'maidr/react';
import type { MaidrData } from 'maidr/react';

const chartData: MaidrData = {
  id: 'my-chart',
  title: 'Sales by Quarter',
  subplots: [[{
    layers: [{
      id: '0',
      type: 'bar',
      axes: { x: 'Quarter', y: 'Revenue' },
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
      <svg>{/* Your chart SVG */}</svg>
    </Maidr>
  );
}
```

Each `<Maidr>` instance is fully isolated — you can render multiple accessible charts on the same page. Requires React 18 or 19.

For the full React guide with TypeScript types reference, data examples for all plot types, and advanced usage, see the [React documentation](docs/react.md).

## Controls

maidr provides keyboard-based interaction for navigating and exploring plots. Press **Tab** (or click) to focus a plot, move through data points with the **arrow keys**, and toggle **B** braille, **T** text, **S** sonification, and **R** review mode. Four global shortcuts open maidr's own interfaces:

| Action | Windows / Linux | macOS |
| ------ | --------------- | ----- |
| Show or hide the keyboard shortcut help | Ctrl + / | Command + / |
| Open the command palette listing every available command | Ctrl + Shift + P | Command + Shift + P |
| Open the AI chat (requires your own API key, entered in Settings, a local Ollama server, or your [ChatGPT plan](docs/CHATGPT_PLAN.md)) | Shift + / (that is, **?**) | Shift + / (**?**) |
| Open Settings | Ctrl + , | Command + , |

For the complete list of keyboard shortcuts and interaction controls, see the [Controls documentation](docs/CONTROLS.md).

## Live & Streaming Data

maidr supports realtime data updates for live-updating visualizations (stock tickers, sensor dashboards, live metrics). Charts configured with `live: true` can be updated in place via `window.maidrLive.setData()` / `appendData()` (script tag) or by updating the `data` prop (React), with an optional `maxWidth` sliding window for streaming. Pressing **M** toggles monitor mode, which auto-sonifies and announces newly appended data points.
For the full API and examples, see the [Live & Streaming Data documentation](docs/LIVE_DATA.md).

## Braille Generation

MAIDR incorporates a Braille mode that represents plots using Braille symbols, allowing users to explore data using a refreshable Braille display. Different plot types use unique encoding strategies tailored to convey data distribution, patterns, and trends.
For detailed encoding schemes for each plot type, see the [Braille Generation documentation](docs/BRAILLE.md).

## Languages

Every announcement and dialog can be read in English, 한국어, 日本語, 中文, Español, Deutsch, Français, Italiano, or हिन्दी. Choose the language on the **General** tab of Settings; by default MAIDR follows the browser's language. English is built in and each other language is a small locale pack beside `maidr.js` that MAIDR fetches when needed (or `import 'maidr/locale/ko'`). Chart data is read as the author wrote it; only MAIDR's own words are translated.
For how the dictionaries work and how to add a language, see the [Languages documentation](docs/LOCALIZATION.md).

## Examples

Example plots are demonstrated [here](examples.html).

For more information, refer to the example HTML files provided in the directory examples/

## Related projects

MAIDR is one of three sibling projects from the (x)Ability Design Lab. This repository is the JavaScript core; the two language bindings render their plots with it.

- [MAIDR JavaScript core](https://maidr.ai/): this library, published on npm as [`maidr`](https://www.npmjs.com/package/maidr), with adapters for React, Recharts, Plotly, Vega-Lite, D3, Chart.js, Apache ECharts, Highcharts, ApexCharts, Mermaid, Graphviz and other charting libraries. Source: [xability/maidr](https://github.com/xability/maidr).

- [py-maidr for Python](https://py.maidr.ai/): makes matplotlib, seaborn, Plotly and Altair charts accessible after `import maidr`; published on PyPI as `maidr`. Source: [xability/py-maidr](https://github.com/xability/py-maidr).

- [maidr for R](https://r.maidr.ai/): makes ggplot2 and base graphics plots accessible; published on CRAN as `maidr`. Source: [xability/r-maidr](https://github.com/xability/r-maidr).

- Agent Skill for AI coding agents (Claude Code, Codex, Cursor, and others): [maidr-skill](https://github.com/xability/maidr-skill). Once installed, an agent that draws a chart routes it through py-maidr, the maidr R package, or maidr.js so the result is accessible by default; `npx skills add xability/maidr-skill` installs it.

## Papers

To learn more about the theoretical background and user study results, we recommend you read and cite the following papers.

1. [MAIDR: Making Statistical Visualizations Accessible with Multimodal Data Representation](https://dl.acm.org/doi/10.1145/3613904.3642730):

   Seo, J., Xia, Y., Lee, B., Mccurry, S., & Yam, Y. J. (2024). MAIDR: Making Statistical Visualizations Accessible with Multimodal Data Representation. In Proceedings of the CHI Conference on Human Factors in Computing Systems (CHI '24). ACM. https://doi.org/10.1145/3613904.3642730

```tex
@inproceedings{seoMAIDRMakingStatistical2024,
  title      = {{{MAIDR}}: {{Making Statistical Visualizations Accessible}} with {{Multimodal Data Representation}}},
  shorttitle = {{{MAIDR}}},
  booktitle  = {Proceedings of the {{CHI Conference}} on {{Human Factors}} in {{Computing Systems}}},
  author     = {Seo, JooYoung and Xia, Yilin and Lee, Bongshin and Mccurry, Sean and Yam, Yu Jun},
  year       = {2024},
  month      = may,
  series     = {{{CHI}} '24},
  pages      = {1--22},
  publisher  = {Association for Computing Machinery},
  address    = {New York, NY, USA},
  doi        = {10.1145/3613904.3642730},
  urldate    = {2024-05-14},
  abstract   = {This paper investigates new data exploration experiences that enable blind users to interact with statistical data visualizations---bar plots, heat maps, box plots, and scatter plots---leveraging multimodal data representations. In addition to sonification and textual descriptions that are commonly employed by existing accessible visualizations, our MAIDR (multimodal access and interactive data representation) system incorporates two additional modalities (braille and review) that offer complementary benefits. It also provides blind users with the autonomy and control to interactively access and understand data visualizations. In a user study involving 11 blind participants, we found the MAIDR system facilitated the accurate interpretation of statistical visualizations. Participants exhibited a range of strategies in combining multiple modalities, influenced by their past interactions and experiences with data visualizations. This work accentuates the overlooked potential of combining refreshable tactile representation with other modalities and elevates the discussion on the importance of user autonomy when designing accessible data visualizations.},
  isbn       = {9798400703300},
  keywords   = {Accessibility,Blind,Braille Display,Multimodality,Screen Readers,Statistical Visualization}
}
```

2. [Designing Born-Accessible Courses in Data Science and Visualization: Challenges and Opportunities of a Remote Curriculum Taught by Blind Instructors to Blind Students](https://diglib.eg.org/items/5e71b594-3762-4604-a9c4-96623cda8bc3):

   Seo, J., O'Modhrain, S., Xia, Y., Kamath, S., Lee, B., & Coughlan, J. M. (2024). Designing Born-Accessible Courses in Data Science and Visualization: Challenges and Opportunities of a Remote Curriculum Taught by Blind Instructors to Blind Students. In EuroVis 2024 - Education Papers. The Eurographics Association. https://doi.org/10.2312/eved.20241053

```tex
@inproceedings{10.2312:eved.20241053,
  booktitle = {EuroVis 2024 - Education Papers},
  editor    = {Firat, Elif E. and Laramee, Robert S. and Andersen, Nicklas Sindelv},
  title     = {{Designing Born-Accessible Courses in Data Science and Visualization: Challenges and Opportunities of a Remote Curriculum Taught by Blind Instructors
               to Blind Students}},
  author    = {JooYoung Seo and Sile O'Modhrain and Yilin Xia and Sanchita Kamath and Bongshin Lee and James M. Coughlan},
  year      = {2024},
  publisher = {The Eurographics Association},
  isbn      = {978-3-03868-257-8},
  doi       = {10.2312/eved.20241053}
}
```

## License

This project is licensed under the MIT License.
See the [LICENSE](https://github.com/xability/maidr/blob/main/LICENSE) file for the full license text.

## Contact

For any inquiries or suggestions, please contact the principal investigator:

JooYoung Seo - jseo1005@illinois.edu

## Acknowledgments

This project is conducted through the (x)Ability Design Lab at the University of Illinois at Urbana-Champaign, and funded by multiple grants, including:

- The National Science Foundation (NSF) \#2348166

- The Institute of Museum and Library Services (IMLS) \#RE-254891-OLS-23

- Teach Access Faculty Grant

- The Wallace Foundation Grant and the International Society of the Learning Sciences

- The PI's faculty startup grant
