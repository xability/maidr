# [5.2.0](https://github.com/xability/maidr/compare/v5.1.0...v5.2.0) (2026-12-21)


### Features

* **scatter:** explore individual points in rows, columns and grid cells ([#1937](https://github.com/xability/maidr/issues/1937)) ([4728829](https://github.com/xability/maidr/commit/4728829e0a4af77e0b38e3189642e5e6efe33c10))
* **scatter:** hear numeric depth and compare categories by instrument ([#1938](https://github.com/xability/maidr/issues/1938)) ([3faf3d6](https://github.com/xability/maidr/commit/3faf3d6fd2067e5819cbecaf2827fde13494a283))

# [5.1.0](https://github.com/xability/maidr/compare/v5.0.0...v5.1.0) (2026-12-14)


### Bug Fixes

* **anychart:** announce a row with no value as missing, not 0 ([#1910](https://github.com/xability/maidr/issues/1910)) ([40b6c31](https://github.com/xability/maidr/commit/40b6c313decd95049b49d3958ab330814188b80c)), closes [#1905](https://github.com/xability/maidr/issues/1905)
* **anychart:** bind nothing for a chart type the adapter does not know ([#1901](https://github.com/xability/maidr/issues/1901)) ([6c0fc08](https://github.com/xability/maidr/commit/6c0fc083fb23ebefd00b480d92a68cf025323b24)), closes [#1897](https://github.com/xability/maidr/issues/1897)
* **anychart:** highlight each bubble of a bubble series ([#1927](https://github.com/xability/maidr/issues/1927)) ([d68fc99](https://github.com/xability/maidr/commit/d68fc993846ef2b18306de31accd4b40c3c5e344))
* **anychart:** leave out a bubble row whose size draws no bubble ([#1928](https://github.com/xability/maidr/issues/1928)) ([5e8d76d](https://github.com/xability/maidr/commit/5e8d76db67af2e8702a62383e2c0642b557b8f7b)), closes [#1925](https://github.com/xability/maidr/issues/1925) [#1919](https://github.com/xability/maidr/issues/1919)
* **anychart:** outline each point of a polar polygon or polyline ([#1915](https://github.com/xability/maidr/issues/1915)) ([ed8484e](https://github.com/xability/maidr/commit/ed8484eef0af46808003c4e45b6799171a947f2e)), closes [#1909](https://github.com/xability/maidr/issues/1909)
* **anychart:** outline each polar column wedge ([#1900](https://github.com/xability/maidr/issues/1900)) ([2596250](https://github.com/xability/maidr/commit/25962508be129fe89b048acdb27c95f9c7b77ba0))
* **anychart:** outline the top face of each 3d pie slice ([#1908](https://github.com/xability/maidr/issues/1908)) ([47d098e](https://github.com/xability/maidr/commit/47d098e6db611d62c17d449c76c8e7aec4e9abe4))
* **anychart:** outline the wedges of every polar column series ([#1924](https://github.com/xability/maidr/issues/1924)) ([8096b90](https://github.com/xability/maidr/commit/8096b90c53ed5aac9ec43d258497c6619783f50d))
* **anychart:** pair marks only with the rows that draw one ([#1920](https://github.com/xability/maidr/issues/1920)) ([d76992f](https://github.com/xability/maidr/commit/d76992f68029ecda06acecf5d1d46f7fdd4f7939)), closes [#1910](https://github.com/xability/maidr/issues/1910) [#1911](https://github.com/xability/maidr/issues/1911) [#1919](https://github.com/xability/maidr/issues/1919)
* **anychart:** read a missing value as a gap on stacked area, diverging, marimekko and scatter ([#1919](https://github.com/xability/maidr/issues/1919)) ([0f1b2dc](https://github.com/xability/maidr/commit/0f1b2dc2d408d46bd8072821579d2d7188b43216)), closes [#1905](https://github.com/xability/maidr/issues/1905) [#1910](https://github.com/xability/maidr/issues/1910)
* **anychart:** read a negative pie slice as AnyChart draws it ([#1935](https://github.com/xability/maidr/issues/1935)) ([5d3efae](https://github.com/xability/maidr/commit/5d3efae846db4f8e66cca56889b6a3624d816c5e)), closes [#1933](https://github.com/xability/maidr/issues/1933) [#1934](https://github.com/xability/maidr/issues/1934)
* **anychart:** skip polar rows a linear x scale draws nothing for ([#1909](https://github.com/xability/maidr/issues/1909)) ([bb39c0d](https://github.com/xability/maidr/commit/bb39c0d6c9640868502a9cb7fe44bf367feed365)), closes [#1904](https://github.com/xability/maidr/issues/1904) [#1904](https://github.com/xability/maidr/issues/1904)
* **anychart:** stamp a radar's markers again when it is bound twice ([#1922](https://github.com/xability/maidr/issues/1922)) ([27ac97f](https://github.com/xability/maidr/commit/27ac97f1ea3a5a5608772a98d5404e94ee31237a)), closes [#1900](https://github.com/xability/maidr/issues/1900)
* **anychart:** warn once when the page loads AnyChart 7, which the adapter does not support ([#1897](https://github.com/xability/maidr/issues/1897)) ([a9d4c7f](https://github.com/xability/maidr/commit/a9d4c7f298f07d7ba3419dbcf02348578c830e92))
* **audio:** play the chart activation cue on Tab entry ([#1885](https://github.com/xability/maidr/issues/1885)) ([f767dbf](https://github.com/xability/maidr/commit/f767dbf32b1442f95faf2a729d68ad03a5c4fa09))
* **examples:** bind live chart layers to their tactile shapes ([#1883](https://github.com/xability/maidr/issues/1883)) ([aa52b13](https://github.com/xability/maidr/commit/aa52b131346c36d08382cb4f12dd524cbfe87398))
* **extrema:** name the chart type in the go to dialog as the chart names it ([#1899](https://github.com/xability/maidr/issues/1899)) ([603fc1b](https://github.com/xability/maidr/commit/603fc1bd12f757cf4cc75c017514e38c0af664ba)), closes [#1898](https://github.com/xability/maidr/issues/1898)
* **format:** read a declared format without a locale in the reader's language ([#1879](https://github.com/xability/maidr/issues/1879)) ([379619a](https://github.com/xability/maidr/commit/379619a9d8ce520aea6c2b31b9d9f53ee887051f)), closes [#1875](https://github.com/xability/maidr/issues/1875)
* **format:** read percent, fixed and scientific formats in the reader's language ([#1892](https://github.com/xability/maidr/issues/1892)) ([2e12718](https://github.com/xability/maidr/commit/2e12718d6b1b1cd740570fd6615b804130b6d83c)), closes [#1891](https://github.com/xability/maidr/issues/1891)
* **i18n:** correct korean, japanese, chinese and hindi readings a native reader would trip on ([#1896](https://github.com/xability/maidr/issues/1896)) ([f6c1d50](https://github.com/xability/maidr/commit/f6c1d501bb7f35f08b31bb7ef3aec240b584a2bd)), closes [#1773](https://github.com/xability/maidr/issues/1773)
* **i18n:** punctuate two numbers and a percentage as the reader's language does ([#1890](https://github.com/xability/maidr/issues/1890)) ([6256986](https://github.com/xability/maidr/commit/62569867ff0fc063c9bef62f0efa36864a45f8be)), closes [#1877](https://github.com/xability/maidr/issues/1877)
* **i18n:** say one thing one way in the german, spanish, french and italian packs ([#1895](https://github.com/xability/maidr/issues/1895)) ([f342c84](https://github.com/xability/maidr/commit/f342c84aa43a1a033165f5c2fafe1a035093c2f9)), closes [#1773](https://github.com/xability/maidr/issues/1773)
* keep a reader's place and outline through an in-place update, and say when it moved ([#1930](https://github.com/xability/maidr/issues/1930)) ([7c8977f](https://github.com/xability/maidr/commit/7c8977fe9097715e6695516c9edc54fc3d95337b)), closes [#1929](https://github.com/xability/maidr/issues/1929)
* **percentile-band:** read the innermost band with the median when no band is one sigma ([#1889](https://github.com/xability/maidr/issues/1889)) ([9b3e379](https://github.com/xability/maidr/commit/9b3e379a94f38cd8e3442148bf807ff8cc52460b)), closes [#1888](https://github.com/xability/maidr/issues/1888)
* **recharts:** name categories by an index-reading tickFormatter only where ticks are known ([#1923](https://github.com/xability/maidr/issues/1923)) ([8a60fe4](https://github.com/xability/maidr/commit/8a60fe49d72c615e180249056f87905c4ce2134d)), closes [#1921](https://github.com/xability/maidr/issues/1921)
* **recharts:** number tick formatter calls among the rows that are not missing ([#1918](https://github.com/xability/maidr/issues/1918)) ([50ebc41](https://github.com/xability/maidr/commit/50ebc4109db073c8aa455230a01409f1f1345cc5)), closes [#1917](https://github.com/xability/maidr/issues/1917)
* **recharts:** read a chart whose data has a missing row ([#1907](https://github.com/xability/maidr/issues/1907)) ([ca00c01](https://github.com/xability/maidr/commit/ca00c0110bbd7b0893123c5f531986af198602b8)), closes [#1754](https://github.com/xability/maidr/issues/1754)
* **tactile:** render volume bars at their own vertical scale ([#1882](https://github.com/xability/maidr/issues/1882)) ([f9ea2c7](https://github.com/xability/maidr/commit/f9ea2c7d36eb6e6271780b197c1b31b0db522bc4))
* **tactile:** show Gantt outlines immediately and keep empty lanes ([#1884](https://github.com/xability/maidr/issues/1884)) ([a9ea07e](https://github.com/xability/maidr/commit/a9ea07e3c736dae9e46526ada4dd6f1ab8d80c9f))
* **vegalite:** warn when dates without a time are drawn on the day before ([#1893](https://github.com/xability/maidr/issues/1893)) ([31517c9](https://github.com/xability/maidr/commit/31517c91d31d3f3283cdc3d20ed7cf94dec01197)), closes [#1751](https://github.com/xability/maidr/issues/1751)


### Features

* **grammar:** let a layer say its empty points draw no mark ([#1933](https://github.com/xability/maidr/issues/1933)) ([1d66334](https://github.com/xability/maidr/commit/1d663341b3813915790b53dfacea9f60115e5cd0)), closes [#1916](https://github.com/xability/maidr/issues/1916)

# [5.0.0](https://github.com/xability/maidr/compare/v4.18.1...v5.0.0) (2026-12-07)


### Bug Fixes

* **adapters:** read the time of day on Observable Plot and Chart.js date axes ([#1726](https://github.com/xability/maidr/issues/1726)) ([da66cae](https://github.com/xability/maidr/commit/da66caee4e489bcf78927d61904e6aad171f9a65))
* **amcharts:** read a date axis in dates, in the zone the root draws ([#1806](https://github.com/xability/maidr/issues/1806)) ([80cb012](https://github.com/xability/maidr/commit/80cb0120edd03781416e13aa82209e549f1c210a)), closes [#1779](https://github.com/xability/maidr/issues/1779)
* **anychart:** read a date-time scale in dates, in the zone the chart draws ([#1807](https://github.com/xability/maidr/issues/1807)) ([1e7f3e4](https://github.com/xability/maidr/commit/1e7f3e49ee2e1ba00f823a5964a025593a1e02a2)), closes [#1780](https://github.com/xability/maidr/issues/1780)
* **anychart:** read a heat map on a turned scale the way it is drawn ([#1858](https://github.com/xability/maidr/issues/1858)) ([b2061f8](https://github.com/xability/maidr/commit/b2061f85e9d2ea5b403f9c47f746329b62e675c7))
* **boxen:** measure the pointer on all of a distribution's listed boxes ([#1793](https://github.com/xability/maidr/issues/1793)) ([03ae88b](https://github.com/xability/maidr/commit/03ae88b7fe2b6d25d07f411afce4e10accc33b3d))
* **boxen:** outline each rung in Firefox, where a box's page rect takes in its stroke ([#1734](https://github.com/xability/maidr/issues/1734)) ([dfbbf7d](https://github.com/xability/maidr/commit/dfbbf7dc641a852b962cba19ab444862582d2ed3)), closes [#1691](https://github.com/xability/maidr/issues/1691)
* **box:** record box and violin box copies so their outlines follow the marks ([#1871](https://github.com/xability/maidr/issues/1871)) ([f8228f4](https://github.com/xability/maidr/commit/f8228f41c8dc50dc6c82d80d22f6ab6fcb63c0ae)), closes [#1870](https://github.com/xability/maidr/issues/1870)
* **candlestick:** resolve every selector before inserting any highlight copy ([#1865](https://github.com/xability/maidr/issues/1865)) ([537d670](https://github.com/xability/maidr/commit/537d6708603d637e2514b6c9ea3ebf3071288d6c)), closes [#749](https://github.com/xability/maidr/issues/749) [#1004](https://github.com/xability/maidr/issues/1004)
* **candlestick:** write the period covered as the axis writes a period ([#1819](https://github.com/xability/maidr/issues/1819)) ([05c11eb](https://github.com/xability/maidr/commit/05c11eb4dd52ff236b27fcffd10824fdfb4c57fc)), closes [#1818](https://github.com/xability/maidr/issues/1818)
* **chartjs:** order a matrix chart on number scales by value ([#1857](https://github.com/xability/maidr/issues/1857)) ([633298b](https://github.com/xability/maidr/commit/633298b4a0a246d79c0c2af263060cf51ca5dce2))
* **chartjs:** read a candle whose x is a date object at its instant ([#1846](https://github.com/xability/maidr/issues/1846)) ([a9932ac](https://github.com/xability/maidr/commit/a9932ac041e5f24fcbd44099954e414d5929f113))
* **chartjs:** read a scatter's time scale as dates ([#1738](https://github.com/xability/maidr/issues/1738)) ([52c6ef0](https://github.com/xability/maidr/commit/52c6ef0e2e19c2a881db77d5648a15cd6f7feb6e))
* **chartjs:** read a time scale in the zone its date adapter draws in ([#1731](https://github.com/xability/maidr/issues/1731)) ([b970d02](https://github.com/xability/maidr/commit/b970d02854691145111a2cbb8cdf103294cbfd55))
* **chartjs:** read the time of day of a financial chart's candles ([#1839](https://github.com/xability/maidr/issues/1839)) ([cc401db](https://github.com/xability/maidr/commit/cc401db799da169fa71acc2eb90f4c85b4740f67)), closes [#1827](https://github.com/xability/maidr/issues/1827)
* **core:** name a category drawn as a row a row on P ([#1798](https://github.com/xability/maidr/issues/1798)) ([43e65bb](https://github.com/xability/maidr/commit/43e65bb413a6dab51a3c2e05aecf5c6e4b372378))
* **core:** say on P where a polar area's wedge is on the dial ([#1790](https://github.com/xability/maidr/issues/1790)) ([f01767c](https://github.com/xability/maidr/commit/f01767ca6f652d172b4e162a9219244bdec90153))
* **core:** walk every bar of a stacked or dodged series holding its extreme ([#1794](https://github.com/xability/maidr/issues/1794)) ([d4ea347](https://github.com/xability/maidr/commit/d4ea347fa6ef085ebe7c528dca13b7e2d5749cda))
* **d3:** name the parts of a violin's box overlay for each stop ([#1861](https://github.com/xability/maidr/issues/1861)) ([634e9c0](https://github.com/xability/maidr/commit/634e9c0509fa265f5dc97a6a603653aec16f6a80))
* **d3:** outline a violin's density samples where its path draws them ([#1867](https://github.com/xability/maidr/issues/1867)) ([515389a](https://github.com/xability/maidr/commit/515389a690d8e0ed5ad23e75203bb45d60426495))
* **d3:** read a gantt's date ends as dates and its length as time ([#1838](https://github.com/xability/maidr/issues/1838)) ([0212554](https://github.com/xability/maidr/commit/02125547b27daf1a4d5269de0cfb94ef5f846d51)), closes [#1825](https://github.com/xability/maidr/issues/1825) [#1826](https://github.com/xability/maidr/issues/1826)
* **d3:** read a gantt's length between dates as a span of time ([#1816](https://github.com/xability/maidr/issues/1816)) ([8573386](https://github.com/xability/maidr/commit/857338645cdc997c4a3bd31caaece46d9c50d811)), closes [#1815](https://github.com/xability/maidr/issues/1815)
* **d3:** read a heatmap's rows and columns in the order they are drawn ([#1860](https://github.com/xability/maidr/issues/1860)) ([893fe4d](https://github.com/xability/maidr/commit/893fe4db841b89d588fda0f197593786366b0c4f))
* **d3:** read Date positions as the dates a time scale draws ([#1800](https://github.com/xability/maidr/issues/1800)) ([c5dab67](https://github.com/xability/maidr/commit/c5dab672cb89cd803e30750c89f73b8053d28c66))
* **echarts:** read a heatmap on an inverse axis the way it is drawn ([#1856](https://github.com/xability/maidr/issues/1856)) ([c71ed1b](https://github.com/xability/maidr/commit/c71ed1bd0daa40fa61cecc21066a41eccbdb10b8))
* **format:** leave a string that only starts with a number unformatted ([#1728](https://github.com/xability/maidr/issues/1728)) ([a371478](https://github.com/xability/maidr/commit/a371478335ae30a24474f2a62cf94554f0e89d9b)), closes [#930](https://github.com/xability/maidr/issues/930)
* **format:** write default numbers with the separators of the reader's language ([#1876](https://github.com/xability/maidr/issues/1876)) ([f8074b1](https://github.com/xability/maidr/commit/f8074b163ca34766a8a4f205079fd3e3c3fd115f)), closes [#1874](https://github.com/xability/maidr/issues/1874)
* **frappe:** name a percentage chart's bands and bar as a pie names them ([#1822](https://github.com/xability/maidr/issues/1822)) ([27d98d8](https://github.com/xability/maidr/commit/27d98d80b65e5ca0a8c23a85c8526c8a768e8d5a)), closes [#1821](https://github.com/xability/maidr/issues/1821)
* **frappe:** read Date labels as the dates frappe draws ([#1786](https://github.com/xability/maidr/issues/1786)) ([2611b4b](https://github.com/xability/maidr/commit/2611b4bb2f472b63440bbaf4dffd194f83161d77))
* **gantt:** read a length given in milliseconds as a span of time ([#1737](https://github.com/xability/maidr/issues/1737)) ([cc84ef5](https://github.com/xability/maidr/commit/cc84ef5986638a641294166238fea0066973eb8e))
* **highcharts:** read a datetime axis in dates, in the zone the chart draws ([#1804](https://github.com/xability/maidr/issues/1804)) ([e6d562c](https://github.com/xability/maidr/commit/e6d562c7d7877b839879d06547afe7b27571e1e4)), closes [#1778](https://github.com/xability/maidr/issues/1778)
* **highcharts:** read a heatmap on an inverted chart along the axes it draws ([#1859](https://github.com/xability/maidr/issues/1859)) ([7efda86](https://github.com/xability/maidr/commit/7efda860e477f689073b7d0d4513fe61bdd4c8b9))
* **highlight:** move the outline with a mark the chart is still animating ([#1840](https://github.com/xability/maidr/issues/1840)) ([dfa34c3](https://github.com/xability/maidr/commit/dfa34c3dc098c019f54b4bf6213a09a960d587b1)), closes [#1809](https://github.com/xability/maidr/issues/1809)
* **keybinding:** act on a key pressed before the focus-in has built the controller ([#1851](https://github.com/xability/maidr/issues/1851)) ([6fa5041](https://github.com/xability/maidr/commit/6fa50416b6adb00dd1204d1f40bdc5a9c3b3476e)), closes [#1850](https://github.com/xability/maidr/issues/1850)
* **lightweight-charts:** read times with the chart's own timeFormatter ([#1791](https://github.com/xability/maidr/issues/1791)) ([a921543](https://github.com/xability/maidr/commit/a921543604eddeac3b10ac0b34c94d5cab404f85)), closes [#1783](https://github.com/xability/maidr/issues/1783)
* **line:** leave a marker template in defs out of a line's marks ([#1866](https://github.com/xability/maidr/issues/1866)) ([3b9e73e](https://github.com/xability/maidr/commit/3b9e73ea4d79ee8b8463542246e5583d025f228a))
* **mui-x-charts:** read a heatmap's date labels in the zone they are drawn in ([#1787](https://github.com/xability/maidr/issues/1787)) ([53fe202](https://github.com/xability/maidr/commit/53fe202b97fbfb4ef37d21e01fca917ac90d0456)), closes [#1755](https://github.com/xability/maidr/issues/1755)
* **mui-x-charts:** read an axis of dates in the zone it is drawn in ([#1739](https://github.com/xability/maidr/issues/1739)) ([f36947d](https://github.com/xability/maidr/commit/f36947d757e9700f9f4125eba5904b45bf56d04e))
* **navigation:** step from the entered subplot on the first arrow key after escape ([#1835](https://github.com/xability/maidr/issues/1835)) ([5bc33ae](https://github.com/xability/maidr/commit/5bc33ae53d379a443b8bd8dc6cfefbde9f647a44)), closes [#1824](https://github.com/xability/maidr/issues/1824)
* **nivo:** read a line on a time scale in the zone the scale draws it in ([#1744](https://github.com/xability/maidr/issues/1744)) ([68de912](https://github.com/xability/maidr/commit/68de912bf6154952a38fa3a8c16aaa7a7d45c74a))
* **plotly:** read an auto-detected chart again after plotly redraws it ([#1792](https://github.com/xability/maidr/issues/1792)) ([436c0cf](https://github.com/xability/maidr/commit/436c0cf33d5c32614be2e291135932c339e297db)), closes [#1756](https://github.com/xability/maidr/issues/1756)
* **plotly:** read Date objects and a timeline's dates as the axis draws them ([#1740](https://github.com/xability/maidr/issues/1740)) ([5e7c2a1](https://github.com/xability/maidr/commit/5e7c2a17b9427e24a18a9cffdf084d58ae6a97b8))
* **recharts:** leave out the boxen boxes a flat segment moves ([#1848](https://github.com/xability/maidr/issues/1848)) ([2f13cb6](https://github.com/xability/maidr/commit/2f13cb69430c6cf3a02bb19d9877e205a8e7cd85)), closes [#1847](https://github.com/xability/maidr/issues/1847)
* **uplot:** keep a daily series reading dates across the start of daylight saving time ([#1727](https://github.com/xability/maidr/issues/1727)) ([49e3ee7](https://github.com/xability/maidr/commit/49e3ee75e0413090177b33f85dd0f15f86391f6c))
* **vegalite:** apply a spec's filters to its rows without a view ([#1868](https://github.com/xability/maidr/issues/1868)) ([9328b75](https://github.com/xability/maidr/commit/9328b75681350626ac0808cc96c4aa73035dfe6a))
* **vegalite:** give a facet converted without a view no selectors ([#1844](https://github.com/xability/maidr/issues/1844)) ([5831b6d](https://github.com/xability/maidr/commit/5831b6d6e141ed3a98a6ddea541bc3f8fa353e4c))
* **vegalite:** keep a binned heatmap bin with no rows on its axis ([#1836](https://github.com/xability/maidr/issues/1836)) ([13c95bb](https://github.com/xability/maidr/commit/13c95bbcc3d137e60145916c2a2c3ce8da1ec9e3))
* **vegalite:** leave a composite mark out of a facet panel it draws nothing in ([#1812](https://github.com/xability/maidr/issues/1812)) ([8008482](https://github.com/xability/maidr/commit/8008482dd26ad3064b21df3bec06ddd6ca11cd93))
* **vegalite:** leave out a layer reading a transformed field without a view ([#1862](https://github.com/xability/maidr/issues/1862)) ([5f998c4](https://github.com/xability/maidr/commit/5f998c492c038ef1a31b2a8d17e10bdc67062473))
* **vegalite:** leave out layers a filter leaves nothing to draw ([#1811](https://github.com/xability/maidr/issues/1811)) ([22e24c2](https://github.com/xability/maidr/commit/22e24c21cf9ada4809a8ebab707e8624c6f9687b))
* **vegalite:** list a facet's panels as drawn and pair each with its cell by value ([#1853](https://github.com/xability/maidr/issues/1853)) ([99397b6](https://github.com/xability/maidr/commit/99397b6cfe0bb4953d18d3750ed0e9650bb73dde))
* **vegalite:** name a facet panel over a date by its date ([#1864](https://github.com/xability/maidr/issues/1864)) ([da32a07](https://github.com/xability/maidr/commit/da32a0730e218f2008d8e72433f1d63c04dccd46))
* **vegalite:** name the bins of a heatmap's binned axis ([#1802](https://github.com/xability/maidr/issues/1802)) ([0e6e378](https://github.com/xability/maidr/commit/0e6e37843821ab2f3db1128bcd80bdc3c9730427)), closes [#1814](https://github.com/xability/maidr/issues/1814) [#1749](https://github.com/xability/maidr/issues/1749)
* **vegalite:** outline a pointed line in a named repeat ([#1810](https://github.com/xability/maidr/issues/1810)) ([6018160](https://github.com/xability/maidr/commit/60181602909d1a73d3103a0348c76fb745495fd2))
* **vegalite:** outline the colour groups of a spec converted without a view ([#1813](https://github.com/xability/maidr/issues/1813)) ([4dca007](https://github.com/xability/maidr/commit/4dca007434e41047a7462ca0cc0a855ee67dfe9e))
* **vegalite:** outline the drawn cells of a heatmap with empty cells ([#1795](https://github.com/xability/maidr/issues/1795)) ([e72fb36](https://github.com/xability/maidr/commit/e72fb36dca668746c9689cfea9d62c5b68131ade)), closes [#1750](https://github.com/xability/maidr/issues/1750)
* **vegalite:** read a channel with a time unit from the unit's column ([#1748](https://github.com/xability/maidr/issues/1748)) ([73b9167](https://github.com/xability/maidr/commit/73b91676aa31fa2c47d609030606403c12ec8cd0))
* **vegalite:** read a chart again after its view draws other rows ([#1842](https://github.com/xability/maidr/issues/1842)) ([8006ffc](https://github.com/xability/maidr/commit/8006ffcc50423b4024e125731e232df3e94f0853))
* **vegalite:** read a concat child's inherited data without a view ([#1843](https://github.com/xability/maidr/issues/1843)) ([f8b78c8](https://github.com/xability/maidr/commit/f8b78c87fe4868a3189cbbea00e93b4b222bde4d))
* **vegalite:** read a heatmap whose colour is an aggregate ([#1747](https://github.com/xability/maidr/issues/1747)) ([a83036a](https://github.com/xability/maidr/commit/a83036a0d61e9b94e24372326d08d329ef31222d))
* **vegalite:** read a layered spec with a row or column channel as one chart ([#1801](https://github.com/xability/maidr/issues/1801)) ([dc1799b](https://github.com/xability/maidr/commit/dc1799b96c289ff5aad6f2d9bff63307b08959e5))
* **vegalite:** read a repeat inside a concat ([#1797](https://github.com/xability/maidr/issues/1797)) ([9fb45ab](https://github.com/xability/maidr/commit/9fb45ab46e1eb108a5751547cf75549fc552b36e))
* **vegalite:** read a spec's iso dates without a view as vega parses them ([#1803](https://github.com/xability/maidr/issues/1803)) ([f2d85fb](https://github.com/xability/maidr/commit/f2d85fb9cc7e2c77894e80a268e65ee49d53f382))
* **vegalite:** read a temporal channel in dates ([#1746](https://github.com/xability/maidr/issues/1746)) ([de675f0](https://github.com/xability/maidr/commit/de675f0ad482f4cda3062f6f5143630f047c1b23))
* **vegalite:** read an errorband's bounds in a facet panel and give it no selector ([#1841](https://github.com/xability/maidr/issues/1841)) ([80a5730](https://github.com/xability/maidr/commit/80a57300af2a6d20972450861fcfd9e6bfabde56))
* **victory:** read an axis of dates as dates ([#1741](https://github.com/xability/maidr/issues/1741)) ([0fd7577](https://github.com/xability/maidr/commit/0fd757704a14983075bb0fa044fc68bf56ef1542))


### chore

* relicense under MIT ([#1667](https://github.com/xability/maidr/issues/1667)) ([0c76bbb](https://github.com/xability/maidr/commit/0c76bbb70728a50900bcad312245bc99b676ae8d))


### Features

* **audio:** play a short cue when a click or tap activates the chart ([#1745](https://github.com/xability/maidr/issues/1745)) ([94e5f98](https://github.com/xability/maidr/commit/94e5f9860d75e556a30fb9767a4847746a32d73d))
* **recharts:** name a category by what the axis's tickFormatter prints ([#1799](https://github.com/xability/maidr/issues/1799)) ([c4fe4f3](https://github.com/xability/maidr/commit/c4fe4f320b18c72e9dc8bd92b2132743cbbc0cb0))
* **recharts:** outline a boxen outlier's own point, not the middle box ([#1808](https://github.com/xability/maidr/issues/1808)) ([308e497](https://github.com/xability/maidr/commit/308e497de2c910cb9bc93138f973d0305c55605a))
* **recharts:** read a time series in dates ([#1742](https://github.com/xability/maidr/issues/1742)) ([ebde8dc](https://github.com/xability/maidr/commit/ebde8dc23dadfe32829f77fbefaf223228ef23ee))
* **tactile:** connect the tactile display from the chart with ctrl+d ([#1733](https://github.com/xability/maidr/issues/1733)) ([be07b1d](https://github.com/xability/maidr/commit/be07b1dbd7faae4b3142f860c2c27ff1a6958afc))
* **tactile:** pin DotPad SDK 3.0.5 and point its braille engine at its files ([#1668](https://github.com/xability/maidr/issues/1668)) ([b32cf41](https://github.com/xability/maidr/commit/b32cf41e9c6e1e7ae78d90dbc29583ed160700c7)), closes [#1486](https://github.com/xability/maidr/issues/1486)
* **uplot:** read a time axis in the zone the chart draws it in ([#1730](https://github.com/xability/maidr/issues/1730)) ([f79e3a8](https://github.com/xability/maidr/commit/f79e3a849dbefdf15cedd8484d7883d7ade7fd36))
* **violin:** outline a violin box's quartiles from q1 and q3 selectors ([#1796](https://github.com/xability/maidr/issues/1796)) ([7ed93df](https://github.com/xability/maidr/commit/7ed93df926caa6ae11c31347c160c647e623c904)), closes [xability/py-maidr#978](https://github.com/xability/py-maidr/issues/978)
* word stacked histogram and 2D histogram bins from numeric edges ([#1873](https://github.com/xability/maidr/issues/1873)) ([c4d5147](https://github.com/xability/maidr/commit/c4d5147b7819c28cf9da25c1e44bf97527f62ef0)), closes [#1872](https://github.com/xability/maidr/issues/1872)


### BREAKING CHANGES

* maidr is now licensed under the MIT License instead of GPL-3.0-or-later.

## [4.18.1](https://github.com/xability/maidr/compare/v4.18.0...v4.18.1) (2026-11-23)


### Bug Fixes

* **format:** read a date written without a time of day as that day in every zone ([#1722](https://github.com/xability/maidr/issues/1722)) ([e9a8405](https://github.com/xability/maidr/commit/e9a84052376a24b7782167aef098772b778b6ecb))
* **model:** keep the place between a line and a scatter over one time column ([#1720](https://github.com/xability/maidr/issues/1720)) ([b683e93](https://github.com/xability/maidr/commit/b683e9332325f768c853d787da324b67c656720e)), closes [xability/r-maidr#447](https://github.com/xability/r-maidr/issues/447) [#1717](https://github.com/xability/maidr/issues/1717)
* **model:** move along a sideways area with Up and Down ([#1721](https://github.com/xability/maidr/issues/1721)) ([9953816](https://github.com/xability/maidr/commit/99538167e35e9687ea2d5642451e5bf1816fb625)), closes [#1688](https://github.com/xability/maidr/issues/1688) [#1711](https://github.com/xability/maidr/issues/1711)
* **observable:** read a utc scale's dates in UTC ([#1723](https://github.com/xability/maidr/issues/1723)) ([02d5dbd](https://github.com/xability/maidr/commit/02d5dbd5bc0cc6d616e5b987cd4cefbc47347002))
* **scatter:** state the described ranges and split in each axis's format ([#1719](https://github.com/xability/maidr/issues/1719)) ([9804a85](https://github.com/xability/maidr/commit/9804a859f55852e48589de60d874edcb3447e08b)), closes [xability/r-maidr#447](https://github.com/xability/r-maidr/issues/447) [#1696](https://github.com/xability/maidr/issues/1696) [#1716](https://github.com/xability/maidr/issues/1716)

# [4.18.0](https://github.com/xability/maidr/compare/v4.17.0...v4.18.0) (2026-11-16)


### Bug Fixes

* **adapters:** move between AnyChart and Highcharts funnel and pyramid stages with Up and Down ([#1713](https://github.com/xability/maidr/issues/1713)) ([71bf48f](https://github.com/xability/maidr/commit/71bf48fcc72cd1d18c40a54c9d6d541de91927ca))
* **anychart:** follow a legend click, and every other redraw, while the reader is in the chart ([#1693](https://github.com/xability/maidr/issues/1693)) ([62c03b5](https://github.com/xability/maidr/commit/62c03b5be55e3dc8d9c097bc223fe72c99c2dc3b)), closes [#1577](https://github.com/xability/maidr/issues/1577)
* **anychart:** outline each of two tag cloud terms that differ only in case ([#1689](https://github.com/xability/maidr/issues/1689)) ([5569772](https://github.com/xability/maidr/commit/5569772c233ed241447d0539639ccdf70c99a7f4))
* **boxen:** outline the box each stop is read off ([#1682](https://github.com/xability/maidr/issues/1682)) ([27fea25](https://github.com/xability/maidr/commit/27fea2570dcc2c7b723dd8f02cbb4790ef2ec7cd))
* **command:** say why [ has no minimum to go to on a ROC or PR curve ([#1683](https://github.com/xability/maidr/issues/1683)) ([34482bd](https://github.com/xability/maidr/commit/34482bd3262c662f340ee491927857f757ad303e))
* **error-bar:** outline the cap of the bound being read ([#1697](https://github.com/xability/maidr/issues/1697)) ([2e9cf27](https://github.com/xability/maidr/commit/2e9cf27e583884a067dd25e895a275b3be94ab32))
* **format:** read a histogram's bin edges with the decimals that tell them apart ([#1677](https://github.com/xability/maidr/issues/1677)) ([7d5a6ea](https://github.com/xability/maidr/commit/7d5a6eabd1e8958ca434065bf5fa6973fc85c3b7))
* **gantt:** read a schedule's unit of time in the reader's language ([#1699](https://github.com/xability/maidr/issues/1699)) ([38c778f](https://github.com/xability/maidr/commit/38c778f42f7e8f5292d2c5878c0533190f0b6697))
* **highcharts:** read a timeline's events by their own text ([#1676](https://github.com/xability/maidr/issues/1676)) ([61361c3](https://github.com/xability/maidr/commit/61361c377ab7ce4f49b1e696f3b92a99d80603e2))
* **lightweight-charts:** outline the pane the lobby is on ([#1703](https://github.com/xability/maidr/issues/1703)) ([00c7877](https://github.com/xability/maidr/commit/00c7877f68d3e6171bf0283f4a571ccf37a0e698))
* **lobby:** number subplots from the top when nothing can be measured ([#1702](https://github.com/xability/maidr/issues/1702)) ([5985dff](https://github.com/xability/maidr/commit/5985dfffe6dbbac1c19d4ca3a9b18d37266a65a7))
* **model:** head a heatmap's table columns through the x format ([#1705](https://github.com/xability/maidr/issues/1705)) ([20b7f31](https://github.com/xability/maidr/commit/20b7f314c74ad0d96f1981e0f3034a447006267a))
* **model:** move between a horizontal chart's categories with Up and Down ([#1688](https://github.com/xability/maidr/issues/1688)) ([cf14e0b](https://github.com/xability/maidr/commit/cf14e0bc892d82c0a0d3febe149f15ed162c1112)), closes [#1482](https://github.com/xability/maidr/issues/1482)
* **model:** name a heatmap cell through its axes' formats everywhere ([#1700](https://github.com/xability/maidr/issues/1700)) ([aa152ad](https://github.com/xability/maidr/commit/aa152ad53cd68accfdb837a29d53c9ed8f25b4ba))
* **model:** name a series in the go to dialog as each move announces it ([#1701](https://github.com/xability/maidr/issues/1701)) ([f398bfa](https://github.com/xability/maidr/commit/f398bfa1ce0d8650fe1caa63a86afc9445901618))
* **model:** outline each end of a dumbbell on its own ([#1685](https://github.com/xability/maidr/issues/1685)) ([187052e](https://github.com/xability/maidr/commit/187052ebd86b525774b263c7571a27e0a9cfcfba))
* **model:** pair Candlestick.getStateAt's section with its own row ([#1679](https://github.com/xability/maidr/issues/1679)) ([a383d0b](https://github.com/xability/maidr/commit/a383d0b216147bb90da3e9adc0317841eb934d44))
* **model:** read [ and ] values a billionth of the range apart as one ([#1684](https://github.com/xability/maidr/issues/1684)) ([6951066](https://github.com/xability/maidr/commit/6951066a49f89729430d5a80ac8090c55ff86c88))
* **model:** read a heatmap's described range through its z format ([#1696](https://github.com/xability/maidr/issues/1696)) ([4af6514](https://github.com/xability/maidr/commit/4af6514529e6a7e9afab0c6afb9ff57d9cc05e5b))
* **model:** read a scatter's z only where every point read has one ([#1680](https://github.com/xability/maidr/issues/1680)) ([a5dd7d9](https://github.com/xability/maidr/commit/a5dd7d9b249a7e713c162e5a4982339086a5bca2))
* **model:** read a staircase plotly draws vhv at its samples ([#1692](https://github.com/xability/maidr/issues/1692)) ([f772f32](https://github.com/xability/maidr/commit/f772f32034d743500dcb4a72dc31f2a351bb581e)), closes [#1636](https://github.com/xability/maidr/issues/1636) [#1661](https://github.com/xability/maidr/issues/1661)
* **plotly:** keep the highlight's copies out of the groups plotly redraws ([#1694](https://github.com/xability/maidr/issues/1694)) ([8185d90](https://github.com/xability/maidr/commit/8185d9008544ca85063700cec27dfbca800e9e0f))
* **radar:** walk a polar area clockwise from where its wedges are drawn ([#1675](https://github.com/xability/maidr/issues/1675)) ([90f472a](https://github.com/xability/maidr/commit/90f472aaadf02b0efffceee92986451a862b2c7f))
* **recharts:** outline a forest plot's interval, its caps at the bounds ([#1698](https://github.com/xability/maidr/issues/1698)) ([1b08ab8](https://github.com/xability/maidr/commit/1b08ab82442de3852d2a88d9d1a67e46b652cc74))
* **recharts:** read the category axis a chart's series are drawn on ([#1678](https://github.com/xability/maidr/issues/1678)) ([738e343](https://github.com/xability/maidr/commit/738e343e8ecc59a126047a345d8db6c25e680cef))
* **vegalite:** name every compiled view as vega-lite does ([#1715](https://github.com/xability/maidr/issues/1715)) ([6e1a140](https://github.com/xability/maidr/commit/6e1a14076251e1df4264e24da544f4e553b3463d))
* **vegalite:** pair a layered spec's layers wherever it sits ([#1708](https://github.com/xability/maidr/issues/1708)) ([8f670fa](https://github.com/xability/maidr/commit/8f670fadba1b8e0ae8c208f69b9d6a5fd80f3e04))
* **vegalite:** read a colour-grouped scatter as a layer per group ([#1704](https://github.com/xability/maidr/issues/1704)) ([306e741](https://github.com/xability/maidr/commit/306e741e1ccdf4d3ba3a3c0988db60d829d28c75))
* **vegalite:** read a facet's layers from the marks each panel draws ([#1714](https://github.com/xability/maidr/issues/1714)) ([c832aa8](https://github.com/xability/maidr/commit/c832aa878ee55ac3cee2be1c4ecbb4c2d69c18cc))
* **vegalite:** read a nested layer inside a concat, facet or repeat ([#1706](https://github.com/xability/maidr/issues/1706)) ([08f87af](https://github.com/xability/maidr/commit/08f87af13929a38481ba2e4400730b02889f6b52))
* **vegalite:** read a scatter in the order its marks are drawn ([#1712](https://github.com/xability/maidr/issues/1712)) ([28485fa](https://github.com/xability/maidr/commit/28485fad4da07eb14747e8c03eb570422a78945a))
* **vegalite:** read the transforms above a composite child's layers ([#1687](https://github.com/xability/maidr/issues/1687)) ([cce3ebd](https://github.com/xability/maidr/commit/cce3ebdd9a352e1b3a6d91e51d1382a4ea6f755e))
* **victory:** declare where a polar area's wedges are drawn ([#1686](https://github.com/xability/maidr/issues/1686)) ([df6a312](https://github.com/xability/maidr/commit/df6a31210e35c4ec99c8be6a98c1c57392df8bd9)), closes [#1675](https://github.com/xability/maidr/issues/1675)
* **victory:** keep Up and Down in the category on a stack whose series miss one ([#1690](https://github.com/xability/maidr/issues/1690)) ([f0a356b](https://github.com/xability/maidr/commit/f0a356b7a4c3b215bd108bb7f6e392fd4e5249b9))
* **victory:** outline a stack's series on their own bars beside a child with no points ([#1707](https://github.com/xability/maidr/issues/1707)) ([07a4133](https://github.com/xability/maidr/commit/07a4133e89ca5524ac58ba485e1df70be3aac58d))
* **victory:** outline each segment of a stack whose series miss a category ([#1674](https://github.com/xability/maidr/issues/1674)) ([fb46597](https://github.com/xability/maidr/commit/fb4659731cda6bcef5e3ed44eb6490f292c896a6))


### Features

* **boxen:** walk each outlier as a stop of its own ([#1691](https://github.com/xability/maidr/issues/1691)) ([a051f0d](https://github.com/xability/maidr/commit/a051f0df2a4909d9123d1e08ad21b96be3a75abf))
* **grammar:** let an axis format say what unit of time its values count ([#1695](https://github.com/xability/maidr/issues/1695)) ([b5d2f26](https://github.com/xability/maidr/commit/b5d2f26c8a5d77739ab008bbaa4afc19107497d6))
* **recharts:** outline each boxen stop on the box it is read off ([#1709](https://github.com/xability/maidr/issues/1709)) ([43ee9cb](https://github.com/xability/maidr/commit/43ee9cb1dd60a27924ea1f729e3dbbcd8dfa0f6d))

# [4.17.0](https://github.com/xability/maidr/compare/v4.16.0...v4.17.0) (2026-11-09)


### Bug Fixes

* **amcharts:** count a gantt's days on the calendar of the zone it draws in ([#1660](https://github.com/xability/maidr/issues/1660)) ([90433c8](https://github.com/xability/maidr/commit/90433c83c737dc312badb643ec6b818d85292b9b))
* **amcharts:** keep the highlight through MAIDR's own dialogs ([#1644](https://github.com/xability/maidr/issues/1644)) ([5a385de](https://github.com/xability/maidr/commit/5a385dec4bb1f8b9398e649a33703457d2c1bd43)), closes [#1583](https://github.com/xability/maidr/issues/1583)
* **amcharts:** name no group on the points of a chart drawing one line ([#1643](https://github.com/xability/maidr/issues/1643)) ([c362e64](https://github.com/xability/maidr/commit/c362e6486e0d054c4b66adde40825d56924aa4b3))
* **amcharts:** outline a dumbbell's or a lollipop's dots as well as its stem ([#1638](https://github.com/xability/maidr/issues/1638)) ([fa3726f](https://github.com/xability/maidr/commit/fa3726f8d960ce18dbe1dd7e8a2aa7181df8aece))
* **amcharts:** outline a gauge's needle by the box amCharts reports for it ([#1631](https://github.com/xability/maidr/issues/1631)) ([0416e10](https://github.com/xability/maidr/commit/0416e1092d330efd3da73985cb20799bea4c8335))
* **amcharts:** outline map regions, network lines and wedges as drawn ([#1630](https://github.com/xability/maidr/issues/1630)) ([3931fff](https://github.com/xability/maidr/commit/3931fff1532fd2b572863eb6ab0f5872b92ab009))
* **amcharts:** read a gantt's date axis as the dates it draws ([#1653](https://github.com/xability/maidr/issues/1653)) ([0e69750](https://github.com/xability/maidr/commit/0e69750b40154983114cd0b562d91c56e09dbe5b))
* **amcharts:** read a network's root as the node amCharts draws ([#1615](https://github.com/xability/maidr/issues/1615)) ([475fb13](https://github.com/xability/maidr/commit/475fb13877ef9514e77ec8a4b58f49771458a718))
* **amcharts:** read the axis titles amCharts 5 draws, and invent none ([#1640](https://github.com/xability/maidr/issues/1640)) ([51b7c2a](https://github.com/xability/maidr/commit/51b7c2a6829984732db43f385707e8687cb21e54))
* **amcharts:** say which end a gantt's first lane is drawn at ([#1655](https://github.com/xability/maidr/issues/1655)) ([c731c01](https://github.com/xability/maidr/commit/c731c0181413ee5e6470572f138d229730ce0e40))
* **anychart:** announce a gantt's dates in the zone the chart draws them in ([#1512](https://github.com/xability/maidr/issues/1512)) ([4b8a272](https://github.com/xability/maidr/commit/4b8a272a84fbb024d3d889e756d65066ce240c7c))
* **anychart:** keep a column's short bars out of a line's markers ([#1558](https://github.com/xability/maidr/issues/1558)) ([197d5da](https://github.com/xability/maidr/commit/197d5da47d357528a47b37f4ae2817c6741057ca))
* **anychart:** leave the volume out of a candlestick that records none ([#1510](https://github.com/xability/maidr/issues/1510)) ([58319eb](https://github.com/xability/maidr/commit/58319eb9eeebf0c7c89fc63583ac73760519c8f2))
* **anychart:** outline a box plot whisker shorter than two pixels ([#1504](https://github.com/xability/maidr/issues/1504)) ([44ae134](https://github.com/xability/maidr/commit/44ae1348e5a24ffb4a81dbe9bd8fa26ee2dca10f))
* **anychart:** outline a tag cloud term written with capitals ([#1556](https://github.com/xability/maidr/issues/1556)) ([a4bed27](https://github.com/xability/maidr/commit/a4bed27a0ddccd2388e0575c81740ecaf4313e53))
* **anychart:** outline each line and scatter series' own points ([#1555](https://github.com/xability/maidr/issues/1555)) ([d9ac6ef](https://github.com/xability/maidr/commit/d9ac6efef3a300f0b0524a48e977c88b01cea34f))
* **anychart:** outline each series' own markers on a multi-series line chart ([#1513](https://github.com/xability/maidr/issues/1513)) ([d08f188](https://github.com/xability/maidr/commit/d08f18875f4a8cd66cda4a3190e99e904263828e))
* **anychart:** outline funnel, waterfall, dumbbell, marimekko and word cloud marks ([#1501](https://github.com/xability/maidr/issues/1501)) ([ee7b600](https://github.com/xability/maidr/commit/ee7b600be81ef72e8f89951760e9f15b43704ec3))
* **anychart:** place each sankey node in the column the chart draws it in ([#1505](https://github.com/xability/maidr/issues/1505)) ([641026b](https://github.com/xability/maidr/commit/641026bdc60c00cc9e55e63b56ca04db6482b1e1))
* **anychart:** read a title only when the chart draws it ([#1503](https://github.com/xability/maidr/issues/1503)) ([d8846c8](https://github.com/xability/maidr/commit/d8846c8be688234f1198c4931c52329a96e43880))
* **anychart:** run only the heat map stamper on a heat map ([#1502](https://github.com/xability/maidr/issues/1502)) ([f1b8b48](https://github.com/xability/maidr/commit/f1b8b485103a3575608c7b9064ebd25a9221e95c))
* **anychart:** score sankey layers by the ribbons they hold themselves ([#1557](https://github.com/xability/maidr/issues/1557)) ([683561d](https://github.com/xability/maidr/commit/683561d0ccd25e9f860bc38097930ae93f16b875))
* **anychart:** stamp each series' own marks when a legend hides or shows it ([#1577](https://github.com/xability/maidr/issues/1577)) ([c835c15](https://github.com/xability/maidr/commit/c835c15341b1c9d8fbee7ecb7be119f009d99531))
* **anychart:** tell gantt task bars from the progress drawn inside them ([#1500](https://github.com/xability/maidr/issues/1500)) ([8f928b7](https://github.com/xability/maidr/commit/8f928b7eaa746c861bdaf5b72117a88975859dbf))
* **anychart:** walk a marimekko's tiles up the column as drawn ([#1511](https://github.com/xability/maidr/issues/1511)) ([81128fe](https://github.com/xability/maidr/commit/81128fe58e78de483abe6b1b13122f08b9bcd44d))
* **audio:** pan the chord at a point several lines share to where the point is ([#1465](https://github.com/xability/maidr/issues/1465)) ([2624ffd](https://github.com/xability/maidr/commit/2624ffd0a8df74987febc8bb65cc990878c6ed27))
* **audio:** play the null tone only for a zero magnitude ([#1523](https://github.com/xability/maidr/issues/1523)) ([75f1144](https://github.com/xability/maidr/commit/75f114466840ad70e74ca2bc8a6752c89da765f2))
* **audio:** sound each step once and where it sits, and braille grids and lanes as drawn ([#1450](https://github.com/xability/maidr/issues/1450)) ([4aecca8](https://github.com/xability/maidr/commit/4aecca81f37fde47107dbff13f453f6acee283d1))
* **box:** take a turned box's quartile edges from where they are drawn ([#1552](https://github.com/xability/maidr/issues/1552)) ([9d16005](https://github.com/xability/maidr/commit/9d16005de235bb5a9da7006f38e8a6022bd2e5b8))
* **braille:** grade a hexbin's cells by their counts ([#1524](https://github.com/xability/maidr/issues/1524)) ([5a0bb4e](https://github.com/xability/maidr/commit/5a0bb4ec656f7c85bff368b164fb3e8e53a424fd))
* **braille:** say where a scatter's braille is when B is pressed outside it ([#1607](https://github.com/xability/maidr/issues/1607)) ([177874b](https://github.com/xability/maidr/commit/177874b8d028ffa8ea89fff19daaee3e7fca582b))
* **build:** decode the card namespace so rolldown 1.2.15 cannot fold it back ([#1654](https://github.com/xability/maidr/issues/1654)) ([189539f](https://github.com/xability/maidr/commit/189539faf59f85af78a432042227407f4dbe6211))
* **bump:** move up and down the table the way it is drawn ([#1521](https://github.com/xability/maidr/issues/1521)) ([b169825](https://github.com/xability/maidr/commit/b1698254642b9d919799355ccd78697743df908e))
* **candlestick:** pitch prices from the lowest low to the highest high ([#1522](https://github.com/xability/maidr/issues/1522)) ([4eea903](https://github.com/xability/maidr/commit/4eea90397ffbf03182b1d572c051bd2d09f1b03b))
* **chartjs:** clear the highlight when focus leaves the chart ([#1518](https://github.com/xability/maidr/issues/1518)) ([9aaa27f](https://github.com/xability/maidr/commit/9aaa27fcec379ebf3bdc6eca6f4acafa5d119f2b))
* **chartjs:** copy the gauge's bands into plain objects so the gauge starts ([#1471](https://github.com/xability/maidr/issues/1471)) ([634190b](https://github.com/xability/maidr/commit/634190be20cb5ba5a9f0b6ac4fe3fc0c258b1715))
* **chartjs:** keep room below the canvas's box for MAIDR's text and braille fields ([#1542](https://github.com/xability/maidr/issues/1542)) ([03f16bf](https://github.com/xability/maidr/commit/03f16bfc3fa1c81f7acb34e47112a1d86b559593))
* **chartjs:** name a heatmap's cell value the way the chart does, not "Level" ([#1497](https://github.com/xability/maidr/issues/1497)) ([055e5db](https://github.com/xability/maidr/commit/055e5dbaa529a6f45ddcd277dde88c984e711d5b))
* **chartjs:** outline a box plot's box and whiskers, not a bar up to its median ([#1473](https://github.com/xability/maidr/issues/1473)) ([9f9f46c](https://github.com/xability/maidr/commit/9f9f46c6e903776126d54031d7777b05aeeee94a))
* **chartjs:** read a candle's date in the reader's time zone, as the chart draws it ([#1481](https://github.com/xability/maidr/issues/1481)) ([6e55c29](https://github.com/xability/maidr/commit/6e55c29811dedb0771e6a437c97608d3b3201333))
* **chartjs:** record no volume for a candlestick chart that draws none ([#1496](https://github.com/xability/maidr/issues/1496)) ([15269b0](https://github.com/xability/maidr/commit/15269b0e558ebab0a464d01593574e0eeaf26c18))
* clear the scheduled run's firefox failures ([#1460](https://github.com/xability/maidr/issues/1460)) ([4c8b0bf](https://github.com/xability/maidr/commit/4c8b0bf7ba814bf1e18ab915fe26268cdcf7f682)), closes [#1319](https://github.com/xability/maidr/issues/1319)
* **command:** name the best point a bracket key lands on ([#1594](https://github.com/xability/maidr/issues/1594)) ([984652a](https://github.com/xability/maidr/commit/984652a6d55f7e72f5bc2d6c7bfd8d8c7e79b14f))
* **command:** say there is no data here when the position key finds no point ([#1619](https://github.com/xability/maidr/issues/1619)) ([006a216](https://github.com/xability/maidr/commit/006a2165613fc44430ff1602f1b9e76578f93a6a)), closes [#1629](https://github.com/xability/maidr/issues/1629)
* **command:** say why [, ] and G refuse on layers with no extrema by design ([#1626](https://github.com/xability/maidr/issues/1626)) ([449b3cf](https://github.com/xability/maidr/commit/449b3cfd37c007122d229afdd80a519d3b091757))
* **command:** speak an answer the reader asks for before the first move ([#1629](https://github.com/xability/maidr/issues/1629)) ([171ecfd](https://github.com/xability/maidr/commit/171ecfdd5d01e14f9bd4066b87eeeeb678d8206d))
* **d3:** leave out the bin d3.bin closes at the end of its domain ([#1637](https://github.com/xability/maidr/issues/1637)) ([fa68094](https://github.com/xability/maidr/commit/fa680946b906c910b63e8ff8981b226848bb6b7a))
* **description:** list a subplot with no layers as empty, not unknown ([#1509](https://github.com/xability/maidr/issues/1509)) ([9f9601b](https://github.com/xability/maidr/commit/9f9601bcd220ea4c0242de664ebb160392da54a6))
* **diverging:** rank and braille bars by their length ([#1564](https://github.com/xability/maidr/issues/1564)) ([279ffcc](https://github.com/xability/maidr/commit/279ffcc8f20eba94a5c713e08ad1dc3ec7ca27fb))
* **dumbbell:** go to the largest and smallest value on ] and [ ([#1565](https://github.com/xability/maidr/issues/1565)) ([7a734e6](https://github.com/xability/maidr/commit/7a734e643dac6ddfe425b4a0fce9d88b6f5270b5))
* **examples:** list the 100% stacked bar example's channels bottom first ([#1494](https://github.com/xability/maidr/issues/1494)) ([e9be435](https://github.com/xability/maidr/commit/e9be4351a870a4d1262b00ad0b12b6e1520dbe84))
* **figure:** wrap MAIDR's text at the chart's width rather than widening its figure ([#1439](https://github.com/xability/maidr/issues/1439)) ([cdf38fb](https://github.com/xability/maidr/commit/cdf38fb3a771c6f3a4f09e67c5f1c1518c30e85b)), closes [#1438](https://github.com/xability/maidr/issues/1438)
* **flow:** say where a flow chart's jumps and main route end, and total a cycle by its flows ([#1566](https://github.com/xability/maidr/issues/1566)) ([e578923](https://github.com/xability/maidr/commit/e5789236bd901e4d0412965db654c019087f10cc))
* **frappe:** declare a pie's counterclockwise layout and start angle ([#1648](https://github.com/xability/maidr/issues/1648)) ([01011b5](https://github.com/xability/maidr/commit/01011b5738beaef3014ce0764d13d2b6f078f208))
* **gantt:** let a schedule drawn to a canvas say its first lane is at the top ([#1536](https://github.com/xability/maidr/issues/1536)) ([61488fd](https://github.com/xability/maidr/commit/61488fd1786e91fffec0eff08b9d9da2c4cccec0))
* **gauge:** read a gauge with no axis labels under its table's words ([#1537](https://github.com/xability/maidr/issues/1537)) ([dc2daa3](https://github.com/xability/maidr/commit/dc2daa3c7c89bd11da3cc199711a1578543c4f72))
* **graph:** end edge walks, name a network's asides, and refuse control jumps at their end ([#1454](https://github.com/xability/maidr/issues/1454)) ([0513008](https://github.com/xability/maidr/commit/0513008f9d6203da139581ec3958845b43f969ce))
* **heatmap:** count and walk each cell holding the extreme on [ and ] ([#1469](https://github.com/xability/maidr/issues/1469)) ([bf17971](https://github.com/xability/maidr/commit/bf17971dc807200a26456c6949dceb6e79d30d9d))
* **high-contrast:** keep maidr's dialogs, terminals, radar series and sankey links readable ([#1453](https://github.com/xability/maidr/issues/1453)) ([d1c1e84](https://github.com/xability/maidr/commit/d1c1e84d7005de4d3f0869ec9ef1c15167c439e5)), closes [hi#contrast](https://github.com/hi/issues/contrast)
* **high-contrast:** repaint what diagrams draw, so edges, links, bars and labels show ([#1451](https://github.com/xability/maidr/issues/1451)) ([3df3b26](https://github.com/xability/maidr/commit/3df3b269dd3d8f153fb56e522b4e74a2ada2deeb)), closes [hi#contrast](https://github.com/hi/issues/contrast)
* **highcharts:** leave the volume out of a candlestick that records none ([#1478](https://github.com/xability/maidr/issues/1478)) ([7f09c94](https://github.com/xability/maidr/commit/7f09c946f9ea2946eb7a201a0790851afadb8ee6))
* **highcharts:** make createHighchartsSync follow MAIDR's cursor ([#1495](https://github.com/xability/maidr/issues/1495)) ([9dc29a7](https://github.com/xability/maidr/commit/9dc29a73e023c54dad200debd4acab0a2ce2ca07))
* **highcharts:** name points, axes, heatmap values, gantt dates and timelines as the chart does ([#1479](https://github.com/xability/maidr/issues/1479)) ([d5f61d2](https://github.com/xability/maidr/commit/d5f61d23b606fbf9e6940fe44bab20ebab8182ec))
* **highcharts:** read a stacked column group from the base of the stack up ([#1493](https://github.com/xability/maidr/issues/1493)) ([f3aec7a](https://github.com/xability/maidr/commit/f3aec7acdad5346d5de22991681c2bfeab713169))
* **highcharts:** stop warning about a merged survival arm that has no censored rows ([#1492](https://github.com/xability/maidr/issues/1492)) ([42c5ee0](https://github.com/xability/maidr/commit/42c5ee01107d885c9df1631018d7f2e2fe0ad82e))
* **highlight:** draw a label copy's outline in the other colour ([#1535](https://github.com/xability/maidr/issues/1535)) ([bfd38f8](https://github.com/xability/maidr/commit/bfd38f8411e4234ee6fb4e006e60cfab3d0621fb))
* **highlight:** draw a mark drawn by its stroke alone as a stroke ([#1540](https://github.com/xability/maidr/issues/1540)) ([a0fbc5f](https://github.com/xability/maidr/commit/a0fbc5f4a12f2087cd72e08496691e3bbd07025a))
* **highlight:** draw a point marker no smaller than an ordinary line's ([#1553](https://github.com/xability/maidr/issues/1553)) ([7b5e5ca](https://github.com/xability/maidr/commit/7b5e5ca74da79821362d6239bcdc68a6ad35d9b5))
* **highlight:** draw a stroked mark's highlight opaque, and a white mark's in the highlight colour ([#1554](https://github.com/xability/maidr/issues/1554)) ([a7dd4ee](https://github.com/xability/maidr/commit/a7dd4ee1de476a2c5b7c31b13fe9a47d578c23cd))
* **highlight:** make the highlight visible on groups, light marks, scopes and in high contrast ([#1443](https://github.com/xability/maidr/issues/1443)) ([41ee201](https://github.com/xability/maidr/commit/41ee20131612e0f37685e768601ccbf57c4daf6b))
* **highlight:** mark a mark too small to see with a circle ([#1519](https://github.com/xability/maidr/issues/1519)) ([2e17611](https://github.com/xability/maidr/commit/2e17611d57d587ca4c49d9724632d2cb67b491b7))
* **highlight:** measure a mark's size on the page by its geometry, not its client box ([#1650](https://github.com/xability/maidr/issues/1650)) ([e3f6571](https://github.com/xability/maidr/commit/e3f657118a5643884f808a232912a36e2c387447))
* **highlight:** outline the panel the reader is on in every figure's lobby ([#1547](https://github.com/xability/maidr/issues/1547)) ([22da6fe](https://github.com/xability/maidr/commit/22da6fee86c856a5552367424737e7e7e9c25297))
* **histogram:** jump to the tallest and shortest bins with [ ] and g ([#1437](https://github.com/xability/maidr/issues/1437)) ([cde8855](https://github.com/xability/maidr/commit/cde8855e8510598855fefe9e8aa2ca123466ec84))
* **i18n:** say Option, not Alt, to a reader on a Mac ([#1618](https://github.com/xability/maidr/issues/1618)) ([c3724bc](https://github.com/xability/maidr/commit/c3724bcb18f88747eb76593031bf2494a5e13e90))
* **lightweight-charts:** keep the highlight through MAIDR's own dialogs ([#1583](https://github.com/xability/maidr/issues/1583)) ([1f85743](https://github.com/xability/maidr/commit/1f8574391506f35d1b9973687753c1821ebae99a))
* **lobby:** find a box plot's panel, and keep data order for panels drawn over one another ([#1633](https://github.com/xability/maidr/issues/1633)) ([bd46623](https://github.com/xability/maidr/commit/bd46623dd4a439bba87120f2554b032be63624c9)), closes [#1547](https://github.com/xability/maidr/issues/1547)
* **mermaid:** announce the numbers ZenUML draws beside its messages ([#1634](https://github.com/xability/maidr/issues/1634)) ([695efea](https://github.com/xability/maidr/commit/695efea794ae8922460cb48ae145ba848d9d026d))
* **mermaid:** draw diagrams at their own size, and wrap MAIDR's text inside a pre host ([#1441](https://github.com/xability/maidr/issues/1441)) ([b7afc07](https://github.com/xability/maidr/commit/b7afc07cbc6e6c3eac4aa1ae1aa1c5dd72ac6561))
* **mermaid:** name every flowchart shape for what it stands for ([#1461](https://github.com/xability/maidr/issues/1461)) ([9615abc](https://github.com/xability/maidr/commit/9615abcdededd8f1c46ea9122d7b0f367efa9c12))
* **mermaid:** outline the element each step announces on seven diagram types ([#1447](https://github.com/xability/maidr/issues/1447)) ([d1467b3](https://github.com/xability/maidr/commit/d1467b3b8c9fc4c712738da680be18a639e5f76a))
* **mermaid:** read class, state, requirement, event, architecture and agent diagrams as authored ([#1444](https://github.com/xability/maidr/issues/1444)) ([c7481f6](https://github.com/xability/maidr/commit/c7481f62bec32011c908fcfa50ede0eed095511c))
* **model:** announce a violin point's density where the chart sends one ([#1628](https://github.com/xability/maidr/issues/1628)) ([f9109b7](https://github.com/xability/maidr/commit/f9109b7e34bacc6cba179c4b3fd5f1ea0fcd9396))
* **model:** answer [ and ] on a violin plot's density layer ([#1651](https://github.com/xability/maidr/issues/1651)) ([dad4792](https://github.com/xability/maidr/commit/dad479282d4a47c202d23f5d5300b3d574433a28))
* **model:** answer [ and ] on box, violin box, boxen and ridgeline layers ([#1622](https://github.com/xability/maidr/issues/1622)) ([0d99503](https://github.com/xability/maidr/commit/0d9950382bc91c2251c8c64c7e442bc43687c253))
* **model:** answer [ and ] on choropleth maps, trees, hexbin plots and Venn diagrams ([#1624](https://github.com/xability/maidr/issues/1624)) ([a61712b](https://github.com/xability/maidr/commit/a61712bc7878d8b519428a65604a0c34b4059493))
* **model:** answer [ and ] on sankey, alluvial, chord and network layers ([#1623](https://github.com/xability/maidr/issues/1623)) ([2c64be5](https://github.com/xability/maidr/commit/2c64be5832d1b26e759e1eeeec65e758ce6a05ff))
* **model:** answer [ and ] on scatter, volcano and Manhattan plots ([#1625](https://github.com/xability/maidr/issues/1625)) ([d653d5b](https://github.com/xability/maidr/commit/d653d5b2fce9b70d3bc9c76e7c201c04c73d523d))
* **model:** call a closed scope a graph output only when one is inside it ([#1613](https://github.com/xability/maidr/issues/1613)) ([14ff3c7](https://github.com/xability/maidr/commit/14ff3c725b0c843b332baadb409a8abfda6ec8fa))
* **model:** call a violin's width a width, in the announcement and the table ([#1598](https://github.com/xability/maidr/issues/1598)) ([e0b49b7](https://github.com/xability/maidr/commit/e0b49b7a1c9762e697bfb636b3d9e027fdd2a014))
* **model:** carry the reader's x only between layers drawn along one x axis ([#1579](https://github.com/xability/maidr/issues/1579)) ([bfc62cb](https://github.com/xability/maidr/commit/bfc62cb101917ca6728a838c98225dae3cbea61b))
* **model:** count a boxen's outliers at the ends of its ladders ([#1627](https://github.com/xability/maidr/issues/1627)) ([9d19511](https://github.com/xability/maidr/commit/9d1951163b5b4e387dbe96e9b88fbc0b0f93cafb))
* **model:** hear a hierarchy's lone root at the top of its level ([#1525](https://github.com/xability/maidr/issues/1525)) ([3c2726c](https://github.com/xability/maidr/commit/3c2726c6b1be4fd33b16886ce8fb78549efd7a7f))
* **model:** keep a step of no height when reading a staircase's corners ([#1659](https://github.com/xability/maidr/issues/1659)) ([71ad74b](https://github.com/xability/maidr/commit/71ad74be783ab39c1753c7bba7c7c97882f30684)), closes [#1636](https://github.com/xability/maidr/issues/1636)
* **model:** keep the percentile when moving between a boxen's distributions ([#1595](https://github.com/xability/maidr/issues/1595)) ([7f3482d](https://github.com/xability/maidr/commit/7f3482d42c941090ea14ecb0edd408db4defdc7a))
* **model:** mark a contour's points along the curve drawn for them ([#1658](https://github.com/xability/maidr/issues/1658)) ([875c1c1](https://github.com/xability/maidr/commit/875c1c15d67689ee822b9494654be5dfbc5f1f11))
* **model:** mark a percentile band's or a ridgeline's point where it is drawn ([#1533](https://github.com/xability/maidr/issues/1533)) ([af1122e](https://github.com/xability/maidr/commit/af1122e504ce5c1ff611c57991be543538baf345))
* **model:** mark the end of a violin's whisker the minimum or maximum is read at ([#1548](https://github.com/xability/maidr/issues/1548)) ([2997c82](https://github.com/xability/maidr/commit/2997c82cf3baafea1a3a680568752b8949e2b9cf))
* **model:** measure a percentile band's step tolerance on the layer range ([#1550](https://github.com/xability/maidr/issues/1550)) ([c2e7cb7](https://github.com/xability/maidr/commit/c2e7cb7d289e61b26d62fcaa13ebbe010c3f18c0)), closes [#1534](https://github.com/xability/maidr/issues/1534) [#1538](https://github.com/xability/maidr/issues/1538) [#1534](https://github.com/xability/maidr/issues/1534)
* **model:** move between contour levels and read a level drawn as islands as one ([#1506](https://github.com/xability/maidr/issues/1506)) ([64a8681](https://github.com/xability/maidr/commit/64a86811a33abec94c1d1633234fc70303136dfe))
* **model:** name a forest plot's table columns in the reader's language ([#1543](https://github.com/xability/maidr/issues/1543)) ([89527ab](https://github.com/xability/maidr/commit/89527abcf04af6e17e042ac5d4b9dbf91a00acc6))
* **model:** name an upper percentile as precisely as a lower one ([#1596](https://github.com/xability/maidr/issues/1596)) ([f789cb4](https://github.com/xability/maidr/commit/f789cb4a65fb897bbdd7e139d62f9385431edb5c))
* **model:** name every tied extreme in a summary and compare band steps without float noise ([#1538](https://github.com/xability/maidr/issues/1538)) ([201ba9b](https://github.com/xability/maidr/commit/201ba9b75f9e812dcaf9b980ff8637d56caf585c))
* **model:** name the line the reader is on where lines meet ([#1572](https://github.com/xability/maidr/issues/1572)) ([31f812a](https://github.com/xability/maidr/commit/31f812a9f247a90ad17ceb081e7774a3afbf08b6))
* **model:** outline each point of a rate curve drawn as a staircase ([#1621](https://github.com/xability/maidr/issues/1621)) ([7bc5196](https://github.com/xability/maidr/commit/7bc519688d85cd7313db61e40c0a4bd657bfc455))
* **model:** outline the drawn nodes below a hierarchy node never declared ([#1520](https://github.com/xability/maidr/issues/1520)) ([60d559b](https://github.com/xability/maidr/commit/60d559b858f6607d5b4e336c1311b3f29b37caaf))
* **model:** pitch and braille every series of a line-family layer on one range ([#1534](https://github.com/xability/maidr/issues/1534)) ([4cdc348](https://github.com/xability/maidr/commit/4cdc3484e120e3524336ca2b355568c2b329fec7))
* **model:** place a directed graph's items as a tree's nodes when P is pressed ([#1526](https://github.com/xability/maidr/issues/1526)) ([7d8604c](https://github.com/xability/maidr/commit/7d8604c5ae40319e86ede19be2d5a1afbafd7a57))
* **model:** read a histogram's bin edges in the binned axis's format ([#1562](https://github.com/xability/maidr/issues/1562)) ([a8c91c1](https://github.com/xability/maidr/commit/a8c91c193b973392472aa64f85096ca1cd507e29))
* **model:** read a histogram's bin width on a date axis as a span of time ([#1568](https://github.com/xability/maidr/issues/1568)) ([4bc7e65](https://github.com/xability/maidr/commit/4bc7e65fd968db3e2e56406bd97f95625fccf407))
* **model:** read a ROC or precision-recall curve from its left end ([#1569](https://github.com/xability/maidr/issues/1569)) ([0012073](https://github.com/xability/maidr/commit/001207347fefcef7b1661cc5b7591c9cc6eeeb7a))
* **model:** read a selector several line series share series by series ([#1664](https://github.com/xability/maidr/issues/1664)) ([fbf52a0](https://github.com/xability/maidr/commit/fbf52a06137da95a8803dd440a8f923874559ae8))
* **model:** read a violin's density curve one level at a time ([#1597](https://github.com/xability/maidr/issues/1597)) ([1b3e47d](https://github.com/xability/maidr/commit/1b3e47defd4bdf829df80432bf8f3538178e20a7))
* **model:** read area totals, histogram peaks and ROC thresholds as the numbers around them read ([#1559](https://github.com/xability/maidr/issues/1559)) ([d0cd664](https://github.com/xability/maidr/commit/d0cd66459a0977a32440b593d24511e5be8e4ad2)), closes [#1541](https://github.com/xability/maidr/issues/1541)
* **model:** read chart text that is not a string as absent, and always leave label mode ([#1468](https://github.com/xability/maidr/issues/1468)) ([be115c0](https://github.com/xability/maidr/commit/be115c041796265242faa627c81e958c374bcd9a))
* **model:** read histogram bins, densities and terse ranges as the chart draws them ([#1480](https://github.com/xability/maidr/issues/1480)) ([de53be0](https://github.com/xability/maidr/commit/de53be0564b77ee6be4a405b63405047ddafab58))
* **model:** read summary and announcement numbers in the chart's own formats and precision ([#1541](https://github.com/xability/maidr/issues/1541)) ([356fa5c](https://github.com/xability/maidr/commit/356fa5c91a718ac0608ca0bcbae6e50388effb1a))
* **model:** send control + up and down on a rate curve where up and down stop ([#1571](https://github.com/xability/maidr/issues/1571)) ([f605f23](https://github.com/xability/maidr/commit/f605f2392620e3e1a71a0e46f035234ccd84cf27))
* **model:** take a box's whisker lines away when its trace is disposed ([#1603](https://github.com/xability/maidr/issues/1603)) ([14632e7](https://github.com/xability/maidr/commit/14632e742eb819c365d04b8b23ac50617d020864))
* **model:** treat values a float apart as one level when moving between series ([#1600](https://github.com/xability/maidr/issues/1600)) ([624223b](https://github.com/xability/maidr/commit/624223b7c07d89e8c77d37d7592b7b06a1c9e1e2))
* **model:** walk a stacked area's bands in stack order ([#1475](https://github.com/xability/maidr/issues/1475)) ([62e6e1f](https://github.com/xability/maidr/commit/62e6e1fb2b19562b90484faddea6232aee2c4d67))
* **model:** word the ridgeline peak, the forest verdict and dodged-bar sums as the chart reads them ([#1539](https://github.com/xability/maidr/issues/1539)) ([c7dbe61](https://github.com/xability/maidr/commit/c7dbe6104fd22a06eddcee04352305f4799a5a00))
* **mui-x-charts:** name no group on the points of a lone unlabelled line ([#1608](https://github.com/xability/maidr/issues/1608)) ([9db5f53](https://github.com/xability/maidr/commit/9db5f53ded115ed14267bdd7c65139d9dd34dc14))
* **mui-x-charts:** name no series on the spokes of a lone unlabelled radar ([#1614](https://github.com/xability/maidr/issues/1614)) ([88281b7](https://github.com/xability/maidr/commit/88281b70809e750cca66acf64d10cc686faf34dd)), closes [#1608](https://github.com/xability/maidr/issues/1608)
* **mui-x-charts:** read a blank series label as no label, and a padded one trimmed ([#1620](https://github.com/xability/maidr/issues/1620)) ([e2f0857](https://github.com/xability/maidr/commit/e2f085799fcf1c1cfd8077e915619a4d0a05af2e))
* name a bar chart's series one way on every move, on P and in the dialog ([#1563](https://github.com/xability/maidr/issues/1563)) ([1a997ad](https://github.com/xability/maidr/commit/1a997ad4ff8298b155b49a3133f4fc25b51f22e0))
* name a layer with no data when a switch lands on it, and read its labels ([#1578](https://github.com/xability/maidr/issues/1578)) ([5d25610](https://github.com/xability/maidr/commit/5d2561095d3317394a7c99ce24e9519c7496c9c4))
* name a polar chart's spokes and values rather than X and Y ([#1604](https://github.com/xability/maidr/issues/1604)) ([2922cf5](https://github.com/xability/maidr/commit/2922cf58491c3fb5dcefa8ccaad71e2a641a6929))
* name a series in its layer's name, not in the layer title ([#1491](https://github.com/xability/maidr/issues/1491)) ([1165396](https://github.com/xability/maidr/commit/1165396d9cc419a0ec6ccdcc39871b0d42e3463d))
* name chart types in words when the reader enters a chart ([#1474](https://github.com/xability/maidr/issues/1474)) ([9a1376b](https://github.com/xability/maidr/commit/9a1376bd11f8d951fee5df08daa754ba6b4034fd))
* **navigation:** answer every key and follow the drawing on rotor, extrema, lanes and layers ([#1449](https://github.com/xability/maidr/issues/1449)) ([4b39fce](https://github.com/xability/maidr/commit/4b39fced9c6811d970cb920c6bb97db695080f69))
* **navigation:** warn on refused keys, guard review text, keep scatter points across layers ([#1452](https://github.com/xability/maidr/issues/1452)) ([bfab285](https://github.com/xability/maidr/commit/bfab28596b51d47918d860826e18556902c3a609))
* **observable:** leave room in a chart for the focus ring ([#1590](https://github.com/xability/maidr/issues/1590)) ([5b08071](https://github.com/xability/maidr/commit/5b08071767c66244b9fed3839c1507be34699144))
* **parallel:** rank readings by their place on their own axis, and place crossings by the axes ([#1567](https://github.com/xability/maidr/issues/1567)) ([d66b5c5](https://github.com/xability/maidr/commit/d66b5c5613ca2d866139d13cf2a428e880626949))
* **plotly:** highlight a line, step or area drawn without markers along its line ([#1636](https://github.com/xability/maidr/issues/1636)) ([65ced04](https://github.com/xability/maidr/commit/65ced04869a6475aac06649a970b5420393ddff4))
* **plotly:** highlight a staircase drawn hvh along its line ([#1661](https://github.com/xability/maidr/issues/1661)) ([b0adecb](https://github.com/xability/maidr/commit/b0adecbeca3773b68fa4d4ffc126c09bb503b6bd)), closes [#1636](https://github.com/xability/maidr/issues/1636) [#1659](https://github.com/xability/maidr/issues/1659)
* **plotly:** lay out a re-initialised chart's text in the article it is mounted in ([#1657](https://github.com/xability/maidr/issues/1657)) ([a7ce97b](https://github.com/xability/maidr/commit/a7ce97b4e5f65d38df36f265ba15ba77454acb13))
* **plotly:** list a panel's layers in the order of their traces ([#1642](https://github.com/xability/maidr/issues/1642)) ([818f9d6](https://github.com/xability/maidr/commit/818f9d66b8aaa712e665d57d5851c25d1555e2f9))
* **plotly:** move what follows a chart down below MAIDR's text ([#1645](https://github.com/xability/maidr/issues/1645)) ([8f63f72](https://github.com/xability/maidr/commit/8f63f72fd7245d3b9c3e7aedc1045ef7d7d47e8d))
* **plotly:** name a lone line's series only when its legend shows it ([#1611](https://github.com/xability/maidr/issues/1611)) ([498e9c5](https://github.com/xability/maidr/commit/498e9c5c0152ed31474aeb5aeac8c849a16425f7))
* **plotly:** order and name a ridgeline's groups by the axis they sit on ([#1609](https://github.com/xability/maidr/issues/1609)) ([7916f1b](https://github.com/xability/maidr/commit/7916f1bd3661bc54151933c5899c6be2b40ef38e))
* **plotly:** outline each part of a box, violin box and candle on its own ([#1632](https://github.com/xability/maidr/issues/1632)) ([962787c](https://github.com/xability/maidr/commit/962787c85ded038ea2afac6934e34800a6eb3231))
* **plotly:** read a chart once plotly has finished drawing it ([#1641](https://github.com/xability/maidr/issues/1641)) ([401109c](https://github.com/xability/maidr/commit/401109c3e65c81647cd93cc121793638a55e9d29))
* read P and the pan of a horizontal error bar, forest or dumbbell the right way round ([#1499](https://github.com/xability/maidr/issues/1499)) ([9dccfac](https://github.com/xability/maidr/commit/9dccfac04ea52d0d51766b1b206b1cff71f8ef52))
* read small values and near-perfect correlations with the digits that tell them apart ([#1582](https://github.com/xability/maidr/issues/1582)) ([dc366f4](https://github.com/xability/maidr/commit/dc366f4ce744392003669e517d6c6d2504b4963e))
* **recharts:** carry the step convention onto a chart of several series ([#1663](https://github.com/xability/maidr/issues/1663)) ([07f9a55](https://github.com/xability/maidr/commit/07f9a55fc6090f606354a6121b3a01f266d0d5bf))
* **recharts:** describe a funnel as drawn, its stages down the page ([#1574](https://github.com/xability/maidr/issues/1574)) ([0abd3af](https://github.com/xability/maidr/commit/0abd3af1c988e43005b5f5ad3bbe987955bfbc94))
* **recharts:** list a ridgeline's ridges bottom first, as Up reads them ([#1606](https://github.com/xability/maidr/issues/1606)) ([bcaf9a5](https://github.com/xability/maidr/commit/bcaf9a50422bdf4113f02a5bd7e058435cb00386))
* **recharts:** name a horizontal gantt's, forest's and error bar's axes as drawn ([#1573](https://github.com/xability/maidr/issues/1573)) ([ad583fe](https://github.com/xability/maidr/commit/ad583fe0e55dbbc53a638fc047b4508aff9ab92b))
* **recharts:** outline a treemap's regions through the tiles drawn over them ([#1605](https://github.com/xability/maidr/issues/1605)) ([020297a](https://github.com/xability/maidr/commit/020297a163cbffedb7a339ac09293b5542a00df2)), closes [#1520](https://github.com/xability/maidr/issues/1520)
* **recharts:** outline each series' own dots on a chart of several series ([#1592](https://github.com/xability/maidr/issues/1592)) ([56c32bb](https://github.com/xability/maidr/commit/56c32bbe45d36d9b761d9cbd592c3289737361d0))
* **recharts:** read a sankey's nodes in the columns Recharts draws them in ([#1662](https://github.com/xability/maidr/issues/1662)) ([02f7334](https://github.com/xability/maidr/commit/02f73343993f42540121f00aae448e2972696973))
* **recharts:** say where a bump chart draws first place ([#1593](https://github.com/xability/maidr/issues/1593)) ([c5ee0b8](https://github.com/xability/maidr/commit/c5ee0b85facf5adf0d27820c17ccc7975409ed02))
* **review:** keep the space a line break in a reading stands for ([#1508](https://github.com/xability/maidr/issues/1508)) ([dae3669](https://github.com/xability/maidr/commit/dae3669b309a4555f4c95092f8c5b6ed53df4c19))
* **rug:** say which observation the reader is on when P is pressed ([#1489](https://github.com/xability/maidr/issues/1489)) ([ffdf203](https://github.com/xability/maidr/commit/ffdf2037a1833594761700433dd8d6715fd93ec8))
* **scatter:** format a row's values with their own axes' formats ([#1470](https://github.com/xability/maidr/issues/1470)) ([e8077e8](https://github.com/xability/maidr/commit/e8077e8450e9569210ed562edc634751b302397f))
* **scatter:** outline the marks of the points a row or column holds ([#1498](https://github.com/xability/maidr/issues/1498)) ([7c2274c](https://github.com/xability/maidr/commit/7c2274c91a4f2a6c224368de0ae96a2f17c16764))
* **text:** announce at the ARIA mode the reader chose in settings ([#1436](https://github.com/xability/maidr/issues/1436)) ([e3097d1](https://github.com/xability/maidr/commit/e3097d1c1e1c91bcb1a85940aacc53f927c5d0ff))
* **text:** announce into a live region so NVDA stops saying "alert" ([#1435](https://github.com/xability/maidr/issues/1435)) ([2268d85](https://github.com/xability/maidr/commit/2268d854a363fe646dda8bee67065c8180a64d97))
* **text:** open the announcement gate at the first edge a key press meets ([#1601](https://github.com/xability/maidr/issues/1601)) ([9077044](https://github.com/xability/maidr/commit/9077044098e7f8775207dd819f7deb7f39ab9cc8))
* **text:** read the point a layer switch lands on as a step onto it does ([#1507](https://github.com/xability/maidr/issues/1507)) ([2aea68e](https://github.com/xability/maidr/commit/2aea68e9f464cdbd97c1e8da5ca2f6c8a65cae37))
* **text:** say what the reader is on in terse mode, scopes, sequences, labels and position ([#1448](https://github.com/xability/maidr/issues/1448)) ([902e780](https://github.com/xability/maidr/commit/902e78066224d16d018900c9d58295e71cf92d3c))
* **ui:** focus the braille and review fields without scrolling the page ([#1549](https://github.com/xability/maidr/issues/1549)) ([30d4229](https://github.com/xability/maidr/commit/30d4229a829d1b99f6f4704294d545234d0ebb42))
* **vegalite:** announce a box plot's statistics and outliers as the chart draws them ([#1476](https://github.com/xability/maidr/issues/1476)) ([a235135](https://github.com/xability/maidr/commit/a235135922dab145386638ca216bf7946dc168cc))
* **vegalite:** announce a line's y levels by the names its axis draws ([#1516](https://github.com/xability/maidr/issues/1516)) ([06be20f](https://github.com/xability/maidr/commit/06be20f4519da319ba07a3388c1af569e1659f31))
* **vegalite:** give each series of a colour-split line a selector of its own ([#1529](https://github.com/xability/maidr/issues/1529)) ([52759ea](https://github.com/xability/maidr/commit/52759ea87fe5bf1524119f6892a334f51694a056))
* **vegalite:** highlight a layered line drawn with points ([#1530](https://github.com/xability/maidr/issues/1530)) ([89e7e66](https://github.com/xability/maidr/commit/89e7e6616696dc91b19c76bace1c4555aba1ac4e))
* **vegalite:** keep a histogram's empty bins ([#1514](https://github.com/xability/maidr/issues/1514)) ([238cd8c](https://github.com/xability/maidr/commit/238cd8cefd3ece8f0e19a8938a0dc025668002db))
* **vegalite:** list a ridgeline's curves bottom first, as Up reads them ([#1515](https://github.com/xability/maidr/issues/1515)) ([205b21f](https://github.com/xability/maidr/commit/205b21f85ba16ad25384ef650395b987fb18512f))
* **vegalite:** list a stacked area's bands from the bottom of the stack up ([#1545](https://github.com/xability/maidr/issues/1545)) ([10ebaf0](https://github.com/xability/maidr/commit/10ebaf018f4cdd83f6e9e7828b4ef9229772daa0))
* **vegalite:** name a shared axis by its drawn title on every layer ([#1531](https://github.com/xability/maidr/issues/1531)) ([260b4e8](https://github.com/xability/maidr/commit/260b4e88e9f0bbba55a4e57cb19f45101baef818))
* **vegalite:** name each heatmap cell by the row drawn there ([#1472](https://github.com/xability/maidr/issues/1472)) ([9382b05](https://github.com/xability/maidr/commit/9382b059bf7b2e821d82310642223b9583ceec7a)), closes [#977](https://github.com/xability/maidr/issues/977)
* **vegalite:** name facet panels under the title their header is drawn with ([#1532](https://github.com/xability/maidr/issues/1532)) ([c1542b9](https://github.com/xability/maidr/commit/c1542b958d720c83c1ba2788e0df791aeaa2641e))
* **vegalite:** name what a colour splits a chart by with its legend title ([#1527](https://github.com/xability/maidr/issues/1527)) ([45c24a7](https://github.com/xability/maidr/commit/45c24a7e9c79acc6fc88fd7d006aff312f366c4f))
* **vegalite:** read a chart split by stroke or strokeDash as one series per group ([#1544](https://github.com/xability/maidr/issues/1544)) ([7db9e7f](https://github.com/xability/maidr/commit/7db9e7f7d2c2b1dcf2c9cc46f20b846267ceb37c))
* **vegalite:** read a concat child from the rows its marks are drawn from ([#1561](https://github.com/xability/maidr/issues/1561)) ([d64d2dd](https://github.com/xability/maidr/commit/d64d2ddd5e0bb58e6d028cd2e522ec19b9a6bda3))
* **vegalite:** read a concat nested in a concat panel by panel ([#1551](https://github.com/xability/maidr/issues/1551)) ([15dbdc4](https://github.com/xability/maidr/commit/15dbdc4a95613bc08f400ede353d832ad8f30f98))
* **vegalite:** read a layer that is itself a layered spec ([#1652](https://github.com/xability/maidr/issues/1652)) ([bf52a60](https://github.com/xability/maidr/commit/bf52a607d3e42db43078138177b4ef99d2df32c6))
* **vegalite:** read a series-split layer from the rows it is drawn from ([#1656](https://github.com/xability/maidr/issues/1656)) ([75a4692](https://github.com/xability/maidr/commit/75a46922ddf76fd842cbc52914a83901dc5c1405))
* **vegalite:** read a title of several lines, or with no text, as drawn ([#1546](https://github.com/xability/maidr/issues/1546)) ([271c27b](https://github.com/xability/maidr/commit/271c27be9896244cc249d69e96c7d9c22301a319))
* **vegalite:** read chart and panel titles from the spec nodes Vega-Lite draws them from ([#1528](https://github.com/xability/maidr/issues/1528)) ([ffabc1b](https://github.com/xability/maidr/commit/ffabc1bdb3c6f6ca2e6ab0b3115de22a1584b696))
* **vegalite:** read each concatenated chart from its own data ([#1483](https://github.com/xability/maidr/issues/1483)) ([32453ae](https://github.com/xability/maidr/commit/32453ae87e1cac4d88691c81eb290cefa44bd2eb))
* **vegalite:** read error bars, dot plots, dumbbells and parallel axes in drawn order ([#1484](https://github.com/xability/maidr/issues/1484)) ([88463f1](https://github.com/xability/maidr/commit/88463f1bd4374d83e134acc8707deec1f00d51c5))
* **vegalite:** say where a bump chart draws first place ([#1612](https://github.com/xability/maidr/issues/1612)) ([d524a8e](https://github.com/xability/maidr/commit/d524a8e74837d84441c42698d955eafd9aa32839))
* **victory:** arrange a multi-panel figure's panels as they are drawn ([#1635](https://github.com/xability/maidr/issues/1635)) ([bcad5ed](https://github.com/xability/maidr/commit/bcad5ed0eadab59f99368cce389d1347e04f4cf2))
* **victory:** leave the volume out of a candlestick that records none ([#1576](https://github.com/xability/maidr/issues/1576)) ([74d8538](https://github.com/xability/maidr/commit/74d853859a4dfbf6f7a04209a5b8d390958f9a60))
* **victory:** outline an error bar's whole interval ([#1580](https://github.com/xability/maidr/issues/1580)) ([3397b67](https://github.com/xability/maidr/commit/3397b67a7e2455d04c9f76a9ba09caccd48a5907))
* **victory:** outline the stacked bar segment of the series being read ([#1570](https://github.com/xability/maidr/issues/1570)) ([a250d98](https://github.com/xability/maidr/commit/a250d9897377df8878f7b968f8e25fe18504842d))
* **victory:** read a histogram's bins as Victory draws them ([#1581](https://github.com/xability/maidr/issues/1581)) ([e35dac6](https://github.com/xability/maidr/commit/e35dac6ac9a5c863f054c12a686a228642e88fad))
* **victory:** read and outline a horizontal box plot as it is drawn ([#1591](https://github.com/xability/maidr/issues/1591)) ([d0bb2bc](https://github.com/xability/maidr/commit/d0bb2bc3a214a374ba4b9a3e63136415432eea15))
* **volcano:** say a point's region and threshold side wherever the cursor is on that point ([#1647](https://github.com/xability/maidr/issues/1647)) ([fe1b50c](https://github.com/xability/maidr/commit/fe1b50cc08eab24cc8c7ef714ed43140a837a8ce))


### Features

* **d3:** add wickSelector, so a candle's high and low outline its wick ([#1599](https://github.com/xability/maidr/issues/1599)) ([3137ae0](https://github.com/xability/maidr/commit/3137ae00ddbc8ad25820321ba5ad27eaccd3d5a4))
* **graph:** count an edge drawn once as one, however many ways it is declared ([#1458](https://github.com/xability/maidr/issues/1458)) ([109a3f6](https://github.com/xability/maidr/commit/109a3f64c50e64766d524e5585dffc6443988fc2))
* **i18n:** name and explain each Mermaid diagram in the reader's language ([#1459](https://github.com/xability/maidr/issues/1459)) ([3617ffb](https://github.com/xability/maidr/commit/3617ffb3375ba402d5aa097eefdfb9ab5adf8319)), closes [#1457](https://github.com/xability/maidr/issues/1457)
* **i18n:** write the diagram adapters' own words in the reader's language ([#1462](https://github.com/xability/maidr/issues/1462)) ([1ab1f02](https://github.com/xability/maidr/commit/1ab1f02621d13d736d56c4eb7a452eccbb2189f2))
* **mermaid:** name and explain each diagram as the diagram it is ([#1456](https://github.com/xability/maidr/issues/1456)) ([f2df414](https://github.com/xability/maidr/commit/f2df4149a4681efeaf5b5629e397966a68f8fbe1))
* **mermaid:** read journeys, packets, quadrants, timelines and hierarchies as drawn ([#1445](https://github.com/xability/maidr/issues/1445)) ([336baa1](https://github.com/xability/maidr/commit/336baa1565e29fb306a0efe70f0d5a270929b8f1))
* **navigation:** list a chart's objects with o and jump to one ([#1440](https://github.com/xability/maidr/issues/1440)) ([ec90e0c](https://github.com/xability/maidr/commit/ec90e0cb76a6716682eebb768240e7a86af73537))
* **sankey:** read drawn columns, and sound pie and radar boundaries where their marks sound ([#1455](https://github.com/xability/maidr/issues/1455)) ([e2bb5bf](https://github.com/xability/maidr/commit/e2bb5bff9226093cb8b24cf759e43f14908e1c91))

# [4.16.0](https://github.com/xability/maidr/compare/v4.15.0...v4.16.0) (2026-10-19)


### Bug Fixes

* **adapters:** render each mermaid diagram under a unique id ([#1424](https://github.com/xability/maidr/issues/1424)) ([000fc58](https://github.com/xability/maidr/commit/000fc5821cea97451ac9836d6e44796c74b1b105)), closes [#1411](https://github.com/xability/maidr/issues/1411)
* **adapters:** share the venn joined-sets check and drop the highcharts y fallback ([#1425](https://github.com/xability/maidr/issues/1425)) ([20406b1](https://github.com/xability/maidr/commit/20406b1dd63991fdaefb0dafb380f0a2a199aab4)), closes [#1415](https://github.com/xability/maidr/issues/1415)
* **adapters:** skip a mermaid diagram that failed to convert until its text changes ([#1423](https://github.com/xability/maidr/issues/1423)) ([bbe9b56](https://github.com/xability/maidr/commit/bbe9b569b48775093b10ca36816bc3385211e365)), closes [#1412](https://github.com/xability/maidr/issues/1412)
* **mermaid:** give quadrant and wardley point layers a braille grid ([#1427](https://github.com/xability/maidr/issues/1427)) ([91a35e3](https://github.com/xability/maidr/commit/91a35e316e30eab57acedfe2be0f18ef6b406ea6)), closes [#1410](https://github.com/xability/maidr/issues/1410)
* **network:** announce a node's degree once ([#1420](https://github.com/xability/maidr/issues/1420)) ([44df209](https://github.com/xability/maidr/commit/44df20934a19c3aa8d32aa3afaeecf0467349257))
* **rotor:** keep the rotor dial visible in high contrast mode ([#1395](https://github.com/xability/maidr/issues/1395)) ([bd008fe](https://github.com/xability/maidr/commit/bd008fed206a7afa31eb43b8bfb40d8e82cb5001))
* **survival:** move between strata with up and down ([#1434](https://github.com/xability/maidr/issues/1434)) ([31daae6](https://github.com/xability/maidr/commit/31daae63377a92c2a5afee8a1a5c127173fe8f86)), closes [#1433](https://github.com/xability/maidr/issues/1433)
* **ui:** keep the braille and review fields readable on any page and in high contrast ([#1396](https://github.com/xability/maidr/issues/1396)) ([c7e1ee8](https://github.com/xability/maidr/commit/c7e1ee8fd0a56f920e3c81660e5ac96e5707c0a8))
* **ui:** tell a reader a chart with nothing in it has nothing to describe ([#1401](https://github.com/xability/maidr/issues/1401)) ([b25ec62](https://github.com/xability/maidr/commit/b25ec621e19284e105e582f3262ac29393612c23))
* **ui:** tell a reader a figure whose subplots are all empty has nothing to describe ([#1431](https://github.com/xability/maidr/issues/1431)) ([e496306](https://github.com/xability/maidr/commit/e496306192d284acff50bfc2947cb71cfcbfb373)), closes [#1430](https://github.com/xability/maidr/issues/1430) [#1429](https://github.com/xability/maidr/issues/1429)
* **venn:** clone only kept regions and warn when a duplicate is dropped ([#1421](https://github.com/xability/maidr/issues/1421)) ([0735925](https://github.com/xability/maidr/commit/0735925bc81055bbb76c315ef9c3742eafe3548a)), closes [#1414](https://github.com/xability/maidr/issues/1414)


### Features

* **adapters:** make every Mermaid diagram type accessible ([#1405](https://github.com/xability/maidr/issues/1405)) ([bc9a7c5](https://github.com/xability/maidr/commit/bc9a7c5c76a170847a507f96ab0d6fb77156a37b))
* **adapters:** make quarto {mermaid} and {dot} cells accessible with no call ([#1432](https://github.com/xability/maidr/issues/1432)) ([825f04c](https://github.com/xability/maidr/commit/825f04c1b97394e1cc3a1babefdff1143e7f21e4))
* **adapters:** read Graphviz clusters as directed graph scopes ([#1408](https://github.com/xability/maidr/issues/1408)) ([d87c867](https://github.com/xability/maidr/commit/d87c867623b87b18b7a94beabd30e4cf4bb3dc3b))
* **adapters:** read Graphviz directed graphs from the SVG Graphviz drew ([#1406](https://github.com/xability/maidr/issues/1406)) ([d5a0585](https://github.com/xability/maidr/commit/d5a0585300b219cbe3e457dcf2d6b9ce847073f3))
* **adapters:** read Graphviz patchwork drawings as treemaps ([#1409](https://github.com/xability/maidr/issues/1409)) ([fa6c0c4](https://github.com/xability/maidr/commit/fa6c0c411806ae45849eac436fc6f3a40e24212e))
* **adapters:** read undirected Graphviz graphs as networks ([#1407](https://github.com/xability/maidr/issues/1407)) ([fa59dd4](https://github.com/xability/maidr/commit/fa59dd426f2d07a2baf0e5c28aaf540520036155))
* **adapters:** read Venn and Euler diagrams in Highcharts, Chart.js and amCharts ([#1403](https://github.com/xability/maidr/issues/1403)) ([7d7c304](https://github.com/xability/maidr/commit/7d7c304e05ae464beed081a5622044211a852dc2))
* **diagram:** read sequence and Venn diagrams ([#1402](https://github.com/xability/maidr/issues/1402)) ([897d1a9](https://github.com/xability/maidr/commit/897d1a9d6380214434146b4ea647329d1f664d0c))
* **graph:** name a directed graph's edges with optional input labels ([#1399](https://github.com/xability/maidr/issues/1399)) ([0ae77c4](https://github.com/xability/maidr/commit/0ae77c4d75799d7eccecc573cc96e21d957c536a))


### Performance Improvements

* **adapters:** index mermaid candidates once in findById ([#1426](https://github.com/xability/maidr/issues/1426)) ([8f15975](https://github.com/xability/maidr/commit/8f159750f80a1d543df50d309424683fc9569d1b)), closes [#1413](https://github.com/xability/maidr/issues/1413)

# [4.15.0](https://github.com/xability/maidr/compare/v4.14.0...v4.15.0) (2026-10-12)


### Bug Fixes

* **a11y:** give the chart's instructions once, and spell out the help menu's symbol keys ([#1392](https://github.com/xability/maidr/issues/1392)) ([bd64cab](https://github.com/xability/maidr/commit/bd64cab2b12b5f6df80c793e521612b91189ea4d))
* **a11y:** show a mouse user the chart's instructions as a tooltip again ([#1393](https://github.com/xability/maidr/issues/1393)) ([65af3d5](https://github.com/xability/maidr/commit/65af3d563cbcea3037915a16ddc8068d3312eb0a))
* **build:** keep maidr.js, its locale packs and the adapter bundles out of a page's AMD loader ([#1385](https://github.com/xability/maidr/issues/1385)) ([49e0538](https://github.com/xability/maidr/commit/49e05382a56b0fcfbe5037bdbd296bb358400311))
* **build:** rewrite require("react") in the React ESM bundles into an import ([#1373](https://github.com/xability/maidr/issues/1373)) ([7bd7cf2](https://github.com/xability/maidr/commit/7bd7cf2128a61311c95514478705318f28431899)), closes [#1370](https://github.com/xability/maidr/issues/1370)
* **figure:** take the browser's default side margins off the chart's figure ([#1376](https://github.com/xability/maidr/issues/1376)) ([b1dd9ae](https://github.com/xability/maidr/commit/b1dd9aeebb3f4a41ca3e77526cf1844aac2f4144)), closes [#1375](https://github.com/xability/maidr/issues/1375)
* **high-contrast:** paint the chart, not a page it shares ([#1388](https://github.com/xability/maidr/issues/1388)) ([b756221](https://github.com/xability/maidr/commit/b756221b506b442ecc4fa7ca4d738a457b81aaab)), closes [hi#contrast](https://github.com/hi/issues/contrast) [hi#contrast](https://github.com/hi/issues/contrast)
* **keybinding:** unbind only a chart's own shortcuts and leave other charts' scope alone ([#1389](https://github.com/xability/maidr/issues/1389)) ([ceeeb45](https://github.com/xability/maidr/commit/ceeeb459279163cc7ca09551a545d120c9d2b211))
* **plotly:** keep the normalizer to its own chart ([#1387](https://github.com/xability/maidr/issues/1387)) ([3888943](https://github.com/xability/maidr/commit/3888943e6e1b6bec6672426b3952955a026a7432))
* **svg:** resolve each chart's selectors and panels inside its own chart ([#1386](https://github.com/xability/maidr/issues/1386)) ([dc83760](https://github.com/xability/maidr/commit/dc8376099b5f09e70505b0082cb6659627af33bc))


### Features

* **a11y:** name the chart by its title and type, and describe it by its keys ([#1391](https://github.com/xability/maidr/issues/1391)) ([074b29c](https://github.com/xability/maidr/commit/074b29cf99c4b6f5129ea88d3234cbe79ade2064)), closes [#1384](https://github.com/xability/maidr/issues/1384)
* **adapters:** declare precision-recall curves in Chart.js, Highcharts and amCharts, and outline directed graph nodes in Chart.js and ECharts ([#1367](https://github.com/xability/maidr/issues/1367)) ([8e16b16](https://github.com/xability/maidr/commit/8e16b16d9aac2831758e51a758d7f7d069f23ed0))
* **adapters:** read directed graphs, precision-recall curves and percentile bands in ECharts, Chart.js and Vega-Lite ([#1366](https://github.com/xability/maidr/issues/1366)) ([ebde98a](https://github.com/xability/maidr/commit/ebde98a71960c265f5be7b82f2c37f571726a526))
* **adapters:** read fan charts named in percentileBands as percentile bands in ECharts, ApexCharts, Observable, Google Charts, Victory and MUI X ([#1369](https://github.com/xability/maidr/issues/1369)) ([071dae2](https://github.com/xability/maidr/commit/071dae2faf40c7b187cea138c42d4624752b081a))
* **adapters:** read precision-recall curves in Power BI, Tableau and Lightweight Charts ([#1374](https://github.com/xability/maidr/issues/1374)) ([e8b6e95](https://github.com/xability/maidr/commit/e8b6e95fb0d9742b0b5f4e873b1927d7827cac5e)), closes [#1368](https://github.com/xability/maidr/issues/1368)
* **adapters:** read precision-recall curves, percentile bands and directed graphs across the remaining adapters ([#1368](https://github.com/xability/maidr/issues/1368)) ([33a9039](https://github.com/xability/maidr/commit/33a903950b3c9d14e0f21a4c31f36b178fdff383))
* **help:** list the DotPad's and the Monarch's own keys last in help ([#1365](https://github.com/xability/maidr/issues/1365)) ([bdadc1d](https://github.com/xability/maidr/commit/bdadc1dbec059a1852c36cbcd411040144b72b62))
* **host:** guard a host page's shortcuts and draw a focus ring when a chart shares its page ([#1390](https://github.com/xability/maidr/issues/1390)) ([ecb5fdb](https://github.com/xability/maidr/commit/ecb5fdbd5ccab3ba4237014d9346fd631117c42d))
* **office:** read PowerPoint's own chart on the slide in a content add-in ([#1377](https://github.com/xability/maidr/issues/1377)) ([57449eb](https://github.com/xability/maidr/commit/57449eb5ac0becf3bab79d8d823511e69e5ce295))
* **rotor:** play a soft ratchet tick when the rotor mode changes ([#1383](https://github.com/xability/maidr/issues/1383)) ([efffd82](https://github.com/xability/maidr/commit/efffd82fe9801845066b726ad192553e1d4f2c28)), closes [hi#frequency](https://github.com/hi/issues/frequency)
* **rotor:** turn a visual rotor dial when the rotor mode changes ([#1378](https://github.com/xability/maidr/issues/1378)) ([5f67d1b](https://github.com/xability/maidr/commit/5f67d1b333905aa042b4165fa794f407d2072eb4))
* **schema:** let a chart set its starting hover mode ([#1382](https://github.com/xability/maidr/issues/1382)) ([124cd9d](https://github.com/xability/maidr/commit/124cd9d36233164024f8ea1375fb5f63ec26a0af))
* **tactile:** draw charts on a Monarch through Braille Terminal ([#1362](https://github.com/xability/maidr/issues/1362)) ([099f8b4](https://github.com/xability/maidr/commit/099f8b460a7b3326635efc2ccc8321c8676eb463))
* **tactile:** draw on every Monarch pin and scroll its text line from its own keys ([#1363](https://github.com/xability/maidr/issues/1363)) ([66699ca](https://github.com/xability/maidr/commit/66699caf5e82f9b185dd27c5e381f3121d50671a)), closes [#1362](https://github.com/xability/maidr/issues/1362)

# [4.14.0](https://github.com/xability/maidr/compare/v4.13.0...v4.14.0) (2026-10-05)


### Bug Fixes

* **addin:** say what the task pane waits for, and why nothing came outside office ([#1355](https://github.com/xability/maidr/issues/1355)) ([3cdf2e6](https://github.com/xability/maidr/commit/3cdf2e669c145956c76c4c1658b9fc2c0acf5f46))
* **plotly:** keep the focus ring on charts that are not plotly ([#1359](https://github.com/xability/maidr/issues/1359)) ([4830dfa](https://github.com/xability/maidr/commit/4830dfa7ab7a911422213e395e4d249660326c03))
* **ui:** stop a host page's smaller root font size from shrinking dialog text ([#1360](https://github.com/xability/maidr/issues/1360)) ([97cce4c](https://github.com/xability/maidr/commit/97cce4c9166e0deb96e50f7c6a52be05b5becf91))


### Features

* **addin:** publish maidr accessible charts, an office add-in for excel, powerpoint and word ([#1352](https://github.com/xability/maidr/issues/1352)) ([9efe786](https://github.com/xability/maidr/commit/9efe7866d214aca75d7ddee3a385526d3c84c0a1))
* **band:** read a percentile band as nested quantiles around its median ([#1356](https://github.com/xability/maidr/issues/1356)) ([6f0e109](https://github.com/xability/maidr/commit/6f0e1095f4e6b69187ad551b48640375940b8843)), closes [#1348](https://github.com/xability/maidr/issues/1348)
* **excel:** read a workbook's native charts in an excel add-in task pane ([#1350](https://github.com/xability/maidr/issues/1350)) ([1566541](https://github.com/xability/maidr/commit/15665416457cce0676b8e8dbdafafbeb2d7c0b33))
* **format:** group large numbers with thousands separators by default ([#1346](https://github.com/xability/maidr/issues/1346)) ([ba44968](https://github.com/xability/maidr/commit/ba44968e316bea24deeb0b0fded674968849f86b))
* **graph:** read a directed graph along its edges, scope by scope ([#1357](https://github.com/xability/maidr/issues/1357)) ([3a77562](https://github.com/xability/maidr/commit/3a77562e0c3bb004fe3410fff43a6091cfe4c7e0)), closes [#1347](https://github.com/xability/maidr/issues/1347)
* **office:** read the charts of powerpoint presentations and word documents in an add-in task pane ([#1351](https://github.com/xability/maidr/issues/1351)) ([1bdc309](https://github.com/xability/maidr/commit/1bdc3092801974ddea04e41018b8bd8307e6e80f))
* **pr:** read a precision-recall curve against its prevalence baseline ([#1353](https://github.com/xability/maidr/issues/1353)) ([f806f7d](https://github.com/xability/maidr/commit/f806f7d33d1bd8e42fc979d251e2ce6b1082998d)), closes [#1349](https://github.com/xability/maidr/issues/1349)

# [4.13.0](https://github.com/xability/maidr/compare/v4.12.0...v4.13.0) (2026-10-02)


### Bug Fixes

* **webmcp:** drop a navigate target an agent kept when the reader switches agent access off ([#1344](https://github.com/xability/maidr/issues/1344)) ([79f4bbb](https://github.com/xability/maidr/commit/79f4bbb08d3a6cb52c31e9ee44b6953071d98353))


### Features

* **webmcp:** let an agent take the reader into the chart when they ask ([#1345](https://github.com/xability/maidr/issues/1345)) ([d5b0758](https://github.com/xability/maidr/commit/d5b075809ccee59f7da0ffcdf6849da6c42609f9))

# [4.12.0](https://github.com/xability/maidr/compare/v4.11.0...v4.12.0) (2026-10-01)


### Bug Fixes

* **bar:** keep the reader's category across layer switches to and from a horizontal bar ([#1335](https://github.com/xability/maidr/issues/1335)) ([b770fe9](https://github.com/xability/maidr/commit/b770fe95d3cd67260b14206e87fabcaf6389cb7b))
* **controller:** keep the reader's place and modes across focus-out ([#1339](https://github.com/xability/maidr/issues/1339)) ([dd3bfe9](https://github.com/xability/maidr/commit/dd3bfe92b41167abbfa037d6c3a930745d6d1e5a)), closes [#1338](https://github.com/xability/maidr/issues/1338)
* repair 30 verified bugs and 5 hot-path costs found in a codebase-wide audit ([#1337](https://github.com/xability/maidr/issues/1337)) ([b3a0944](https://github.com/xability/maidr/commit/b3a094471fd36d88af176d857885f77a812ea46e)), closes [#1004](https://github.com/xability/maidr/issues/1004) [hi#cluster](https://github.com/hi/issues/cluster) [hi#contrast](https://github.com/hi/issues/contrast)


### Features

* **chat:** carry the conversation into follow-up questions ([#1342](https://github.com/xability/maidr/issues/1342)) ([c0ace86](https://github.com/xability/maidr/commit/c0ace8661085baff26d43748e56cc813dc101eba))
* **chat:** send the plot as it was when the question was asked and show it in the chat ([#1340](https://github.com/xability/maidr/issues/1340)) ([2e6f1b0](https://github.com/xability/maidr/commit/2e6f1b0974c996d80dde64b5e50999b292eac57d))
* **keybinding:** change shortcuts in settings and keep the help menu text-only ([#1333](https://github.com/xability/maidr/issues/1333)) ([c47bcb8](https://github.com/xability/maidr/commit/c47bcb81013ebd2158371d3da9b65fda196baac5))
* **webmcp:** let agents list and run the reader's command-palette commands ([#1343](https://github.com/xability/maidr/issues/1343)) ([c17f0a0](https://github.com/xability/maidr/commit/c17f0a02a664ce828cddb7dd9c8aa36950df2561))


### Performance Improvements

* **chat:** send the chart data as a stable, cacheable prefix instead of in every question ([#1341](https://github.com/xability/maidr/issues/1341)) ([e6f1a86](https://github.com/xability/maidr/commit/e6f1a86db0435fee30234d2e99159412d1307cc1))

# [4.11.0](https://github.com/xability/maidr/compare/v4.10.0...v4.11.0) (2026-09-28)


### Bug Fixes

* **echarts:** leave legend icons out of the mark count ([#1316](https://github.com/xability/maidr/issues/1316)) ([99b4944](https://github.com/xability/maidr/commit/99b4944a575e8912c3f2d5bd6d96224f6562a8b2)), closes [#1315](https://github.com/xability/maidr/issues/1315)
* **entry:** ignore an element named maidr in the window.maidr fallback ([#1326](https://github.com/xability/maidr/issues/1326)) ([c3d13c0](https://github.com/xability/maidr/commit/c3d13c04dcfc00b787e2e8f1d44e69f836fa1097))
* **high-contrast:** keep every chart readable when high contrast is on ([#1313](https://github.com/xability/maidr/issues/1313)) ([54150c0](https://github.com/xability/maidr/commit/54150c0d14d66127432781f7926e8360cd8efdd7)), closes [hi#contrast](https://github.com/hi/issues/contrast) [hi#contrast](https://github.com/hi/issues/contrast) [hi#contrast](https://github.com/hi/issues/contrast)
* **lightweight-charts:** warn once per unreadable series and drop a dead catch ([#1323](https://github.com/xability/maidr/issues/1323)) ([e4f0e0d](https://github.com/xability/maidr/commit/e4f0e0d43f3527f0e949d0db137366aeaa8a990a))
* **model:** move up and down between line series that tie at the cursor ([#1306](https://github.com/xability/maidr/issues/1306)) ([dcb2266](https://github.com/xability/maidr/commit/dcb2266253d77adbb0217b973cb69cc9e586e6db)), closes [#1270](https://github.com/xability/maidr/issues/1270)
* **plotly:** keep the text below a Plotly chart instead of behind it ([#1317](https://github.com/xability/maidr/issues/1317)) ([3e942a5](https://github.com/xability/maidr/commit/3e942a591b5e4b46c2dce1f2e162b344b486f6f3))
* **settings:** honour Option+S and Option+C on a Mac ([#1288](https://github.com/xability/maidr/issues/1288)) ([a86a05f](https://github.com/xability/maidr/commit/a86a05f46dcf3d40863f18047794c884e92f2874))
* **settings:** show the agent tools choice in every chart when storage is blocked ([#1297](https://github.com/xability/maidr/issues/1297)) ([ff74ab2](https://github.com/xability/maidr/commit/ff74ab2626b20781533dcd4191b83cbeabed0da3))
* **site:** fix the Firefox and WebKit failures in the scheduled e2e run ([#1320](https://github.com/xability/maidr/issues/1320)) ([c94c472](https://github.com/xability/maidr/commit/c94c47218fed0fa6030b6a0114521d03d64bdb6d))
* skip the DotPad SDK when no display can be adopted, and place highlights on split lines and inline scatter markers ([#1285](https://github.com/xability/maidr/issues/1285)) ([cd81eca](https://github.com/xability/maidr/commit/cd81eca98638abc35f4c52e6ccb069332f9a636f)), closes [#grob](https://github.com/xability/maidr/issues/grob)
* **tactile:** keep the display connected from chart to chart until the reader disconnects ([#1279](https://github.com/xability/maidr/issues/1279)) ([2a0adf3](https://github.com/xability/maidr/commit/2a0adf3a6853abf4d2f1e417a27800c37627972c))


### Features

* **apexcharts:** add an ApexCharts adapter ([#1318](https://github.com/xability/maidr/issues/1318)) ([4640960](https://github.com/xability/maidr/commit/4640960efae269ffc8f618081e8b9cdcae622d13)), closes [#1299](https://github.com/xability/maidr/issues/1299)
* **chat:** support the latest OpenAI, Anthropic and Gemini models ([#1294](https://github.com/xability/maidr/issues/1294)) ([9d14d5a](https://github.com/xability/maidr/commit/9d14d5a839c02fd2a6de34d31206e4cb094fd0a9))
* **description:** explain each chart type in a collapsible guide ([#1276](https://github.com/xability/maidr/issues/1276)) ([8b110af](https://github.com/xability/maidr/commit/8b110af9e224f2fbd19232d10954748531143c80))
* **echarts:** make Apache Superset and Metabase charts accessible ([#1310](https://github.com/xability/maidr/issues/1310)) ([ae8799a](https://github.com/xability/maidr/commit/ae8799a4659eb8a80f93621f7e8fd4144b641986)), closes [#1304](https://github.com/xability/maidr/issues/1304)
* **echarts:** read more of Superset's and Metabase's charts ([#1328](https://github.com/xability/maidr/issues/1328)) ([3c65054](https://github.com/xability/maidr/commit/3c6505475cbee9a168e1a3594fa686ca7d7b4470))
* **help:** group keyboard shortcuts into sections ordered by use ([#1321](https://github.com/xability/maidr/issues/1321)) ([9bea30a](https://github.com/xability/maidr/commit/9bea30a16878ac485210f43e5a78da60b6fe341f))
* **lightweight-charts:** add an adapter for TradingView Lightweight Charts ([#1309](https://github.com/xability/maidr/issues/1309)) ([374fcaa](https://github.com/xability/maidr/commit/374fcaa3957f2a4d46c3e08a7a46be3b805949b2)), closes [#1300](https://github.com/xability/maidr/issues/1300)
* **mui-x-charts:** add an MUI X Charts adapter ([#1308](https://github.com/xability/maidr/issues/1308)) ([1d3fedc](https://github.com/xability/maidr/commit/1d3fedcad2ef466033c34cee6113c3e9f3683afe)), closes [#1301](https://github.com/xability/maidr/issues/1301)
* **mui-x-charts:** read sparklines, gauges, radars and the Pro heatmap, funnel and sankey ([#1325](https://github.com/xability/maidr/issues/1325)) ([b0af85f](https://github.com/xability/maidr/commit/b0af85fbbcae85321a80774b3dd87deca2e7f30a)), closes [#1301](https://github.com/xability/maidr/issues/1301)
* **nivo:** add maidr/nivo adapter for Nivo React charts ([#1312](https://github.com/xability/maidr/issues/1312)) ([55c4870](https://github.com/xability/maidr/commit/55c4870a4af8827cec5cd514d7a052be6632b097)), closes [#1302](https://github.com/xability/maidr/issues/1302)
* **powerbi:** add a power bi custom visual adapter ([#1311](https://github.com/xability/maidr/issues/1311)) ([048d55c](https://github.com/xability/maidr/commit/048d55cec9debf3aeb3af51cf004e44591463a30)), closes [#1305](https://github.com/xability/maidr/issues/1305)
* **powerbi:** add a starter custom visual, e2e coverage and a same-data fast path ([#1329](https://github.com/xability/maidr/issues/1329)) ([7129589](https://github.com/xability/maidr/commit/712958924a7f043962f4c661e93de5f25fa1a82d)), closes [#1305](https://github.com/xability/maidr/issues/1305)
* **tableau:** run MAIDR inside a dashboard as a Dashboard Extension ([#1307](https://github.com/xability/maidr/issues/1307)) ([629c0e2](https://github.com/xability/maidr/commit/629c0e21d369902bdefcf93b6b629b870ae9f2ec)), closes [#933](https://github.com/xability/maidr/issues/933) [#937](https://github.com/xability/maidr/issues/937)
* **tactile:** keep chart shapes intact when zooming, draw canvas charts, and buzz at the braille line ends ([#1278](https://github.com/xability/maidr/issues/1278)) ([3349dc4](https://github.com/xability/maidr/commit/3349dc4f5808c459298d9ee02326f85eee77afa9))
* **uplot:** add uPlot adapter for accessible time-series charts ([#1314](https://github.com/xability/maidr/issues/1314)) ([db9eecf](https://github.com/xability/maidr/commit/db9eecfa04da03f08348221f868b8ac378430a1e)), closes [#1303](https://github.com/xability/maidr/issues/1303)
* **uplot:** read stacked charts, filled areas and the drawn bar width ([#1327](https://github.com/xability/maidr/issues/1327)) ([2c2660f](https://github.com/xability/maidr/commit/2c2660fb45ce699650b1caca4bf44d95e8caa27a)), closes [#1314](https://github.com/xability/maidr/issues/1314) [#1303](https://github.com/xability/maidr/issues/1303)
* **webmcp:** expose charts to in-browser agents as experimental WebMCP tools ([#1295](https://github.com/xability/maidr/issues/1295)) ([ee6c57f](https://github.com/xability/maidr/commit/ee6c57f31b8dd9309470014ed3964ececebf110a))
* **webmcp:** turn agent tools on by default with a reader toggle in settings ([#1296](https://github.com/xability/maidr/issues/1296)) ([8e89591](https://github.com/xability/maidr/commit/8e895919428f32c253d03c2edff6eb6d527bc970))

# [4.10.0](https://github.com/xability/maidr/compare/v4.9.0...v4.10.0) (2026-09-23)


### Bug Fixes

* **line:** read polygon vertices and find a band's samples among ggplot2's alignment vertices ([#1274](https://github.com/xability/maidr/issues/1274)) ([5f4c20a](https://github.com/xability/maidr/commit/5f4c20adc2703447d03cca122e4ffe6db8c5f49b))


### Features

* **model:** keep reading the selector shapes producers already ship, and warn when a layer loses its highlight ([#1275](https://github.com/xability/maidr/issues/1275)) ([86262be](https://github.com/xability/maidr/commit/86262be316da219177aefa72f40ac7cbaf5c1448)), closes [#750](https://github.com/xability/maidr/issues/750) [#991](https://github.com/xability/maidr/issues/991) [#1135](https://github.com/xability/maidr/issues/1135)

# [4.9.0](https://github.com/xability/maidr/compare/v4.8.0...v4.9.0) (2026-09-21)


### Bug Fixes

* **plotly:** scope a choropleth's regions to its own map, not every map ([#1260](https://github.com/xability/maidr/issues/1260)) ([4ef10de](https://github.com/xability/maidr/commit/4ef10debb0a87707b09ff6a8177254b21ea9d78b)), closes [xability/py-maidr#798](https://github.com/xability/py-maidr/issues/798)
* **plotly:** withdraw a subplot selector whose id is not one plotly writes ([#1261](https://github.com/xability/maidr/issues/1261)) ([f8dad97](https://github.com/xability/maidr/commit/f8dad978bdbaa865d3ea25da494910667061d17b)), closes [#1260](https://github.com/xability/maidr/issues/1260) [#1260](https://github.com/xability/maidr/issues/1260)
* **roc:** move between curves at the cursor's rate and sound shared points as a chord ([#1271](https://github.com/xability/maidr/issues/1271)) ([b37aea2](https://github.com/xability/maidr/commit/b37aea2658dabfb622f9c9490ca29a7904e0f8bf))


### Features

* **adapters:** declare where each library's pie starts and which way it runs ([#1272](https://github.com/xability/maidr/issues/1272)) ([575de69](https://github.com/xability/maidr/commit/575de690e0aee61371d20ca8dcb6258f1a91aeb9)), closes [#1268](https://github.com/xability/maidr/issues/1268)
* **docs:** build the site for the origin SITE_ORIGIN names, not always maidr.ai ([#1263](https://github.com/xability/maidr/issues/1263)) ([ca58599](https://github.com/xability/maidr/commit/ca5859904f50097a35d4d9fa3931679349e1b042)), closes [#588](https://github.com/xability/maidr/issues/588) [#588](https://github.com/xability/maidr/issues/588)
* **keybinding:** let a reader change any shortcut from the help menu ([#1265](https://github.com/xability/maidr/issues/1265)) ([ff77112](https://github.com/xability/maidr/commit/ff771128de07b2ccf66eaa37653bd4300054e580)), closes [#189](https://github.com/xability/maidr/issues/189) [#189](https://github.com/xability/maidr/issues/189)
* **model:** read a ROC curve as its own trace, with the area and the best operating point ([#1269](https://github.com/xability/maidr/issues/1269)) ([b035919](https://github.com/xability/maidr/commit/b03591995e8694d45631662d93a674e5d3e8a0ce)), closes [#814](https://github.com/xability/maidr/issues/814) [#814](https://github.com/xability/maidr/issues/814)
* **model:** read a rug as its own trace, so the pitch carries the position ([#1264](https://github.com/xability/maidr/issues/1264)) ([5b2f64c](https://github.com/xability/maidr/commit/5b2f64ce33b390ce8e835bba745725b4dc1499bf)), closes [#1132](https://github.com/xability/maidr/issues/1132) [#814](https://github.com/xability/maidr/issues/814) [xability/py-maidr#605](https://github.com/xability/py-maidr/issues/605) [xability/r-maidr#224](https://github.com/xability/r-maidr/issues/224) [#1132](https://github.com/xability/maidr/issues/1132)
* **pie:** carry a pie's start angle and drawn direction through the grammar ([#1268](https://github.com/xability/maidr/issues/1268)) ([34d2015](https://github.com/xability/maidr/commit/34d2015643b548efa847a988c4609e3b01edd084)), closes [#780](https://github.com/xability/maidr/issues/780) [xability/py-maidr#800](https://github.com/xability/py-maidr/issues/800)
* **settings:** file a prefilled bug report from the About tab ([#1267](https://github.com/xability/maidr/issues/1267)) ([d95d5d6](https://github.com/xability/maidr/commit/d95d5d61a67ea09ddbdf2a66c2faf75b30c72e57))
* **tableau:** follow a mark a user clicks in the viz with MAIDR's cursor ([#1266](https://github.com/xability/maidr/issues/1266)) ([cfd6e00](https://github.com/xability/maidr/commit/cfd6e00a8110a7eeed3490e47e8012389d587413)), closes [#938](https://github.com/xability/maidr/issues/938) [#938](https://github.com/xability/maidr/issues/938)
* **tactile:** load the DotPad SDK from the vendor's repaired tree and add opt-in vendoring ([#1257](https://github.com/xability/maidr/issues/1257)) ([99de79b](https://github.com/xability/maidr/commit/99de79b00f4bb944a878f2a217253594e0dfb33a))
* **tactile:** pin DotPad SDK 3.0.3 and make the pin a shipped, checked record ([#1259](https://github.com/xability/maidr/issues/1259)) ([e03a7d0](https://github.com/xability/maidr/commit/e03a7d0a0ddbd5d8e75b6176e315555364170f1b))

# [4.8.0](https://github.com/xability/maidr/compare/v4.7.0...v4.8.0) (2026-09-14)


### Bug Fixes

* **i18n:** follow a browser that reports only a single language ([#1248](https://github.com/xability/maidr/issues/1248)) ([e692711](https://github.com/xability/maidr/commit/e692711596fdab9994ca8d739a78331fdfc9800e))
* **ui:** carry an extremum's name and position as data instead of splitting its label ([#1254](https://github.com/xability/maidr/issues/1254)) ([0fb06e9](https://github.com/xability/maidr/commit/0fb06e9fa02658fb18ea060a1fe8b434716f31c4)), closes [#1249](https://github.com/xability/maidr/issues/1249)


### Features

* **i18n:** add a language setting and speak Korean everywhere ([#1246](https://github.com/xability/maidr/issues/1246)) ([b6b283a](https://github.com/xability/maidr/commit/b6b283a33cc1ad4e1185847d4222dbf62ddb554e))
* **i18n:** ship every language but English as a locale pack ([#1252](https://github.com/xability/maidr/issues/1252)) ([e510d03](https://github.com/xability/maidr/commit/e510d0368e081ce6832d03c8f068ddd4213a64fb))
* **i18n:** speak Japanese, Chinese, Spanish, German, French, Italian, and Hindi ([#1250](https://github.com/xability/maidr/issues/1250)) ([e16638e](https://github.com/xability/maidr/commit/e16638eb385206230a0abbbaba9782348399d46a))
* **keybinding:** answer an unassigned key instead of doing nothing ([#1244](https://github.com/xability/maidr/issues/1244)) ([b2ee80f](https://github.com/xability/maidr/commit/b2ee80f4e61b8ac92f10f40ce60f579e62c26197))
* **ui:** read the description table the way the chart's author asked ([#1245](https://github.com/xability/maidr/issues/1245)) ([3fb76f4](https://github.com/xability/maidr/commit/3fb76f43df1b79b12bb51bbaaeebc153925df832))

# [4.7.0](https://github.com/xability/maidr/compare/v4.6.0...v4.7.0) (2026-09-07)


### Bug Fixes

* **anychart:** stamp multi-series marks and heatmap cells where they actually are ([#1231](https://github.com/xability/maidr/issues/1231)) ([98c07ed](https://github.com/xability/maidr/commit/98c07ed93d5f1de9eb7662a8519fc07c695d3d3f))
* **candlestick:** use one row/col frame in both orientations ([#1218](https://github.com/xability/maidr/issues/1218)) ([8a9384f](https://github.com/xability/maidr/commit/8a9384fa7a40ad37ff9d5d5ac6186d9073bd8c4e))
* **chartjs:** resolve the highlights and x values the adapters were getting wrong ([#1227](https://github.com/xability/maidr/issues/1227)) ([7de5919](https://github.com/xability/maidr/commit/7de59190efe16c59b7c283af07cb0da5de5c4a9f))
* **chat:** report an empty model reply as a failure, and three more chat defects ([#1224](https://github.com/xability/maidr/issues/1224)) ([c792158](https://github.com/xability/maidr/commit/c79215871c258bfa20e447cceeaa8e351d522c2a))
* **command:** announce the reader's real position and hand the rotor back when leaving a trace ([#1219](https://github.com/xability/maidr/issues/1219)) ([d77521a](https://github.com/xability/maidr/commit/d77521ad4597730d596b9419a3888bb042166c22))
* **command:** read the violin position from the navigation frame, not the pan ([#1223](https://github.com/xability/maidr/issues/1223)) ([f97b693](https://github.com/xability/maidr/commit/f97b6936f702f72299f9bf467f67e62964f832e3))
* **d3:** rebind after a remount, and seven more defects in the d3 adapter ([#1225](https://github.com/xability/maidr/issues/1225)) ([c82b70d](https://github.com/xability/maidr/commit/c82b70d17fcb9d76569d528c91d0ce30a9ada4f1))
* **echarts:** keep a segmented bar's gaps, so later categories are not shifted left ([#1232](https://github.com/xability/maidr/issues/1232)) ([0dd21a6](https://github.com/xability/maidr/commit/0dd21a637e1e7237b419ea2ec87cb1499428abd3))
* **highlight:** read a line's stroke width from the element that has one ([#1229](https://github.com/xability/maidr/issues/1229)) ([ce5511c](https://github.com/xability/maidr/commit/ce5511ce6e5d0c96b44755f6b36cd468560c51fc)), closes [hi#contrast](https://github.com/hi/issues/contrast) [hi#contrast](https://github.com/hi/issues/contrast)
* **model:** navigation and announcement correctness across the trace types ([#1220](https://github.com/xability/maidr/issues/1220)) ([6b35fae](https://github.com/xability/maidr/commit/6b35fae436621fbf7a86cb8366bd1aef73e4ae97))
* **model:** rebuild cached pointer geometry when the viewport moves ([#1237](https://github.com/xability/maidr/issues/1237)) ([d76dd61](https://github.com/xability/maidr/commit/d76dd6178bc2d18741264d10c3ac508ffb441a0f))
* **model:** remove every hidden highlight clone on dispose and stop truncating caller data ([#1217](https://github.com/xability/maidr/issues/1217)) ([9e57bef](https://github.com/xability/maidr/commit/9e57bef9ab3e1d4aa87052bc1b75cc824b2c05c5))
* **model:** stop reading a null gap as a measured zero ([#1214](https://github.com/xability/maidr/issues/1214)) ([7d5e955](https://github.com/xability/maidr/commit/7d5e955d5592bc28dd297208527783a2f9d30f18))
* **model:** tolerate empty and degenerate data without throwing or hanging ([#1216](https://github.com/xability/maidr/issues/1216)) ([7012efa](https://github.com/xability/maidr/commit/7012efa3beef704a37d575dd4d8cfb8be7f7cc23))
* **scatter:** announce a streamed point where the trace actually keeps it ([#1226](https://github.com/xability/maidr/issues/1226)) ([9fd8315](https://github.com/xability/maidr/commit/9fd8315c70637f84c5b263fd9413d0543709121e))
* **service:** sound the data tones a suspended context swallowed, and six more service defects ([#1221](https://github.com/xability/maidr/issues/1221)) ([ffa6cc2](https://github.com/xability/maidr/commit/ffa6cc23094900fdf4fc08957ee407ca09998780))
* **tableau:** leave a cell the view never drew as null, not zero ([#1234](https://github.com/xability/maidr/issues/1234)) ([61edcc5](https://github.com/xability/maidr/commit/61edcc568aae755d724e0e04e41f69ca864b1b90))
* **tactile:** let the queued blank frames reach the display before releasing it ([#1230](https://github.com/xability/maidr/issues/1230)) ([3016499](https://github.com/xability/maidr/commit/301649990e644a28f17cd16b08b83e1e95f207bc))
* **ui:** make the settings dialog's blocked save explain itself ([#1242](https://github.com/xability/maidr/issues/1242)) ([3fc0d94](https://github.com/xability/maidr/commit/3fc0d9475c12dbf6458491d8b7de48624ef0059b))
* **ui:** stop the extrema dialog corrupting numbers and double-announcing ([#1233](https://github.com/xability/maidr/issues/1233)) ([72341ed](https://github.com/xability/maidr/commit/72341ed34f790221fc16408f01e9d6da963fcc10))


### Features

* **tactile:** draw the chart on a DotPad tactile display ([#1131](https://github.com/xability/maidr/issues/1131)) ([b1ab76b](https://github.com/xability/maidr/commit/b1ab76bce65ffc3ea87eca7f893e5b698cc1f7fc))
* **ui:** describe every layer of a subplot, and fix what `d` left out ([#1243](https://github.com/xability/maidr/issues/1243)) ([9450974](https://github.com/xability/maidr/commit/945097440dd0b386d950b5575d91c0fd3c283f5b))
* **ui:** split the settings dialog into tabs ([#1241](https://github.com/xability/maidr/issues/1241)) ([3cffa18](https://github.com/xability/maidr/commit/3cffa1830f5265f82690b31f334937b3c64ec9b5))


### Performance Improvements

* **model:** leave pointer-hover centres for the first hover in five more traces ([#1240](https://github.com/xability/maidr/issues/1240)) ([b4f5edc](https://github.com/xability/maidr/commit/b4f5edc55f91321a6b42b1d0d544f09f329b98d2)), closes [#1237](https://github.com/xability/maidr/issues/1237) [#1238](https://github.com/xability/maidr/issues/1238) [#1237](https://github.com/xability/maidr/issues/1237)
* **model:** read a chart's derived geometry before drawing any of it ([#1239](https://github.com/xability/maidr/issues/1239)) ([12ecc89](https://github.com/xability/maidr/commit/12ecc89dacb45a2cbe615b6d91f7a48a1b487579)), closes [#1188](https://github.com/xability/maidr/issues/1188) [hi#contrast](https://github.com/hi/issues/contrast) [#1238](https://github.com/xability/maidr/issues/1238)
* **model:** stop paying quadratic and duplicated work while building a trace ([#1238](https://github.com/xability/maidr/issues/1238)) ([27dd89b](https://github.com/xability/maidr/commit/27dd89bcbc6f6271b0b008d6bc3d6f6ac9c32761))
* **model:** stop rebuilding the whole trace state to answer one question per keypress ([#1236](https://github.com/xability/maidr/issues/1236)) ([13c5525](https://github.com/xability/maidr/commit/13c5525af3972c5ffe03864e49274bed7c245116))

# [4.6.0](https://github.com/xability/maidr/compare/v4.5.0...v4.6.0) (2026-08-31)


### Bug Fixes

* **adapters:** read a chart drawn sideways as one, across every oriented trace type ([#1209](https://github.com/xability/maidr/issues/1209)) ([b97f379](https://github.com/xability/maidr/commit/b97f3791dcde5bb9f47c3f9688683705453648d5))
* **chartjs:** bind after the first update, so a box plot, violin or error bar is read at all ([#1210](https://github.com/xability/maidr/issues/1210)) ([6ca7364](https://github.com/xability/maidr/commit/6ca736426237d65982fa63a49c39338ac0ac2f05))
* **echarts:** give the theme river the outline it can have ([#1207](https://github.com/xability/maidr/issues/1207)) ([651e05b](https://github.com/xability/maidr/commit/651e05bd91ef5ee3a3b5ca13a87ec80ccd407982))
* **echarts:** publish the two series types the adapter gained ([#1200](https://github.com/xability/maidr/issues/1200)) ([73408de](https://github.com/xability/maidr/commit/73408de12d6cc5af44fce017064592325e477051)), closes [#1195](https://github.com/xability/maidr/issues/1195)
* **funnel:** read a funnel by the direction its magnitude runs ([#1211](https://github.com/xability/maidr/issues/1211)) ([79c8315](https://github.com/xability/maidr/commit/79c8315d7117f6c10e2772b6d5f7a9b1de76640d))
* **heatmap:** let a grid say a cell has no value instead of reading it as zero ([#1192](https://github.com/xability/maidr/issues/1192)) ([15bb62c](https://github.com/xability/maidr/commit/15bb62cfcb929264ee791a94a4a6cb29a9137908))
* **parallel:** scale and place a value by the axis its point names, not by its column ([#1183](https://github.com/xability/maidr/issues/1183)) ([00863eb](https://github.com/xability/maidr/commit/00863ebcd62d73d888062e97c47744d454bfae05))


### Features

* **amcharts:** name a Tree and a Pack after the painting on the page ([#1159](https://github.com/xability/maidr/issues/1159)) ([9f6102c](https://github.com/xability/maidr/commit/9f6102c496b9395fd60f67cba8e9001303adf15e))
* **anychart:** read a circle packing as the hierarchy it draws ([#1172](https://github.com/xability/maidr/issues/1172)) ([c4beb56](https://github.com/xability/maidr/commit/c4beb56eea954387ca052107d727d7eb39bf31c9)), closes [#1171](https://github.com/xability/maidr/issues/1171) [#1171](https://github.com/xability/maidr/issues/1171)
* **anychart:** read a sunburst as the hierarchy it draws ([#1171](https://github.com/xability/maidr/issues/1171)) ([57ae4df](https://github.com/xability/maidr/commit/57ae4dfed7fc15de49871b2e99e13033c933e429)), closes [#1170](https://github.com/xability/maidr/issues/1170)
* **candlestick:** let a price chart record no opening price ([#1189](https://github.com/xability/maidr/issues/1189)) ([5ad3eb9](https://github.com/xability/maidr/commit/5ad3eb9c307c2de3eb8f64d9fc79f3829ccbe0ea)), closes [#1140](https://github.com/xability/maidr/issues/1140) [#1047](https://github.com/xability/maidr/issues/1047) [hi#low-close](https://github.com/hi/issues/low-close)
* **chartjs:** read a funnel as the stages it draws ([#1179](https://github.com/xability/maidr/issues/1179)) ([fcc5058](https://github.com/xability/maidr/commit/fcc505843698255368d36be0d8904eca39c4d2d3)), closes [#1178](https://github.com/xability/maidr/issues/1178)
* **chartjs:** read the error-bar controllers as the intervals they draw ([#1177](https://github.com/xability/maidr/issues/1177)) ([307c433](https://github.com/xability/maidr/commit/307c43357420bdca4fe2a13c92fcf74787b47a55)), closes [#1176](https://github.com/xability/maidr/issues/1176)
* **chartjs:** read the geo controllers as the maps they draw ([#1180](https://github.com/xability/maidr/issues/1180)) ([e616b64](https://github.com/xability/maidr/commit/e616b64a0a4ab444eb8b6f56ac2cf9640f1e6185))
* **chartjs:** read the graph controllers as the hierarchy or graph they draw ([#1181](https://github.com/xability/maidr/issues/1181)) ([5588b07](https://github.com/xability/maidr/commit/5588b07e6d5651d99e61e33e762d550f715eff83))
* **chartjs:** read the pcp controllers as the parallel coordinates they draw ([#1185](https://github.com/xability/maidr/issues/1185)) ([1e16500](https://github.com/xability/maidr/commit/1e16500edddfde9615103192428776fe95d1a7da)), closes [#1178](https://github.com/xability/maidr/issues/1178) [#1182](https://github.com/xability/maidr/issues/1182)
* **echarts:** add an adapter for cartesian ECharts charts ([#1196](https://github.com/xability/maidr/issues/1196)) ([2cc6072](https://github.com/xability/maidr/commit/2cc607220b7875c41dc1950c5fd29fa0c9e3bc2a)), closes [#1197](https://github.com/xability/maidr/issues/1197)
* **echarts:** read a box plot, without the outline it cannot give ([#1206](https://github.com/xability/maidr/issues/1206)) ([25abc83](https://github.com/xability/maidr/commit/25abc83ce7fe29a0bbc58914c10e1a46dbd55cce))
* **echarts:** read a heat grid and a price chart ([#1199](https://github.com/xability/maidr/issues/1199)) ([24996b7](https://github.com/xability/maidr/commit/24996b7d29030580e7772a586e489bbfd99de989)), closes [#1191](https://github.com/xability/maidr/issues/1191)
* **echarts:** read a pictorial bar as the bar it is ([#1202](https://github.com/xability/maidr/issues/1202)) ([aa58b19](https://github.com/xability/maidr/commit/aa58b19701f5e82fe20528d84c8c820b5ca019ca))
* **echarts:** read a pie, a funnel and a gauge ([#1198](https://github.com/xability/maidr/issues/1198)) ([8a7e42e](https://github.com/xability/maidr/commit/8a7e42e9e4347847b1260c2ca6403f8da40bb099))
* **echarts:** read a radar, whose outline is a stroke not a fill ([#1205](https://github.com/xability/maidr/issues/1205)) ([0395b46](https://github.com/xability/maidr/commit/0395b4628da930d5e8148b60e114e4271f80f56b)), closes [#111199](https://github.com/xability/maidr/issues/111199) [#229922](https://github.com/xability/maidr/issues/229922) [#dbdee4](https://github.com/xability/maidr/issues/dbdee4) [#cfd2d7](https://github.com/xability/maidr/issues/cfd2d7)
* **echarts:** read the hierarchies and the graphs ([#1201](https://github.com/xability/maidr/issues/1201)) ([a1bbeda](https://github.com/xability/maidr/commit/a1bbeda78aa7fe65154d4c239a97d86441742599)), closes [#1195](https://github.com/xability/maidr/issues/1195) [#fff](https://github.com/xability/maidr/issues/fff) [#1195](https://github.com/xability/maidr/issues/1195)
* **echarts:** read the theme rivers and the parallel coordinates ([#1203](https://github.com/xability/maidr/issues/1203)) ([581f0ce](https://github.com/xability/maidr/commit/581f0ceb1e85f72166ea8e1bd89caa361552eb86)), closes [#1182](https://github.com/xability/maidr/issues/1182)
* **google-charts:** read a BubbleChart as the scatter it draws ([#1175](https://github.com/xability/maidr/issues/1175)) ([676feb2](https://github.com/xability/maidr/commit/676feb207711fc53388d3486ebf63259982733ab)), closes [#1174](https://github.com/xability/maidr/issues/1174)
* **google-charts:** read a Calendar as the heat grid it draws ([#1194](https://github.com/xability/maidr/issues/1194)) ([fdd5dda](https://github.com/xability/maidr/commit/fdd5dda06495e6e3aad82ed0225e6e61565fd2a1)), closes [#1174](https://github.com/xability/maidr/issues/1174)
* **google-charts:** read an OrgChart as the hierarchy it is, not as a graph ([#1167](https://github.com/xability/maidr/issues/1167)) ([170b401](https://github.com/xability/maidr/commit/170b401b2641c4718260176232c65af902190af4)), closes [#1158](https://github.com/xability/maidr/issues/1158)
* **grammar:** name a hierarchy drawn as linked boxes a tree, not a treemap ([#1158](https://github.com/xability/maidr/issues/1158)) ([eb6662e](https://github.com/xability/maidr/commit/eb6662ead2431d706f9b3eb3a0f6497e53b4fae6))
* **grammar:** name a scatter whose marks are not its observations a sunflower ([#1161](https://github.com/xability/maidr/issues/1161)) ([4d0639a](https://github.com/xability/maidr/commit/4d0639afe78cae306158af3030d682af9746a115))
* **highcharts:** read a treegraph and a packed bubble as the hierarchies they are ([#1165](https://github.com/xability/maidr/issues/1165)) ([f32a576](https://github.com/xability/maidr/commit/f32a576340fbc4f4303f06b4009d3b2f86bdc464)), closes [#1158](https://github.com/xability/maidr/issues/1158)
* **highcharts:** read an item chart as the pie it is drawn from ([#1173](https://github.com/xability/maidr/issues/1173)) ([aa39077](https://github.com/xability/maidr/commit/aa39077dfe2ecefeac4fb0fe503ad4e6747d9495)), closes [#1138](https://github.com/xability/maidr/issues/1138) [#1138](https://github.com/xability/maidr/issues/1138)
* **highcharts:** read an organization chart as the hierarchy it draws ([#1157](https://github.com/xability/maidr/issues/1157)) ([6362fba](https://github.com/xability/maidr/commit/6362fba14561fd327fec1b1075b23874bc1bbb2c)), closes [#1153](https://github.com/xability/maidr/issues/1153) [#1153](https://github.com/xability/maidr/issues/1153)
* **highcharts:** read mappoint and mapbubble as the placed markers they draw ([#1187](https://github.com/xability/maidr/issues/1187)) ([beaf39e](https://github.com/xability/maidr/commit/beaf39e482933e45d8f69f9d94f3d5d49ca1f0f6))
* **observable:** read a Plot.tree as the hierarchy it draws ([#1169](https://github.com/xability/maidr/issues/1169)) ([d92fdbf](https://github.com/xability/maidr/commit/d92fdbf64c0534025c9742628aea8234792190f7)), closes [#1168](https://github.com/xability/maidr/issues/1168)
* **vegalite:** name a regression or loess curve a smooth, not a line ([#1163](https://github.com/xability/maidr/issues/1163)) ([195f8de](https://github.com/xability/maidr/commit/195f8dec876d62de7cded9dd5dc784aae12d78c7))

# [4.5.0](https://github.com/xability/maidr/compare/v4.4.0...v4.5.0) (2026-08-24)


### Bug Fixes

* **amcharts:** divide a 100% stack by its category totals ([#968](https://github.com/xability/maidr/issues/968)) ([9a48f28](https://github.com/xability/maidr/commit/9a48f2840284f1a62052ccf9e59d5419ad849cec)), closes [#964](https://github.com/xability/maidr/issues/964) [#966](https://github.com/xability/maidr/issues/966)
* **amcharts:** emit a heatmap top row first so ArrowUp moves up ([#982](https://github.com/xability/maidr/issues/982)) ([8a01517](https://github.com/xability/maidr/commit/8a01517f1fb0f4d7eac72fe9e12888e24809a229)), closes [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980)
* **amcharts:** read a bar, line, area or step drawn on an inversed axis in drawn order ([#1038](https://github.com/xability/maidr/issues/1038)) ([d592104](https://github.com/xability/maidr/commit/d592104ba24e6db401e4057da7f22622d6e8751d)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035) [#1024](https://github.com/xability/maidr/issues/1024) [#1037](https://github.com/xability/maidr/issues/1037)
* **anychart:** read a bar chart in the order its scale draws it ([#1022](https://github.com/xability/maidr/issues/1022)) ([e051493](https://github.com/xability/maidr/commit/e0514934406727465ebe791c9ccc11821d6d348e)), closes [#1021](https://github.com/xability/maidr/issues/1021)
* **anychart:** read a line or area on an inverted scale in drawn order ([#1036](https://github.com/xability/maidr/issues/1036)) ([be011fb](https://github.com/xability/maidr/commit/be011fb71ec248f31ad8931fe39d975750e5474e)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035)
* **bar:** let a per-bar selector list reach the highlight ([#991](https://github.com/xability/maidr/issues/991)) ([352f98b](https://github.com/xability/maidr/commit/352f98bdca6b02b9104b59431c35fd48751a9abd)), closes [#988](https://github.com/xability/maidr/issues/988) [#990](https://github.com/xability/maidr/issues/990)
* **chartjs:** order a chart's bar categories by the axis, not by the data ([#1016](https://github.com/xability/maidr/issues/1016)) ([9cf4c2b](https://github.com/xability/maidr/commit/9cf4c2b36157c7f78197472e2848400fb709831a)), closes [#1015](https://github.com/xability/maidr/issues/1015)
* **chartjs:** order a matrix chart's columns by the axis, not by the data ([#1011](https://github.com/xability/maidr/issues/1011)) ([0ba1634](https://github.com/xability/maidr/commit/0ba1634c3fee8045f6af99c47256ef2a6cf002fa)), closes [#1008](https://github.com/xability/maidr/issues/1008)
* **chartjs:** order a matrix chart's rows by its scale, top first ([#976](https://github.com/xability/maidr/issues/976)) ([57b4a28](https://github.com/xability/maidr/commit/57b4a28b75e5bd6edd3d65706bfaccc891e9bbdc)), closes [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975)
* **chartjs:** outline the bar a reversed axis chart is announcing ([#1025](https://github.com/xability/maidr/issues/1025)) ([f91da75](https://github.com/xability/maidr/commit/f91da750566cf883bc399649ce5ed9242dce44df)), closes [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024)
* **chartjs:** read a boxplot from the plugin's parse, and read a violin at all ([#1050](https://github.com/xability/maidr/issues/1050)) ([0da368f](https://github.com/xability/maidr/commit/0da368f2452a25ba83f5548cbfc0e2b074634979)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035) [#1024](https://github.com/xability/maidr/issues/1024) [#1037](https://github.com/xability/maidr/issues/1037) [#987](https://github.com/xability/maidr/issues/987) [#989](https://github.com/xability/maidr/issues/989) [#985](https://github.com/xability/maidr/issues/985) [#1039](https://github.com/xability/maidr/issues/1039) [#1020](https://github.com/xability/maidr/issues/1020) [#1040](https://github.com/xability/maidr/issues/1040) [#1042](https://github.com/xability/maidr/issues/1042) [#1044](https://github.com/xability/maidr/issues/1044) [#788](https://github.com/xability/maidr/issues/788) [#788](https://github.com/xability/maidr/issues/788) [#1046](https://github.com/xability/maidr/issues/1046) [#1049](https://github.com/xability/maidr/issues/1049)
* **chartjs:** read a line in the order its reversed axis draws it ([#1030](https://github.com/xability/maidr/issues/1030)) ([8a3e7ae](https://github.com/xability/maidr/commit/8a3e7ae522b6edbf9c76a0a167df3193f6a7a17c)), closes [#1029](https://github.com/xability/maidr/issues/1029)
* **d3:** read a line or area drawn right to left in drawn order ([#1045](https://github.com/xability/maidr/issues/1045)) ([f84356e](https://github.com/xability/maidr/commit/f84356e573d841ee1e666a8dd52cadf1c3259ca4)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035) [#1024](https://github.com/xability/maidr/issues/1024) [#1037](https://github.com/xability/maidr/issues/1037) [#987](https://github.com/xability/maidr/issues/987) [#989](https://github.com/xability/maidr/issues/989) [#985](https://github.com/xability/maidr/issues/985) [#1039](https://github.com/xability/maidr/issues/1039) [#1020](https://github.com/xability/maidr/issues/1020) [#1040](https://github.com/xability/maidr/issues/1040) [#1042](https://github.com/xability/maidr/issues/1042) [#1044](https://github.com/xability/maidr/issues/1044)
* **focus:** check that the host actually took focus before calling it done ([#1121](https://github.com/xability/maidr/issues/1121)) ([67f2a85](https://github.com/xability/maidr/commit/67f2a85ef6fa83c2cb26b29751b1726a0eb8b30a))
* **focus:** give a framed chart a way back to the page that embeds it ([#1111](https://github.com/xability/maidr/issues/1111)) ([c92e821](https://github.com/xability/maidr/commit/c92e821941de6c87514313b6de7f5dfb3c4447fc))
* **google-charts:** emit horizontal bar layers the way the core reads them ([#957](https://github.com/xability/maidr/issues/957)) ([ca0bb78](https://github.com/xability/maidr/commit/ca0bb78e675fbd166097c596821daf472ff845ad)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950)
* **google-charts:** stop labelling a stack's magnitude with the band's word ([#962](https://github.com/xability/maidr/issues/962)) ([f8e7704](https://github.com/xability/maidr/commit/f8e770486c8add30521c31b722520dd0d836fbbc)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950)
* **highcharts:** emit a heatmap top row first so ArrowUp moves up ([#975](https://github.com/xability/maidr/issues/975)) ([901f4f2](https://github.com/xability/maidr/commit/901f4f2c3a655a6d7609522a21d37d89104ec6ac)), closes [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972)
* **highcharts:** name every segmented cell so a zero cannot shift the rest ([#1005](https://github.com/xability/maidr/issues/1005)) ([10dee9a](https://github.com/xability/maidr/commit/10dee9ae952f26f714013665865646bda54700ad))
* **highcharts:** order a heatmap's columns by the axis, not by the data ([#1009](https://github.com/xability/maidr/issues/1009)) ([b89b54d](https://github.com/xability/maidr/commit/b89b54da7f46ae3a74a1640f8e8945d370ca6d9e)), closes [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971)
* **highcharts:** order a reversed bar axis the way the chart draws it ([#1000](https://github.com/xability/maidr/issues/1000)) ([200a8a1](https://github.com/xability/maidr/commit/200a8a1689d4814391d2beadbee71a5b619bc781)), closes [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994)
* **highcharts:** re-pair a bell curve on a reversed axis ([#1155](https://github.com/xability/maidr/issues/1155)) ([c9a17f9](https://github.com/xability/maidr/commit/c9a17f970d6263eaac68fc15c2cd433e353120dd)), closes [#1007](https://github.com/xability/maidr/issues/1007) [#1150](https://github.com/xability/maidr/issues/1150) [#1151](https://github.com/xability/maidr/issues/1151)
* **highcharts:** read a category axis' labels from where Highcharts put them ([#1148](https://github.com/xability/maidr/issues/1148)) ([b80b9f3](https://github.com/xability/maidr/commit/b80b9f3b6c6097e49ae4d89c482f1bce636a49e4))
* **highcharts:** read a line in the order its reversed axis draws it ([#1026](https://github.com/xability/maidr/issues/1026)) ([cfeb2be](https://github.com/xability/maidr/commit/cfeb2be0b2e1030d514d905788b87245994d0b03)), closes [#1007](https://github.com/xability/maidr/issues/1007)
* **highcharts:** read bar + inverted as one flip, not two ([#999](https://github.com/xability/maidr/issues/999)) ([7dbb446](https://github.com/xability/maidr/commit/7dbb44699508a85fe736a6e142a3268f9f86dd43))
* **live-data:** refuse a setData payload that is not a figure ([#1028](https://github.com/xability/maidr/issues/1028)) ([1f6ce8c](https://github.com/xability/maidr/commit/1f6ce8c0db3d25e951b72bf110df0e26f50db561)), closes [#956](https://github.com/xability/maidr/issues/956)
* **model:** give every grid cell a subplot number, not only the drawn ones ([#1086](https://github.com/xability/maidr/issues/1086)) ([163974a](https://github.com/xability/maidr/commit/163974a37d8028d0cc2261c0c30c94178882d425))
* **model:** say when an axis never moves in four more range stats ([#1137](https://github.com/xability/maidr/issues/1137)) ([4103901](https://github.com/xability/maidr/commit/410390160d998682c31626d5357be0ed1ad8c2f9)), closes [#1134](https://github.com/xability/maidr/issues/1134) [#1136](https://github.com/xability/maidr/issues/1136)
* **model:** stop one malformed subplot from taking down the whole figure ([#1077](https://github.com/xability/maidr/issues/1077)) ([8267920](https://github.com/xability/maidr/commit/826792035852ca0fe1e33159c311ad7350172f46))
* **observable:** read an area's band as a value only when its floor is a base ([#1095](https://github.com/xability/maidr/issues/1095)) ([5233c84](https://github.com/xability/maidr/commit/5233c84e4448cbdd162a411189aa730c044d7a50)), closes [#788](https://github.com/xability/maidr/issues/788)
* **observable:** recognise a box plot by what Plot drew, not by where its parts sit ([#1090](https://github.com/xability/maidr/issues/1090)) ([d3b253f](https://github.com/xability/maidr/commit/d3b253f34e9c2174c9ac39843f260e574f5b0f63))
* **observable:** refuse a series Plot drew in pieces instead of reading its pieces as data ([#1091](https://github.com/xability/maidr/issues/1091)) ([bc4feb8](https://github.com/xability/maidr/commit/bc4feb83fa0f8b0089853c237e3edb8253c32557))
* **plotly, google-charts:** read a line or area on a reversed axis in drawn order ([#1041](https://github.com/xability/maidr/issues/1041)) ([d380a0d](https://github.com/xability/maidr/commit/d380a0df777ec97f280aa0ca7852d90e361cd0ed)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035) [#1024](https://github.com/xability/maidr/issues/1024) [#1037](https://github.com/xability/maidr/issues/1037) [#987](https://github.com/xability/maidr/issues/987) [#989](https://github.com/xability/maidr/issues/989) [#985](https://github.com/xability/maidr/issues/985) [#1039](https://github.com/xability/maidr/issues/1039) [#1020](https://github.com/xability/maidr/issues/1020) [#1040](https://github.com/xability/maidr/issues/1040)
* **plotly:** do not build a scatter grid from a log axis ([#970](https://github.com/xability/maidr/issues/970)) ([e95c0fd](https://github.com/xability/maidr/commit/e95c0fd19485e07cbf61b777319c656bef1456a7))
* **plotly:** emit a heatmap top row first so ArrowUp moves up ([#972](https://github.com/xability/maidr/issues/972)) ([651d4b5](https://github.com/xability/maidr/commit/651d4b53561cfc8b2b856c34f193d9183c627b84))
* **plotly:** read a bar chart in the order plotly draws it ([#988](https://github.com/xability/maidr/issues/988)) ([501b54c](https://github.com/xability/maidr/commit/501b54c3632820c1a5759d9b3978289902805f4d))
* **plotly:** read a dodged or stacked bar chart in the order it is drawn ([#992](https://github.com/xability/maidr/issues/992)) ([9125437](https://github.com/xability/maidr/commit/91254374eb25ab5ed7a7d14a17731306ba010640)), closes [#989](https://github.com/xability/maidr/issues/989)
* **plotly:** read a heatmap in the order plotly draws it ([#986](https://github.com/xability/maidr/issues/986)) ([9b9e72f](https://github.com/xability/maidr/commit/9b9e72f9cd85256e30b96c27de70d2a4c1ed5d93))
* **plotly:** scope a bar-family selector to its own trace group ([#996](https://github.com/xability/maidr/issues/996)) ([a61da68](https://github.com/xability/maidr/commit/a61da689a21f7cc0c448a97aac0fd7aaeb10c5eb)), closes [#993](https://github.com/xability/maidr/issues/993)
* **recharts, google-charts:** read a chart in the order its reversed axis draws it ([#1023](https://github.com/xability/maidr/issues/1023)) ([138746f](https://github.com/xability/maidr/commit/138746f66ca0de36c25d94c984695dddef5f2f98)), closes [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020)
* **recharts:** divide a normalized bar layer by its category totals ([#964](https://github.com/xability/maidr/issues/964)) ([c9d9162](https://github.com/xability/maidr/commit/c9d9162b7ee8ba491fa84fcf377c1c0705d2b483)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133)
* **recharts:** emit horizontal bar layers the way the core reads them ([#959](https://github.com/xability/maidr/issues/959)) ([a960814](https://github.com/xability/maidr/commit/a960814e7edbc2b27f4b65fc3e51d85bb757dda4)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950)
* **recharts:** read a line in the order its reversed axis draws it ([#1032](https://github.com/xability/maidr/issues/1032)) ([8b15e72](https://github.com/xability/maidr/commit/8b15e7254461101f8f31697625d679cb83069e67)), closes [#1007](https://github.com/xability/maidr/issues/1007) [#1031](https://github.com/xability/maidr/issues/1031)
* **ridgeline:** stop announcing an orientation the trace never reads ([#1027](https://github.com/xability/maidr/issues/1027)) ([ad93fb3](https://github.com/xability/maidr/commit/ad93fb380ace534982179dfe70f9bb26f12f64b2)), closes [#949](https://github.com/xability/maidr/issues/949)
* **scatter:** say when an axis never moves instead of printing "0 to 0" ([#1134](https://github.com/xability/maidr/issues/1134)) ([5efbb3d](https://github.com/xability/maidr/commit/5efbb3d6732bfcbf477b4200e2693af07e254d8b)), closes [#1132](https://github.com/xability/maidr/issues/1132)
* **segmented:** stop the mark's tag deciding how a layer pairs with the DOM ([#1135](https://github.com/xability/maidr/issues/1135)) ([4c5ccd5](https://github.com/xability/maidr/commit/4c5ccd5573c1407e82fe001aecd6c7c52da866fd)), closes [#1003](https://github.com/xability/maidr/issues/1003)
* **vegalite:** divide a stack:normalize bar by its category totals ([#966](https://github.com/xability/maidr/issues/966)) ([2ac8840](https://github.com/xability/maidr/commit/2ac884097a11447e43c7b064898ccbaac981355a)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133)
* **vegalite:** follow the axis for every line-shaped layer, not only a line ([#1043](https://github.com/xability/maidr/issues/1043)) ([d138d27](https://github.com/xability/maidr/commit/d138d27bd2d3642644a4dda22a1797b659a6c07d)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035) [#1024](https://github.com/xability/maidr/issues/1024) [#1037](https://github.com/xability/maidr/issues/1037) [#987](https://github.com/xability/maidr/issues/987) [#989](https://github.com/xability/maidr/issues/989) [#985](https://github.com/xability/maidr/issues/985) [#1039](https://github.com/xability/maidr/issues/1039) [#1020](https://github.com/xability/maidr/issues/1020) [#1040](https://github.com/xability/maidr/issues/1040) [#1042](https://github.com/xability/maidr/issues/1042)
* **vegalite:** give a layered spec's layers the data written above them ([#1127](https://github.com/xability/maidr/issues/1127)) ([4ad8860](https://github.com/xability/maidr/commit/4ad88600acf4d75bda343214036c7d8e94a8042f)), closes [#1126](https://github.com/xability/maidr/issues/1126)
* **vegalite:** order a heatmap's rows by the axis, not by the data ([#979](https://github.com/xability/maidr/issues/979)) ([68b2257](https://github.com/xability/maidr/commit/68b2257d99d933295e44cf5ae07e041d05fd777d)), closes [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976)
* **vegalite:** order segmented bar columns by the axis, not the data ([#998](https://github.com/xability/maidr/issues/998)) ([1ac193f](https://github.com/xability/maidr/commit/1ac193f8f1378d8c0b208fac28107a67fab7b346))
* **victory:** read a chart in the order an inverted axis draws it ([#1019](https://github.com/xability/maidr/issues/1019)) ([234dbba](https://github.com/xability/maidr/commit/234dbbab94f1b0c063e371716e8b213e14353646)), closes [#1007](https://github.com/xability/maidr/issues/1007) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018)
* **victory:** read a line in the order its inverted axis draws it ([#1034](https://github.com/xability/maidr/issues/1034)) ([cdd7fe6](https://github.com/xability/maidr/commit/cdd7fe6a72e0482cf99ec0717722871eca1d78c6)), closes [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033)
* **victory:** read the horizontal prop and emit the layer swapped ([#953](https://github.com/xability/maidr/issues/953)) ([7bd6e43](https://github.com/xability/maidr/commit/7bd6e430c8b8838812a410174222fefd7610a772)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950)
* **victory:** resolve polar the way Victory does, outermost wins ([#960](https://github.com/xability/maidr/issues/960)) ([09f22fb](https://github.com/xability/maidr/commit/09f22fb8999f3f228e2bbd012686999e46325b08)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950)


### Features

* **adapters:** read a Plot text mark as the labelled scatter it draws ([#1110](https://github.com/xability/maidr/issues/1110)) ([1cc8644](https://github.com/xability/maidr/commit/1cc8644b0bbc2738dd0873226afc6c25bae8aa58))
* **amcharts:** read a candlestick or OHLC chart ([#1054](https://github.com/xability/maidr/issues/1054)) ([d9f729c](https://github.com/xability/maidr/commit/d9f729cadaf60e57b441a8527288ab6d4f81851c)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035) [#1024](https://github.com/xability/maidr/issues/1024) [#1037](https://github.com/xability/maidr/issues/1037) [#987](https://github.com/xability/maidr/issues/987) [#989](https://github.com/xability/maidr/issues/989) [#985](https://github.com/xability/maidr/issues/985) [#1039](https://github.com/xability/maidr/issues/1039) [#1020](https://github.com/xability/maidr/issues/1020) [#1040](https://github.com/xability/maidr/issues/1040) [#1042](https://github.com/xability/maidr/issues/1042) [#1044](https://github.com/xability/maidr/issues/1044) [#788](https://github.com/xability/maidr/issues/788) [#788](https://github.com/xability/maidr/issues/788) [#1046](https://github.com/xability/maidr/issues/1046) [#1049](https://github.com/xability/maidr/issues/1049) [#1047](https://github.com/xability/maidr/issues/1047) [#1051](https://github.com/xability/maidr/issues/1051) [#1053](https://github.com/xability/maidr/issues/1053)
* **amcharts:** read the three hierarchy paintings the binder declined ([#1141](https://github.com/xability/maidr/issues/1141)) ([4158570](https://github.com/xability/maidr/commit/41585706729301c8265d5a7d30b7d4b8305cedc1)), closes [#1140](https://github.com/xability/maidr/issues/1140)
* **anychart:** read a HiLo chart, and say it names no mark ([#1052](https://github.com/xability/maidr/issues/1052)) ([a87571a](https://github.com/xability/maidr/commit/a87571acacc88df27a1a2ae6981bf7de59e3c06e)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035) [#1024](https://github.com/xability/maidr/issues/1024) [#1037](https://github.com/xability/maidr/issues/1037) [#987](https://github.com/xability/maidr/issues/987) [#989](https://github.com/xability/maidr/issues/989) [#985](https://github.com/xability/maidr/issues/985) [#1039](https://github.com/xability/maidr/issues/1039) [#1020](https://github.com/xability/maidr/issues/1020) [#1040](https://github.com/xability/maidr/issues/1040) [#1042](https://github.com/xability/maidr/issues/1042) [#1044](https://github.com/xability/maidr/issues/1044) [#788](https://github.com/xability/maidr/issues/788) [#788](https://github.com/xability/maidr/issues/788) [#1046](https://github.com/xability/maidr/issues/1046) [#1049](https://github.com/xability/maidr/issues/1049) [#1047](https://github.com/xability/maidr/issues/1047) [#1051](https://github.com/xability/maidr/issues/1051)
* **braille:** open the go-to-extrema dialog with g while braille is on ([#1143](https://github.com/xability/maidr/issues/1143)) ([a740119](https://github.com/xability/maidr/commit/a740119a60e0d235e856343a53d4ad071d08c420))
* **candlestick:** announce the formation three candles make ([#1120](https://github.com/xability/maidr/issues/1120)) ([1c8b06f](https://github.com/xability/maidr/commit/1c8b06fef929c19411bb3c943ea804aa67957195)), closes [#1117](https://github.com/xability/maidr/issues/1117) [#1118](https://github.com/xability/maidr/issues/1118) [#1119](https://github.com/xability/maidr/issues/1119)
* **candlestick:** announce the shape a candle is drawn in ([#1117](https://github.com/xability/maidr/issues/1117)) ([48a94f4](https://github.com/xability/maidr/commit/48a94f44c635078e58c542703c435634a78651b4)), closes [#731](https://github.com/xability/maidr/issues/731) [#733](https://github.com/xability/maidr/issues/733) [#732](https://github.com/xability/maidr/issues/732)
* **candlestick:** announce what a candle makes of the one before it ([#1118](https://github.com/xability/maidr/issues/1118)) ([44f6cba](https://github.com/xability/maidr/commit/44f6cba925da6122bc3f54851f2e673f0307de51)), closes [#1117](https://github.com/xability/maidr/issues/1117) [#738](https://github.com/xability/maidr/issues/738) [#738](https://github.com/xability/maidr/issues/738) [#735](https://github.com/xability/maidr/issues/735) [#736](https://github.com/xability/maidr/issues/736) [#737](https://github.com/xability/maidr/issues/737) [#737](https://github.com/xability/maidr/issues/737) [#735](https://github.com/xability/maidr/issues/735) [#736](https://github.com/xability/maidr/issues/736)
* **candlestick:** name a hammer by the run of closes it stands on ([#1119](https://github.com/xability/maidr/issues/1119)) ([22e5881](https://github.com/xability/maidr/commit/22e5881ff89fcdb2bb7372ea8e42488e7df7ccbc)), closes [#1118](https://github.com/xability/maidr/issues/1118) [#735](https://github.com/xability/maidr/issues/735) [#736](https://github.com/xability/maidr/issues/736)
* **chartjs:** read a sankey plugin chart as the weighted graph it draws ([#1113](https://github.com/xability/maidr/issues/1113)) ([5b56faf](https://github.com/xability/maidr/commit/5b56fafe747f7a4211b52a90460b3eccd8c27129)), closes [#810](https://github.com/xability/maidr/issues/810) [#1108](https://github.com/xability/maidr/issues/1108)
* **chartjs:** read a treemap plugin chart as the hierarchy it draws ([#1112](https://github.com/xability/maidr/issues/1112)) ([9f507df](https://github.com/xability/maidr/commit/9f507dfd0da34d9f8a7b0549942644addb36e05b)), closes [#1108](https://github.com/xability/maidr/issues/1108)
* **chartjs:** read a word cloud plugin chart as the terms it draws ([#1114](https://github.com/xability/maidr/issues/1114)) ([e5029db](https://github.com/xability/maidr/commit/e5029db39f7f4fbff368440c2b973de0d7dfd3b2)), closes [#796](https://github.com/xability/maidr/issues/796) [#1108](https://github.com/xability/maidr/issues/1108) [#1112](https://github.com/xability/maidr/issues/1112)
* **contour:** outline a whole level when its curves cannot be told apart ([#1145](https://github.com/xability/maidr/issues/1145)) ([7316c59](https://github.com/xability/maidr/commit/7316c59753486b57755aa5f1fd874fc20e1231bc))
* **d3:** let a heatmap say which column is leftmost, and fix amCharts' column order ([#1014](https://github.com/xability/maidr/issues/1014)) ([828aa15](https://github.com/xability/maidr/commit/828aa150be53b9dc433a43eeef94761b4e2a1c01)), closes [#978](https://github.com/xability/maidr/issues/978) [#1012](https://github.com/xability/maidr/issues/1012) [#1013](https://github.com/xability/maidr/issues/1013)
* **d3:** let a heatmap say which of its rows is the top one ([#980](https://github.com/xability/maidr/issues/980)) ([d02320f](https://github.com/xability/maidr/commit/d02320f211bd79640412d58fc6dbd1ae60cf4211)), closes [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979)
* **d3:** let a step chart say it is one, survival curves included ([#1067](https://github.com/xability/maidr/issues/1067)) ([947db43](https://github.com/xability/maidr/commit/947db434083d8e6d55bf95e4ca2d4d26e77a6530)), closes [#1055](https://github.com/xability/maidr/issues/1055) [#1059](https://github.com/xability/maidr/issues/1059) [#1066](https://github.com/xability/maidr/issues/1066)
* **d3:** read a violin plot as its KDE curves and its box summary ([#1071](https://github.com/xability/maidr/issues/1071)) ([58ab7fa](https://github.com/xability/maidr/commit/58ab7fafda4d8c099add5946d4ea40229e8ad3e6)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035) [#1024](https://github.com/xability/maidr/issues/1024) [#1037](https://github.com/xability/maidr/issues/1037) [#987](https://github.com/xability/maidr/issues/987) [#989](https://github.com/xability/maidr/issues/989) [#985](https://github.com/xability/maidr/issues/985) [#1039](https://github.com/xability/maidr/issues/1039) [#1020](https://github.com/xability/maidr/issues/1020) [#1040](https://github.com/xability/maidr/issues/1040) [#1042](https://github.com/xability/maidr/issues/1042) [#1044](https://github.com/xability/maidr/issues/1044) [#788](https://github.com/xability/maidr/issues/788) [#788](https://github.com/xability/maidr/issues/788) [#1046](https://github.com/xability/maidr/issues/1046) [#1049](https://github.com/xability/maidr/issues/1049) [#1047](https://github.com/xability/maidr/issues/1047) [#1051](https://github.com/xability/maidr/issues/1051) [#1053](https://github.com/xability/maidr/issues/1053) [py-maidr#402](https://github.com/py-maidr/issues/402) [#1055](https://github.com/xability/maidr/issues/1055) [#1055](https://github.com/xability/maidr/issues/1055) [#1017](https://github.com/xability/maidr/issues/1017) [#1059](https://github.com/xability/maidr/issues/1059) [#1061](https://github.com/xability/maidr/issues/1061) [#1063](https://github.com/xability/maidr/issues/1063) [#1055](https://github.com/xability/maidr/issues/1055) [#1059](https://github.com/xability/maidr/issues/1059) [#1066](https://github.com/xability/maidr/issues/1066) [#1069](https://github.com/xability/maidr/issues/1069) [#1049](https://github.com/xability/maidr/issues/1049) [#343b](https://github.com/xability/maidr/issues/343b) [#1068](https://github.com/xability/maidr/issues/1068)
* **frappe:** read a percentage chart as the one-column normalized stack it is ([#1072](https://github.com/xability/maidr/issues/1072)) ([dac0e50](https://github.com/xability/maidr/commit/dac0e50ddb3a9b2a7b39c626de6ff3759ff47174)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035) [#1024](https://github.com/xability/maidr/issues/1024) [#1037](https://github.com/xability/maidr/issues/1037) [#987](https://github.com/xability/maidr/issues/987) [#989](https://github.com/xability/maidr/issues/989) [#985](https://github.com/xability/maidr/issues/985) [#1039](https://github.com/xability/maidr/issues/1039) [#1020](https://github.com/xability/maidr/issues/1020) [#1040](https://github.com/xability/maidr/issues/1040) [#1042](https://github.com/xability/maidr/issues/1042) [#1044](https://github.com/xability/maidr/issues/1044) [#788](https://github.com/xability/maidr/issues/788) [#788](https://github.com/xability/maidr/issues/788) [#1046](https://github.com/xability/maidr/issues/1046) [#1049](https://github.com/xability/maidr/issues/1049) [#1047](https://github.com/xability/maidr/issues/1047) [#1051](https://github.com/xability/maidr/issues/1051) [#1053](https://github.com/xability/maidr/issues/1053) [py-maidr#402](https://github.com/py-maidr/issues/402) [#1055](https://github.com/xability/maidr/issues/1055) [#1055](https://github.com/xability/maidr/issues/1055) [#1017](https://github.com/xability/maidr/issues/1017) [#1059](https://github.com/xability/maidr/issues/1059) [#1061](https://github.com/xability/maidr/issues/1061) [#1063](https://github.com/xability/maidr/issues/1063) [#1055](https://github.com/xability/maidr/issues/1055) [#1059](https://github.com/xability/maidr/issues/1059) [#1066](https://github.com/xability/maidr/issues/1066) [#1069](https://github.com/xability/maidr/issues/1069) [#1049](https://github.com/xability/maidr/issues/1049) [#343b](https://github.com/xability/maidr/issues/343b) [#1068](https://github.com/xability/maidr/issues/1068) [#1065](https://github.com/xability/maidr/issues/1065)
* **google-charts:** read a stepped area as an area that jumps between samples ([#1056](https://github.com/xability/maidr/issues/1056)) ([f360890](https://github.com/xability/maidr/commit/f36089004bc666cb0df00978cd530ca71a8999bc)), closes [#1055](https://github.com/xability/maidr/issues/1055)
* **grammar:** give a band with bounds and no estimate a shape to be read as ([#1133](https://github.com/xability/maidr/issues/1133)) ([2e91650](https://github.com/xability/maidr/commit/2e91650c3f3a4b2ac5c1314bf237ab8042d88be4)), closes [#1047](https://github.com/xability/maidr/issues/1047)
* **highcharts:** read a bell curve as the fitted curve it draws ([#1149](https://github.com/xability/maidr/issues/1149)) ([670538d](https://github.com/xability/maidr/commit/670538d78ca89feb058c41751dd4f9b11296c163))
* **highcharts:** read a Pareto curve as the cumulative line it draws ([#1150](https://github.com/xability/maidr/issues/1150)) ([1f62a1b](https://github.com/xability/maidr/commit/1f62a1be3193c2c25a805469c6a463e8349cdd04))
* **highcharts:** read a streamgraph as the stacked area it is ([#1048](https://github.com/xability/maidr/issues/1048)) ([cf77c28](https://github.com/xability/maidr/commit/cf77c289118607447207523e6a7d2e3ef7a98c17)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035) [#1024](https://github.com/xability/maidr/issues/1024) [#1037](https://github.com/xability/maidr/issues/1037) [#987](https://github.com/xability/maidr/issues/987) [#989](https://github.com/xability/maidr/issues/989) [#985](https://github.com/xability/maidr/issues/985) [#1039](https://github.com/xability/maidr/issues/1039) [#1020](https://github.com/xability/maidr/issues/1020) [#1040](https://github.com/xability/maidr/issues/1040) [#1042](https://github.com/xability/maidr/issues/1042) [#1044](https://github.com/xability/maidr/issues/1044) [#788](https://github.com/xability/maidr/issues/788) [#788](https://github.com/xability/maidr/issues/788) [#1046](https://github.com/xability/maidr/issues/1046)
* **highcharts:** read a timeline as the labelled scatter it draws ([#1152](https://github.com/xability/maidr/issues/1152)) ([cabdb70](https://github.com/xability/maidr/commit/cabdb706ad58c79248c2fef68ba3f283de85280b))
* **highcharts:** read a variwide as the mosaic its widths make it ([#1147](https://github.com/xability/maidr/issues/1147)) ([9704b66](https://github.com/xability/maidr/commit/9704b669f186fb6a272dd67bc7cba61948f65567))
* **highcharts:** read four series types the adapter drew nothing for ([#1139](https://github.com/xability/maidr/issues/1139)) ([95d99b5](https://github.com/xability/maidr/commit/95d99b57f42c0e0fc538b2dbc2e4fa561000cb42)), closes [#1138](https://github.com/xability/maidr/issues/1138) [#1138](https://github.com/xability/maidr/issues/1138)
* **keybinding:** walk a layer's lowest and highest values with the brackets ([#1144](https://github.com/xability/maidr/issues/1144)) ([6f207ef](https://github.com/xability/maidr/commit/6f207ef14e21ca68caab5c010667405436e433ad))
* **observable:** read a 100% stacked chart as the share chart it is ([#1082](https://github.com/xability/maidr/issues/1082)) ([a539016](https://github.com/xability/maidr/commit/a53901638fcbff2cd41a5887feaea003a43e063e)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035) [#1024](https://github.com/xability/maidr/issues/1024) [#1037](https://github.com/xability/maidr/issues/1037) [#987](https://github.com/xability/maidr/issues/987) [#989](https://github.com/xability/maidr/issues/989) [#985](https://github.com/xability/maidr/issues/985) [#1039](https://github.com/xability/maidr/issues/1039) [#1020](https://github.com/xability/maidr/issues/1020) [#1040](https://github.com/xability/maidr/issues/1040) [#1042](https://github.com/xability/maidr/issues/1042) [#1044](https://github.com/xability/maidr/issues/1044) [#788](https://github.com/xability/maidr/issues/788) [#788](https://github.com/xability/maidr/issues/788) [#1046](https://github.com/xability/maidr/issues/1046) [#1049](https://github.com/xability/maidr/issues/1049) [#1047](https://github.com/xability/maidr/issues/1047) [#1051](https://github.com/xability/maidr/issues/1051) [#1053](https://github.com/xability/maidr/issues/1053) [py-maidr#402](https://github.com/py-maidr/issues/402) [#1055](https://github.com/xability/maidr/issues/1055) [#1055](https://github.com/xability/maidr/issues/1055) [#1017](https://github.com/xability/maidr/issues/1017) [#1059](https://github.com/xability/maidr/issues/1059) [#1061](https://github.com/xability/maidr/issues/1061) [#1063](https://github.com/xability/maidr/issues/1063) [#1055](https://github.com/xability/maidr/issues/1055) [#1059](https://github.com/xability/maidr/issues/1059) [#1066](https://github.com/xability/maidr/issues/1066) [#1069](https://github.com/xability/maidr/issues/1069) [#1049](https://github.com/xability/maidr/issues/1049) [#343b](https://github.com/xability/maidr/issues/343b) [#1068](https://github.com/xability/maidr/issues/1068) [#1065](https://github.com/xability/maidr/issues/1065) [#1059](https://github.com/xability/maidr/issues/1059) [#723](https://github.com/xability/maidr/issues/723) [#1078](https://github.com/xability/maidr/issues/1078) [#963](https://github.com/xability/maidr/issues/963) [#965](https://github.com/xability/maidr/issues/965) [#967](https://github.com/xability/maidr/issues/967) [#1065](https://github.com/xability/maidr/issues/1065)
* **observable:** read a box plot as a distribution instead of skipping it ([#1089](https://github.com/xability/maidr/issues/1089)) ([6a145eb](https://github.com/xability/maidr/commit/6a145eb738482a8b03d98599b95235b87b6054c2))
* **observable:** read a hexbin as a lattice of counts ([#1087](https://github.com/xability/maidr/issues/1087)) ([32ea1d2](https://github.com/xability/maidr/commit/32ea1d21dccbc368ce748bf576ce990e2aa6365c))
* **observable:** read a link or arrow mark as a gantt of its spans ([#1097](https://github.com/xability/maidr/issues/1097)) ([a8d3eb8](https://github.com/xability/maidr/commit/a8d3eb8c0993a80e1e57bfaa5d98628b9c9944eb)), closes [#1088](https://github.com/xability/maidr/issues/1088)
* **observable:** read a regression line as the fitted trend it is ([#1083](https://github.com/xability/maidr/issues/1083)) ([001c713](https://github.com/xability/maidr/commit/001c7138ff1ee32f8fdcf90570ce8f53c5c5d61b)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035) [#1024](https://github.com/xability/maidr/issues/1024) [#1037](https://github.com/xability/maidr/issues/1037) [#987](https://github.com/xability/maidr/issues/987) [#989](https://github.com/xability/maidr/issues/989) [#985](https://github.com/xability/maidr/issues/985) [#1039](https://github.com/xability/maidr/issues/1039) [#1020](https://github.com/xability/maidr/issues/1020) [#1040](https://github.com/xability/maidr/issues/1040) [#1042](https://github.com/xability/maidr/issues/1042) [#1044](https://github.com/xability/maidr/issues/1044) [#788](https://github.com/xability/maidr/issues/788) [#788](https://github.com/xability/maidr/issues/788) [#1046](https://github.com/xability/maidr/issues/1046) [#1049](https://github.com/xability/maidr/issues/1049) [#1047](https://github.com/xability/maidr/issues/1047) [#1051](https://github.com/xability/maidr/issues/1051) [#1053](https://github.com/xability/maidr/issues/1053) [py-maidr#402](https://github.com/py-maidr/issues/402) [#1055](https://github.com/xability/maidr/issues/1055) [#1055](https://github.com/xability/maidr/issues/1055) [#1017](https://github.com/xability/maidr/issues/1017) [#1059](https://github.com/xability/maidr/issues/1059) [#1061](https://github.com/xability/maidr/issues/1061) [#1063](https://github.com/xability/maidr/issues/1063) [#1055](https://github.com/xability/maidr/issues/1055) [#1059](https://github.com/xability/maidr/issues/1059) [#1066](https://github.com/xability/maidr/issues/1066) [#1069](https://github.com/xability/maidr/issues/1069) [#1049](https://github.com/xability/maidr/issues/1049) [#343b](https://github.com/xability/maidr/issues/343b) [#1068](https://github.com/xability/maidr/issues/1068) [#1065](https://github.com/xability/maidr/issues/1065) [#1059](https://github.com/xability/maidr/issues/1059) [#723](https://github.com/xability/maidr/issues/723) [#1078](https://github.com/xability/maidr/issues/1078) [#963](https://github.com/xability/maidr/issues/963) [#965](https://github.com/xability/maidr/issues/965) [#967](https://github.com/xability/maidr/issues/967) [#1065](https://github.com/xability/maidr/issues/1065)
* **observable:** read a rule mark as a gantt of the intervals it draws ([#1101](https://github.com/xability/maidr/issues/1101)) ([858d13c](https://github.com/xability/maidr/commit/858d13c7cf21f25fa137bc4192051548af8ac585)), closes [hi#low](https://github.com/hi/issues/low) [#1100](https://github.com/xability/maidr/issues/1100)
* **observable:** read a spike mark as a magnitude standing at a place ([#1099](https://github.com/xability/maidr/issues/1099)) ([e6ba405](https://github.com/xability/maidr/commit/e6ba405956c5bef9bcf9fc417b49ee7aad8d733e)), closes [#1098](https://github.com/xability/maidr/issues/1098)
* **observable:** read a step curve as the staircase it draws ([#1078](https://github.com/xability/maidr/issues/1078)) ([66e2964](https://github.com/xability/maidr/commit/66e29645eff9d37c239afb0af4253ca49d549b24)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950) [#950](https://github.com/xability/maidr/issues/950) [#409](https://github.com/xability/maidr/issues/409) [#133](https://github.com/xability/maidr/issues/133) [#969](https://github.com/xability/maidr/issues/969) [hi#to-low](https://github.com/hi/issues/to-low) [#971](https://github.com/xability/maidr/issues/971) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#974](https://github.com/xability/maidr/issues/974) [#972](https://github.com/xability/maidr/issues/972) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#977](https://github.com/xability/maidr/issues/977) [#972](https://github.com/xability/maidr/issues/972) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#971](https://github.com/xability/maidr/issues/971) [#975](https://github.com/xability/maidr/issues/975) [#976](https://github.com/xability/maidr/issues/976) [#979](https://github.com/xability/maidr/issues/979) [#980](https://github.com/xability/maidr/issues/980) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#973](https://github.com/xability/maidr/issues/973) [#974](https://github.com/xability/maidr/issues/974) [#977](https://github.com/xability/maidr/issues/977) [#978](https://github.com/xability/maidr/issues/978) [#981](https://github.com/xability/maidr/issues/981) [#971](https://github.com/xability/maidr/issues/971) [#978](https://github.com/xability/maidr/issues/978) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#991](https://github.com/xability/maidr/issues/991) [#987](https://github.com/xability/maidr/issues/987) [#988](https://github.com/xability/maidr/issues/988) [#989](https://github.com/xability/maidr/issues/989) [#993](https://github.com/xability/maidr/issues/993) [#977](https://github.com/xability/maidr/issues/977) [#994](https://github.com/xability/maidr/issues/994) [#987](https://github.com/xability/maidr/issues/987) [#994](https://github.com/xability/maidr/issues/994) [#990](https://github.com/xability/maidr/issues/990) [#1001](https://github.com/xability/maidr/issues/1001) [#1003](https://github.com/xability/maidr/issues/1003) [#1001](https://github.com/xability/maidr/issues/1001) [#973](https://github.com/xability/maidr/issues/973) [#971](https://github.com/xability/maidr/issues/971) [#1008](https://github.com/xability/maidr/issues/1008) [#981](https://github.com/xability/maidr/issues/981) [#980](https://github.com/xability/maidr/issues/980) [#978](https://github.com/xability/maidr/issues/978) [#980](https://github.com/xability/maidr/issues/980) [#1015](https://github.com/xability/maidr/issues/1015) [#1003](https://github.com/xability/maidr/issues/1003) [#1018](https://github.com/xability/maidr/issues/1018) [#1018](https://github.com/xability/maidr/issues/1018) [#1021](https://github.com/xability/maidr/issues/1021) [#1004](https://github.com/xability/maidr/issues/1004) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1017](https://github.com/xability/maidr/issues/1017) [#1020](https://github.com/xability/maidr/issues/1020) [#1016](https://github.com/xability/maidr/issues/1016) [#1024](https://github.com/xability/maidr/issues/1024) [#1007](https://github.com/xability/maidr/issues/1007) [#949](https://github.com/xability/maidr/issues/949) [#956](https://github.com/xability/maidr/issues/956) [#956](https://github.com/xability/maidr/issues/956) [#1024](https://github.com/xability/maidr/issues/1024) [#1029](https://github.com/xability/maidr/issues/1029) [#1026](https://github.com/xability/maidr/issues/1026) [#1031](https://github.com/xability/maidr/issues/1031) [#1018](https://github.com/xability/maidr/issues/1018) [#1007](https://github.com/xability/maidr/issues/1007) [#1033](https://github.com/xability/maidr/issues/1033) [#1021](https://github.com/xability/maidr/issues/1021) [#1035](https://github.com/xability/maidr/issues/1035) [#1024](https://github.com/xability/maidr/issues/1024) [#1037](https://github.com/xability/maidr/issues/1037) [#987](https://github.com/xability/maidr/issues/987) [#989](https://github.com/xability/maidr/issues/989) [#985](https://github.com/xability/maidr/issues/985) [#1039](https://github.com/xability/maidr/issues/1039) [#1020](https://github.com/xability/maidr/issues/1020) [#1040](https://github.com/xability/maidr/issues/1040) [#1042](https://github.com/xability/maidr/issues/1042) [#1044](https://github.com/xability/maidr/issues/1044) [#788](https://github.com/xability/maidr/issues/788) [#788](https://github.com/xability/maidr/issues/788) [#1046](https://github.com/xability/maidr/issues/1046) [#1049](https://github.com/xability/maidr/issues/1049) [#1047](https://github.com/xability/maidr/issues/1047) [#1051](https://github.com/xability/maidr/issues/1051) [#1053](https://github.com/xability/maidr/issues/1053) [py-maidr#402](https://github.com/py-maidr/issues/402) [#1055](https://github.com/xability/maidr/issues/1055) [#1055](https://github.com/xability/maidr/issues/1055) [#1017](https://github.com/xability/maidr/issues/1017) [#1059](https://github.com/xability/maidr/issues/1059) [#1061](https://github.com/xability/maidr/issues/1061) [#1063](https://github.com/xability/maidr/issues/1063) [#1055](https://github.com/xability/maidr/issues/1055) [#1059](https://github.com/xability/maidr/issues/1059) [#1066](https://github.com/xability/maidr/issues/1066) [#1069](https://github.com/xability/maidr/issues/1069) [#1049](https://github.com/xability/maidr/issues/1049) [#343b](https://github.com/xability/maidr/issues/343b) [#1068](https://github.com/xability/maidr/issues/1068) [#1065](https://github.com/xability/maidr/issues/1065) [#1059](https://github.com/xability/maidr/issues/1059) [#723](https://github.com/xability/maidr/issues/723)
* **observable:** read a tick mark as the strip plot it draws ([#1070](https://github.com/xability/maidr/issues/1070)) ([237b7a6](https://github.com/xability/maidr/commit/237b7a6b4a118cafcab4d180c7d00ccfad456a69)), closes [#1069](https://github.com/xability/maidr/issues/1069)
* **observable:** read a waffle chart as a bar chart of its tallies ([#1096](https://github.com/xability/maidr/issues/1096)) ([835d487](https://github.com/xability/maidr/commit/835d487154f611abb881381679651b0c2a0f0769))
* **plotly:** read a histogram2d as the heatmap of counts it draws ([#1062](https://github.com/xability/maidr/issues/1062)) ([53e56d5](https://github.com/xability/maidr/commit/53e56d5251da5e58c4aaa9f7e7977a4f2c798e14)), closes [#1061](https://github.com/xability/maidr/issues/1061)
* **recharts:** let a step chart say it is one ([#1060](https://github.com/xability/maidr/issues/1060)) ([acd8f02](https://github.com/xability/maidr/commit/acd8f020d3d7d51f0f1750487964ede6e9ef718e)), closes [#1059](https://github.com/xability/maidr/issues/1059)
* **treemap:** read a tree that declares no magnitude ([#1156](https://github.com/xability/maidr/issues/1156)) ([659d920](https://github.com/xability/maidr/commit/659d9204b2020da4b76f0812f7724c951bc09140)), closes [#1153](https://github.com/xability/maidr/issues/1153) [#925](https://github.com/xability/maidr/issues/925) [#1153](https://github.com/xability/maidr/issues/1153) [#925](https://github.com/xability/maidr/issues/925) [#1138](https://github.com/xability/maidr/issues/1138)
* **vegalite:** give a label layer's names to the points it labels ([#1128](https://github.com/xability/maidr/issues/1128)) ([f0f1fd6](https://github.com/xability/maidr/commit/f0f1fd667bba27f4c4eb9aaa19b33847fc2b35a1)), closes [#1124](https://github.com/xability/maidr/issues/1124) [#1125](https://github.com/xability/maidr/issues/1125) [#1125](https://github.com/xability/maidr/issues/1125) [#1124](https://github.com/xability/maidr/issues/1124)
* **vegalite:** read a rule spanning two bounds as the range chart it draws ([#1123](https://github.com/xability/maidr/issues/1123)) ([1bdd7d9](https://github.com/xability/maidr/commit/1bdd7d9957afb2c81e6df2014061d51e45f0cca2)), closes [#1122](https://github.com/xability/maidr/issues/1122)
* **vegalite:** read a text mark as the labelled scatter it draws ([#1125](https://github.com/xability/maidr/issues/1125)) ([1b4b25d](https://github.com/xability/maidr/commit/1b4b25da098bb368aaacfb5f4c5fa8536d2d5b96)), closes [#1106](https://github.com/xability/maidr/issues/1106) [#1124](https://github.com/xability/maidr/issues/1124)
* **vegalite:** read a trail as the line it draws ([#1064](https://github.com/xability/maidr/issues/1064)) ([24b428a](https://github.com/xability/maidr/commit/24b428a9aed0fef5d0d637ef119111b05e9dae17)), closes [#1063](https://github.com/xability/maidr/issues/1063)
* **victory:** read a VictoryGroup rather than walking past it ([#1058](https://github.com/xability/maidr/issues/1058)) ([feb8526](https://github.com/xability/maidr/commit/feb852615bed818c64afa3bcb995838d7d0580ea)), closes [#1057](https://github.com/xability/maidr/issues/1057)

# [4.4.0](https://github.com/xability/maidr/compare/v4.3.0...v4.4.0) (2026-08-17)


### Bug Fixes

* **audio:** centre a trace that has no horizontal extent ([#946](https://github.com/xability/maidr/issues/946)) ([0d032e2](https://github.com/xability/maidr/commit/0d032e2e7d307727a9fa06d7839ea6fafad86854)), closes [#945](https://github.com/xability/maidr/issues/945)
* **autoplay:** sound the point playback starts from ([#940](https://github.com/xability/maidr/issues/940)) ([c707bd0](https://github.com/xability/maidr/commit/c707bd0e2888509726f35b7c0b50b7a739f2c9fc)), closes [#615](https://github.com/xability/maidr/issues/615)
* **autoplay:** take the tempo from the trace's longest axis ([#944](https://github.com/xability/maidr/issues/944)) ([308fca9](https://github.com/xability/maidr/commit/308fca9ef251f31f250627df65da15e966bce1b4)), closes [#614](https://github.com/xability/maidr/issues/614)
* **format:** announce a value a numeric format cannot express, not NaN ([#931](https://github.com/xability/maidr/issues/931)) ([e7f98ab](https://github.com/xability/maidr/commit/e7f98abcdc914677c223053f94d87ed58fdc3e3d)), closes [#930](https://github.com/xability/maidr/issues/930)
* **tableau:** correct the visual specification against the shipped declarations ([#939](https://github.com/xability/maidr/issues/939)) ([1b50ce3](https://github.com/xability/maidr/commit/1b50ce36ce900c8394411bf850311a7220c3fac3)), closes [#935](https://github.com/xability/maidr/issues/935)


### Features

* **bar:** say so when a category name reaches the magnitude field ([#951](https://github.com/xability/maidr/issues/951)) ([bda4bfd](https://github.com/xability/maidr/commit/bda4bfdafd564f35bead53a7c46fd402b848e08c)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925) [#927](https://github.com/xability/maidr/issues/927) [#930](https://github.com/xability/maidr/issues/930) [#615](https://github.com/xability/maidr/issues/615) [#942](https://github.com/xability/maidr/issues/942) [#943](https://github.com/xability/maidr/issues/943) [#614](https://github.com/xability/maidr/issues/614) [#945](https://github.com/xability/maidr/issues/945) [#184](https://github.com/xability/maidr/issues/184) [#186](https://github.com/xability/maidr/issues/186) [#947](https://github.com/xability/maidr/issues/947) [#184](https://github.com/xability/maidr/issues/184) [#480](https://github.com/xability/maidr/issues/480) [#482](https://github.com/xability/maidr/issues/482) [#950](https://github.com/xability/maidr/issues/950)
* **error-bar:** give a grouped interval chart a shape in the grammar ([#943](https://github.com/xability/maidr/issues/943)) ([e8d3874](https://github.com/xability/maidr/commit/e8d387409a18e7132c5df53242095eaec87f652f)), closes [#942](https://github.com/xability/maidr/issues/942)
* **scatter:** let a point say which category it is in ([#929](https://github.com/xability/maidr/issues/929)) ([0e08938](https://github.com/xability/maidr/commit/0e0893842739503a691a693c28d6abb5053122ee)), closes [#927](https://github.com/xability/maidr/issues/927)
* **tableau:** add tableau embedding api adapter ([#932](https://github.com/xability/maidr/issues/932)) ([62a4e62](https://github.com/xability/maidr/commit/62a4e627b602647d40dea4f0e4dd4813506edf48))
* **tableau:** lay dashboard worksheets into a geometry-aware subplot grid ([#941](https://github.com/xability/maidr/issues/941)) ([12a4760](https://github.com/xability/maidr/commit/12a4760ae4a4a3a914715c9ca9e54b74c3df291e)), closes [#936](https://github.com/xability/maidr/issues/936)

# [4.3.0](https://github.com/xability/maidr/compare/v4.2.0...v4.3.0) (2026-08-16)


### Bug Fixes

* **ci:** size the e2e report's code fence so its content cannot close it ([#924](https://github.com/xability/maidr/issues/924)) ([e4afdd9](https://github.com/xability/maidr/commit/e4afdd9c9ffe5f76e604dce8b4416b89cbc36c48)), closes [#715](https://github.com/xability/maidr/issues/715)
* **docs:** generate the examples gallery so it cannot miss a page ([#914](https://github.com/xability/maidr/issues/914)) ([f5aecad](https://github.com/xability/maidr/commit/f5aecad934944c3f36413e23403b81493b3428f0)), closes [#911](https://github.com/xability/maidr/issues/911)
* **docs:** give built pages heading ids so in-page links jump ([#918](https://github.com/xability/maidr/issues/918)) ([9ed5a39](https://github.com/xability/maidr/commit/9ed5a396e2e4668c3d00e6d91861995223d73607)), closes [#917](https://github.com/xability/maidr/issues/917) [#913](https://github.com/xability/maidr/issues/913)
* **docs:** resolve the committed conflict markers and guard against more ([#921](https://github.com/xability/maidr/issues/921)) ([0c04513](https://github.com/xability/maidr/commit/0c04513a25cb96afbff3d15195cbb435716140b1)), closes [#918](https://github.com/xability/maidr/issues/918) [#917](https://github.com/xability/maidr/issues/917)
* **highlight:** let a flow or network trace publish the ribbon it highlighted ([#906](https://github.com/xability/maidr/issues/906)) ([da131aa](https://github.com/xability/maidr/commit/da131aa76099a2730119e9bdf9c5391f99a72cd9)), closes [#895](https://github.com/xability/maidr/issues/895) [#903](https://github.com/xability/maidr/issues/903) [#899](https://github.com/xability/maidr/issues/899) [#904](https://github.com/xability/maidr/issues/904) [#903](https://github.com/xability/maidr/issues/903) [#904](https://github.com/xability/maidr/issues/904) [#904](https://github.com/xability/maidr/issues/904)
* **line:** read every path command, so a staircase highlights its samples ([#908](https://github.com/xability/maidr/issues/908)) ([035c5bd](https://github.com/xability/maidr/commit/035c5bdd95d076385d7e26b815fb0e9503811005))
* **plotly:** count a box's group across the whole box layer ([#883](https://github.com/xability/maidr/issues/883)) ([78375cb](https://github.com/xability/maidr/commit/78375cb4587b1468fb14d4dc5381b0529f172d3a)), closes [#882](https://github.com/xability/maidr/issues/882)
* **plotly:** scope a candlestick's selector to its own panel and trace ([#882](https://github.com/xability/maidr/issues/882)) ([1cf0470](https://github.com/xability/maidr/commit/1cf0470be356e5d9adcb97d938d0795695367042)), closes [#881](https://github.com/xability/maidr/issues/881)
* **trace:** answer empty rather than throwing when the cursor has no point ([#909](https://github.com/xability/maidr/issues/909)) ([893d6ea](https://github.com/xability/maidr/commit/893d6ead3d7b6078f4e0bdf798c0b1b537522a48))
* **trace:** answer for a row that does not exist instead of throwing ([#916](https://github.com/xability/maidr/issues/916)) ([4b6f731](https://github.com/xability/maidr/commit/4b6f7315fca7f2de45d417c95fe4a2a1fe18f449)), closes [#905](https://github.com/xability/maidr/issues/905)


### Features

* **adapters:** add the co-located maidr trace declaration ([#886](https://github.com/xability/maidr/issues/886)) ([bbd62b6](https://github.com/xability/maidr/commit/bbd62b690c4e2bd46ce7ae8532303be557abe026))
* **adapters:** close the declaration-foundation gaps the adapters reported ([#900](https://github.com/xability/maidr/issues/900)) ([ec47b0e](https://github.com/xability/maidr/commit/ec47b0eb12200b8d50e70d964e6aab31f57a93e9)), closes [#896](https://github.com/xability/maidr/issues/896) [#896](https://github.com/xability/maidr/issues/896)
* **amcharts:** read flow, hierarchy, map and gauge charts ([#903](https://github.com/xability/maidr/issues/903)) ([7cf4c5c](https://github.com/xability/maidr/commit/7cf4c5ce3f64dcedbaf39553f213e29ee4f7385d))
* **amcharts:** read the chart types deferred out of the coverage PR ([#895](https://github.com/xability/maidr/issues/895)) ([5a39999](https://github.com/xability/maidr/commit/5a39999581a6f033bc5de762a68bcd7d776c97e0))
* **amcharts:** support the chart types added since the pie chart ([#879](https://github.com/xability/maidr/issues/879)) ([1763eec](https://github.com/xability/maidr/commit/1763eec9667d0fb26bc59de9e8bc9eb8a5545562))
* **anychart:** read the chart types deferred out of the coverage PR ([#892](https://github.com/xability/maidr/issues/892)) ([cd9c89f](https://github.com/xability/maidr/commit/cd9c89fd449f3c9d2d9f6ebb7033fb58923fc1dc))
* **anychart:** support the chart types added since the pie chart ([#877](https://github.com/xability/maidr/issues/877)) ([3f0cb99](https://github.com/xability/maidr/commit/3f0cb994f50f10ad92a9670fef70ce034804f174))
* **area:** announce and highlight the step direction of a filled staircase ([#902](https://github.com/xability/maidr/issues/902)) ([1715d6a](https://github.com/xability/maidr/commit/1715d6ab0a170ae805f8aa4408ff80fb26989f85))
* **chartjs:** read the chart types deferred out of the coverage PR ([#890](https://github.com/xability/maidr/issues/890)) ([0c402aa](https://github.com/xability/maidr/commit/0c402aad757f03b46a91668bee793b87db990705))
* **chartjs:** support the chart types added since the pie chart ([#872](https://github.com/xability/maidr/issues/872)) ([b482bdc](https://github.com/xability/maidr/commit/b482bdcd78f576480552896ab8a43882253fe6a9))
* **d3:** read the chart types deferred out of the coverage PR ([#888](https://github.com/xability/maidr/issues/888)) ([aad9d47](https://github.com/xability/maidr/commit/aad9d47c18e0f6cd0c881449e94a963c24126ce1))
* **d3:** support the chart types added since the pie chart ([#880](https://github.com/xability/maidr/issues/880)) ([e4e5e69](https://github.com/xability/maidr/commit/e4e5e69912e88e9f759fe7e673db693aa84ab9ae))
* **frappe:** support the chart types added since the pie chart ([#870](https://github.com/xability/maidr/issues/870)) ([739f55d](https://github.com/xability/maidr/commit/739f55de5b27d371598236333bb979f3cc5f77aa))
* **google-charts:** support the chart types added since the pie chart ([#876](https://github.com/xability/maidr/issues/876)) ([b4bfa5c](https://github.com/xability/maidr/commit/b4bfa5c84f656fad4bef082128f978ae77435bdb))
* **highcharts:** read the chart types deferred out of the coverage PR ([#893](https://github.com/xability/maidr/issues/893)) ([22853ee](https://github.com/xability/maidr/commit/22853eef267a116c59fa370ea33407856dd06ae9))
* **highcharts:** support the chart types added since the pie chart ([#878](https://github.com/xability/maidr/issues/878)) ([33a4336](https://github.com/xability/maidr/commit/33a4336cf69eb6da4fee3f8208af8366883fb382)), closes [WordcloudSeries#drawPoints](https://github.com/WordcloudSeries/issues/drawPoints)
* **highlight:** let a canvas adapter address a scatter-family point ([#899](https://github.com/xability/maidr/issues/899)) ([e13ba10](https://github.com/xability/maidr/commit/e13ba101d19f8d073631af08e7ee1e5f9b85f1eb)), closes [#897](https://github.com/xability/maidr/issues/897) [#897](https://github.com/xability/maidr/issues/897)
* **line:** let a fitted curve carry its confidence band ([#920](https://github.com/xability/maidr/issues/920)) ([9233d51](https://github.com/xability/maidr/commit/9233d51921fe2f35e25d58484d1ad4bebfed3ea5))
* **line:** let a sample carry a position with no reading ([#926](https://github.com/xability/maidr/issues/926)) ([d2ccc1b](https://github.com/xability/maidr/commit/d2ccc1b3d0b6a91068a494292a123ba3d37a2259)), closes [xability/py-maidr#427](https://github.com/xability/py-maidr/issues/427) [#925](https://github.com/xability/maidr/issues/925)
* **observable:** make Quarto's Observable Plot charts accessible ([#887](https://github.com/xability/maidr/issues/887)) ([7d9f419](https://github.com/xability/maidr/commit/7d9f419aa5996cf23ba02ab9ef5719912dd80baa))
* **observable:** name the watcher for what it watches, and document the plain-page path ([#898](https://github.com/xability/maidr/issues/898)) ([7e2a8bf](https://github.com/xability/maidr/commit/7e2a8bf9a780baf449c1467d2698ed8c93e565ad)), closes [#887](https://github.com/xability/maidr/issues/887)
* **plotly:** read the chart types deferred out of the coverage PR ([#891](https://github.com/xability/maidr/issues/891)) ([5a7c4ac](https://github.com/xability/maidr/commit/5a7c4ac8dd96a00fdca550d4e842f6a7da0c7a8c))
* **plotly:** support the chart types added since the pie chart ([#874](https://github.com/xability/maidr/issues/874)) ([d2ed9c6](https://github.com/xability/maidr/commit/d2ed9c60af64d97bdb56d36398b22b5dc0a7be13))
* **recharts:** read the chart types deferred out of the coverage PR ([#894](https://github.com/xability/maidr/issues/894)) ([b8f4b3a](https://github.com/xability/maidr/commit/b8f4b3a4b2f0c3bb5a76124caef758e4f7578e95))
* **recharts:** support the chart types added since the pie chart ([#875](https://github.com/xability/maidr/issues/875)) ([bd4e637](https://github.com/xability/maidr/commit/bd4e63772a14dcc06bb2c8fe2513d053014e160c))
* **vegalite:** read the chart types deferred out of the coverage PR ([#889](https://github.com/xability/maidr/issues/889)) ([713660a](https://github.com/xability/maidr/commit/713660a3bfaa3f099b433232d543ead982309f2e))
* **vegalite:** support the chart types added since the pie chart ([#871](https://github.com/xability/maidr/issues/871)) ([170c4d1](https://github.com/xability/maidr/commit/170c4d1a8fa526073b64f8219520c479271f9c1e))
* **victory:** support the chart types added since the pie chart ([#873](https://github.com/xability/maidr/issues/873)) ([5ef2429](https://github.com/xability/maidr/commit/5ef24296b8f10bc74840e889b05c88d491ecf174))

# [4.2.0](https://github.com/xability/maidr/compare/v4.1.0...v4.2.0) (2026-08-13)


### Bug Fixes

* **bar:** stop a trace writing to the spec it was handed ([#837](https://github.com/xability/maidr/issues/837)) ([340dac5](https://github.com/xability/maidr/commit/340dac58e80b2152a0f8325f124a5a0c2c5d6111))
* **chartjs:** carry a bubble's radius instead of discarding it ([#826](https://github.com/xability/maidr/issues/826)) ([7fd4e12](https://github.com/xability/maidr/commit/7fd4e126b31576d2b60ba463bfc1e66d1212cc46))
* **text:** render a section's case as authored wherever it is announced ([#855](https://github.com/xability/maidr/issues/855)) ([d7faae4](https://github.com/xability/maidr/commit/d7faae4e243d1461d32eb60dcf9bca8fdccfa23c))


### Features

* **boxen:** read a quantile ladder however deep it goes ([#841](https://github.com/xability/maidr/issues/841)) ([979923f](https://github.com/xability/maidr/commit/979923f4243c5aff48fce9070f943a13a60494b2))
* **bump:** sound first place as first place ([#836](https://github.com/xability/maidr/issues/836)) ([88ea7eb](https://github.com/xability/maidr/commit/88ea7eb4ec624c15b21cee17b99f9c864c791021))
* **choropleth:** read a map as a map, not as a list of places ([#850](https://github.com/xability/maidr/issues/850)) ([8de0354](https://github.com/xability/maidr/commit/8de03546a755ab249f79031d6512260bd7fbac33))
* **contour:** read a level as a value and the spacing as a gradient ([#848](https://github.com/xability/maidr/issues/848)) ([f51c0d9](https://github.com/xability/maidr/commit/f51c0d9c4d8d1b87ed2f4afb673593d27f0bd4e1))
* **diverging:** read a population pyramid by size and side ([#838](https://github.com/xability/maidr/issues/838)) ([48c7057](https://github.com/xability/maidr/commit/48c7057e77c03e7d5229c80b8f2a5eb0df64c1c8))
* **dot:** let a dot plot and a lollipop say which chart they are ([#840](https://github.com/xability/maidr/issues/840)) ([d57b03d](https://github.com/xability/maidr/commit/d57b03d6a22f38cb299d11f82b42c42e4334a7df))
* **forest:** say whether a study crosses the null, and what it weighs ([#844](https://github.com/xability/maidr/issues/844)) ([20c8ce8](https://github.com/xability/maidr/commit/20c8ce88d8562fb656207c8c944b50207745a719))
* **funnel:** give the ear the ratio it cannot compute ([#839](https://github.com/xability/maidr/issues/839)) ([d61cbf6](https://github.com/xability/maidr/commit/d61cbf6486df1c5149522b714810701a0da6a007))
* **gantt:** read a schedule as the intervals it is ([#834](https://github.com/xability/maidr/issues/834)) ([dd0c73a](https://github.com/xability/maidr/commit/dd0c73aadf3fa7ab850fda7549377c747eac9c32))
* **grammar:** let a layer say which one it is ([#831](https://github.com/xability/maidr/issues/831)) ([9c44965](https://github.com/xability/maidr/commit/9c44965bfb8967ac5f237dd47b937f837ae4443d))
* **hexbin:** keep a vertical walk over the x it started from ([#842](https://github.com/xability/maidr/issues/842)) ([59e9314](https://github.com/xability/maidr/commit/59e9314040e053d9d194beba8bc6883d5b841a6a))
* **mosaic:** read a bar's width as the second magnitude it is ([#846](https://github.com/xability/maidr/issues/846)) ([56ad59f](https://github.com/xability/maidr/commit/56ad59f27bd1c6cd18485500e113c1a5f77ed536))
* **network:** reach every node, which following links cannot ([#853](https://github.com/xability/maidr/issues/853)) ([94d434f](https://github.com/xability/maidr/commit/94d434fa746b0ab85ba5c9b6e9eb11a0e8e80dc4))
* **parallel:** pitch every axis against itself ([#835](https://github.com/xability/maidr/issues/835)) ([16472b1](https://github.com/xability/maidr/commit/16472b1c18d826a0bb9cbd9018722f21b50820a0))
* **radar:** read categories arranged around a circle ([#833](https://github.com/xability/maidr/issues/833)) ([b6d7a37](https://github.com/xability/maidr/commit/b6d7a371ccce3de1c58c7ab89d85d446e2201c34))
* **ridgeline:** compare distributions at the value the reader chose ([#843](https://github.com/xability/maidr/issues/843)) ([a6e3d50](https://github.com/xability/maidr/commit/a6e3d507f0f1cab4cd45621368d3f1c431eb4a8a))
* **sankey:** follow the ribbon, which is what the chart is drawn for ([#852](https://github.com/xability/maidr/issues/852)) ([636c0f0](https://github.com/xability/maidr/commit/636c0f04f3ffb1574dced9988c138bc3ea5abbed))
* **sunburst:** read a sunburst and an icicle as the tree they are ([#851](https://github.com/xability/maidr/issues/851)) ([c48019a](https://github.com/xability/maidr/commit/c48019a34f7031cb13d06328ad305fe61aeaa525))
* **survival:** give a Kaplan-Meier curve its median and its censoring ([#845](https://github.com/xability/maidr/issues/845)) ([49c49bf](https://github.com/xability/maidr/commit/49c49bf43384811a87a0624386b76e812144cdc3))
* **treemap:** navigate the hierarchy as a hierarchy ([#849](https://github.com/xability/maidr/issues/849)) ([b5c4f97](https://github.com/xability/maidr/commit/b5c4f9792f5e179d636729d04c2ea66ec3ce796b))
* **volcano:** find the points that cross the line, not the ones next to them ([#847](https://github.com/xability/maidr/issues/847)) ([842a565](https://github.com/xability/maidr/commit/842a5652b68b863ccf321fa3ac5c9fa3528c2522))

# [4.1.0](https://github.com/xability/maidr/compare/v4.0.0...v4.1.0) (2026-08-11)


### Bug Fixes

* **errorbar:** implement the extrema navigation the trace advertises ([#821](https://github.com/xability/maidr/issues/821)) ([5181cc1](https://github.com/xability/maidr/commit/5181cc132daf9c7976e6b6b89978e59915656202))
* **help:** show braille mode its own shortcuts, not the trace menu ([#527](https://github.com/xability/maidr/issues/527)) ([d429e0b](https://github.com/xability/maidr/commit/d429e0b74ee4e998c910c2156406b5521944a8f5))
* **line:** announce an ordinal y by name instead of by level code ([#786](https://github.com/xability/maidr/issues/786)) ([84d9003](https://github.com/xability/maidr/commit/84d9003455e2335830e0a99dd9623c0154fd4cb8)), closes [#785](https://github.com/xability/maidr/issues/785)
* **pie:** announce a negative slice as the chart draws it ([#781](https://github.com/xability/maidr/issues/781)) ([984e5b6](https://github.com/xability/maidr/commit/984e5b66795f8a04606498ff6abf737e4852248f))
* **scatter:** keep the rotor cursor and its announcements in step ([#823](https://github.com/xability/maidr/issues/823)) ([20981ec](https://github.com/xability/maidr/commit/20981ec0ffaa411cbdc039e2d1a23c3252fe04bf))
* **scatter:** let autoplay sweep the points inside an entered grid cell ([#825](https://github.com/xability/maidr/issues/825)) ([cabf7c5](https://github.com/xability/maidr/commit/cabf7c5dcc0cb90fb3010a91a1e263f89323db37)), closes [#824](https://github.com/xability/maidr/issues/824)
* **vegalite:** read a bar's stack setting without discarding null ([#817](https://github.com/xability/maidr/issues/817)) ([11c0aaa](https://github.com/xability/maidr/commit/11c0aaad2985f372cb9c83b123e62152fab9fa08))


### Features

* **area:** read an area chart as its own trace type ([#815](https://github.com/xability/maidr/issues/815)) ([97ed6d0](https://github.com/xability/maidr/commit/97ed6d0cf05d2b02a00c3cdf79e92a95503520b2)), closes [#788](https://github.com/xability/maidr/issues/788)
* **chartjs:** read a filled line dataset as an area band ([#818](https://github.com/xability/maidr/issues/818)) ([95b8f1e](https://github.com/xability/maidr/commit/95b8f1ebb9bdeb565c6401c6c4d343b9d495be7b))
* **dumbbell:** read a pair per category with the gap between them ([#829](https://github.com/xability/maidr/issues/829)) ([e593d9b](https://github.com/xability/maidr/commit/e593d9be09f304163587625a4cc712bc9134ba1b))
* **errorbar:** read an estimate together with its interval ([#819](https://github.com/xability/maidr/issues/819)) ([1dd9cdb](https://github.com/xability/maidr/commit/1dd9cdb2729dfc55313ce6d6081286bf4943179e))
* **gauge:** read a measure against its range, target and bands ([#827](https://github.com/xability/maidr/issues/827)) ([f3716fc](https://github.com/xability/maidr/commit/f3716fc34692ab0fc9c0827825c9708b1336befc))
* **pie:** announce where a slice sits on the dial ([#784](https://github.com/xability/maidr/issues/784)) ([bfb520d](https://github.com/xability/maidr/commit/bfb520d76ebb845f95f87f8c10fb3bbb0cd5c0e8))
* **pie:** pan a slice by where it sits on the dial ([#782](https://github.com/xability/maidr/issues/782)) ([1015a69](https://github.com/xability/maidr/commit/1015a69b8974d0feaf077b7515a20e218befe87c))
* **scatter:** read a third dimension as an echo train, and walk points one at a time ([#619](https://github.com/xability/maidr/issues/619)) ([16446c5](https://github.com/xability/maidr/commit/16446c5013e45ba4ad6f2f1cf55c551e21f79637)), closes [#601](https://github.com/xability/maidr/issues/601)
* **waterfall:** read a bridge as contributions with running totals ([#820](https://github.com/xability/maidr/issues/820)) ([99dc249](https://github.com/xability/maidr/commit/99dc2495080d5bcb89324b081e5d7801693f44d2))
* **wordcloud:** read a cloud as terms walked by weight ([#822](https://github.com/xability/maidr/issues/822)) ([9d5cab4](https://github.com/xability/maidr/commit/9d5cab48bd4f5b5235a48416f4d2a961d36957ed))

# [4.0.0](https://github.com/xability/maidr/compare/v3.75.1...v4.0.0) (2026-08-10)


### Bug Fixes

* **amcharts:** measure a pie wedge instead of believing its reported box ([#775](https://github.com/xability/maidr/issues/775)) ([d1ac71c](https://github.com/xability/maidr/commit/d1ac71c02edc026f6ba0aadddf90e944c9f2c3b5))
* announce gaps as missing, and stop two adapters mislabelling or dropping highlights ([#772](https://github.com/xability/maidr/issues/772)) ([6851654](https://github.com/xability/maidr/commit/6851654ff231bfdb7ef0da1976cd6bdf1de57433)), closes [#769](https://github.com/xability/maidr/issues/769) [#768](https://github.com/xability/maidr/issues/768)
* **bar:** keep a gap in bar data out of pitch, braille, and extrema ([#728](https://github.com/xability/maidr/issues/728)) ([3fbd1b9](https://github.com/xability/maidr/commit/3fbd1b9c4e71aae63f23cb56a27bb737573c56ac))
* **box:** describe every box's range and outliers, not one chart-wide pair ([#752](https://github.com/xability/maidr/issues/752)) ([31bbac3](https://github.com/xability/maidr/commit/31bbac3fcffdd23792e910f70df073e94215f627))
* **ci:** make the `!` breaking marker actually reach the release ([#779](https://github.com/xability/maidr/issues/779)) ([da87056](https://github.com/xability/maidr/commit/da87056919877aae03407e9c0ae2b220f9ac0164))
* **description:** round the numbers the chart description reads out ([#757](https://github.com/xability/maidr/issues/757)) ([0742033](https://github.com/xability/maidr/commit/07420334f8fee601d0f414d034e4b9c99538d5fa))
* **format:** round announced values to two decimals by default ([#727](https://github.com/xability/maidr/issues/727)) ([8b3c428](https://github.com/xability/maidr/commit/8b3c428ed86947b5d9a1aae44df28b805875417a))
* give blank axis labels a name, and stamp only the wedges a pie fills ([#773](https://github.com/xability/maidr/issues/773)) ([ffaf337](https://github.com/xability/maidr/commit/ffaf33772c73494c133a6631e9222256325cae55))
* **model:** keep a figure navigable when a subplot has no layers ([#751](https://github.com/xability/maidr/issues/751)) ([f1c1140](https://github.com/xability/maidr/commit/f1c114055e76b9d0f72c91482643e6d978c4f6e3))
* **model:** tell the navigate callback when the selection ends ([#777](https://github.com/xability/maidr/issues/777)) ([7a505eb](https://github.com/xability/maidr/commit/7a505ebb828c386a2747886d5069991da5fa775b)), closes [#774](https://github.com/xability/maidr/issues/774)
* **plotly:** read normalized bar values from calcdata ([#724](https://github.com/xability/maidr/issues/724)) ([052a342](https://github.com/xability/maidr/commit/052a3427e4d3c9b8512d39afe8df207cfd029ee5))
* **plotly:** stop announcing plotly's editor placeholders as axis names ([#719](https://github.com/xability/maidr/issues/719)) ([7a138dc](https://github.com/xability/maidr/commit/7a138dc6b5c496937e3b7127c97fb03a7cd85908))
* **svg:** treat an unusable selector as matching nothing ([#750](https://github.com/xability/maidr/issues/750)) ([c69b3e2](https://github.com/xability/maidr/commit/c69b3e2d3df26cbfcfe548b8dc755c0867682c08))
* **violin:** attribute the described extremes to the violin they come from ([#755](https://github.com/xability/maidr/issues/755)) ([a3debfe](https://github.com/xability/maidr/commit/a3debfee698820c0aa9dd5fcbc365fae631b9aad))


### Features

* **adapters:** bind a step chart as a step trace, not a line ([#746](https://github.com/xability/maidr/issues/746)) ([e44afd8](https://github.com/xability/maidr/commit/e44afd8c42451aa326265c660e80545ea0948f49))
* **audio:** play the menu open/close cue for every dialog ([#753](https://github.com/xability/maidr/issues/753)) ([d2b2f1e](https://github.com/xability/maidr/commit/d2b2f1edad98e54e7fcc4d93f812b0fc40af76a4))
* **pie:** support pie charts across the core and every adapter ([#767](https://github.com/xability/maidr/issues/767)) ([821de63](https://github.com/xability/maidr/commit/821de636cc3cef0510fcdd082371deb350c0863d))
* **plotly:** support violin traces, and examine an unsupported chart once ([#722](https://github.com/xability/maidr/issues/722)) ([45ec611](https://github.com/xability/maidr/commit/45ec6113ce2365bd4162eb164a29af8f4674fc56))
* **step:** add a step plot trace type for piecewise-constant data ([#723](https://github.com/xability/maidr/issues/723)) ([e26d40f](https://github.com/xability/maidr/commit/e26d40f2d3f93e254c5afddcb3385df3d32f3ec6))
* **text:** announce orientation for every plot type that has one ([#747](https://github.com/xability/maidr/issues/747)) ([e85d1f9](https://github.com/xability/maidr/commit/e85d1f9044ce0147fa56fb3a445e19ee54f2398b))


### Performance Improvements

* **build:** ship React's production build ([#762](https://github.com/xability/maidr/issues/762)) ([3c3dd0d](https://github.com/xability/maidr/commit/3c3dd0dc009876f88a500a434fbe6ab4e80db78d)), closes [#759](https://github.com/xability/maidr/issues/759)
* **build:** stop publishing sourcemaps to npm ([#716](https://github.com/xability/maidr/issues/716)) ([55ac889](https://github.com/xability/maidr/commit/55ac88935b2e0f0bbe21b60606b41a8cbe416e1e))


### BREAKING CHANGES

* **model:** `NavigateCallback` receives `null` when no data point is active. A callback that dereferences its argument without checking will throw on leaving a subplot. Consumers are the in-repo Chart.js plugin and amCharts binder, both updated here, plus anyone who set `onNavigate` when constructing MAIDR data programmatically.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>

## [3.75.1](https://github.com/xability/maidr/compare/v3.75.0...v3.75.1) (2026-08-03)


### Bug Fixes

* **build:** stop emitting a core ES bundle that UMD overwrites ([#667](https://github.com/xability/maidr/issues/667)) ([45741bf](https://github.com/xability/maidr/commit/45741bfc41ab70ad7f87048d1fff96fc33b9c37d))
* **chat:** announce the chat dialog as what its heading shows ([#712](https://github.com/xability/maidr/issues/712)) ([37bc537](https://github.com/xability/maidr/commit/37bc53712011dcca683ac44ecf17273d9860f09b))
* **chat:** give every message an id no other message can have ([#706](https://github.com/xability/maidr/issues/706)) ([be7e255](https://github.com/xability/maidr/commit/be7e2556dea47a0943a2b87cc9abbfd9070cef70))
* **chat:** hide the live region that was rendering every message twice ([#699](https://github.com/xability/maidr/issues/699)) ([a6e726f](https://github.com/xability/maidr/commit/a6e726fff1a83785cfde54d1999d0a175297ebe2))
* **chat:** keep KaTeX's MathML through markdown sanitisation ([#675](https://github.com/xability/maidr/issues/675)) ([79bde6d](https://github.com/xability/maidr/commit/79bde6d2c6a920242720a0a73fb980bd0a3de3e3))
* **chat:** keep tables, headings and task lists through sanitisation ([#695](https://github.com/xability/maidr/issues/695)) ([f5e2596](https://github.com/xability/maidr/commit/f5e25969ead420741af8c9677d5e4ca0c3f9ae1f))
* **chat:** let a link's own text be its accessible name ([#700](https://github.com/xability/maidr/issues/700)) ([5ff73fe](https://github.com/xability/maidr/commit/5ff73fe812447d51e2639cf8ff864062ce31b6a9))
* **chat:** make footnote anchors in a chat response resolve ([#704](https://github.com/xability/maidr/issues/704)) ([21d92bc](https://github.com/xability/maidr/commit/21d92bc8399b6650a6f4b6d6233853451203ea05))
* **ui:** give each dialog exactly one title heading ([#666](https://github.com/xability/maidr/issues/666)) ([fa94af1](https://github.com/xability/maidr/commit/fa94af16b318d3bef60846b404a5c30668cafcb2))


### Performance Improvements

* **css:** ship only woff2 for inlined KaTeX fonts ([#668](https://github.com/xability/maidr/issues/668)) ([88ad49c](https://github.com/xability/maidr/commit/88ad49cfc30e45fed98d2338975c40e3f3f4a472))
* **css:** split KaTeX out of maidr.css and load it on demand ([#673](https://github.com/xability/maidr/issues/673)) ([d023724](https://github.com/xability/maidr/commit/d0237241a7f3422ada411ac29ee9f151fd14c1f9))

# [3.75.0](https://github.com/xability/maidr/compare/v3.74.0...v3.75.0) (2026-07-29)


### Bug Fixes

* accept SVG targets in the maidr:bindchart listener ([#653](https://github.com/xability/maidr/issues/653)) ([0c3d7c4](https://github.com/xability/maidr/commit/0c3d7c440fc1d547fe5e184d40aca1b4a0d18641))
* **settings:** close the settings dialog on escape ([#658](https://github.com/xability/maidr/issues/658)) ([16dc4be](https://github.com/xability/maidr/commit/16dc4be98fd9b2f6c8e0070701485cd8722fa060))
* **ui:** name the settings dialog with a rendered title ([#664](https://github.com/xability/maidr/issues/664)) ([6a96f8e](https://github.com/xability/maidr/commit/6a96f8ec44d497c67b8692f19083619e8c59b650))
* **ui:** scope dialog aria-hidden to the modal's own parent ([#659](https://github.com/xability/maidr/issues/659)) ([dbec93c](https://github.com/xability/maidr/commit/dbec93c46dbdb7fe9c249f5eec536b40030636d5))


### Features

* **settings:** report maidr.js version, bundle source and browser in the settings dialog ([#654](https://github.com/xability/maidr/issues/654)) ([ba40d07](https://github.com/xability/maidr/commit/ba40d0775c01dd0e9f24eeba054a71d14d4a2a04))

# [3.74.0](https://github.com/xability/maidr/compare/v3.73.0...v3.74.0) (2026-07-27)


### Bug Fixes

* address audiocontext suspension on menu tones ([#643](https://github.com/xability/maidr/issues/643)) ([f0ea94d](https://github.com/xability/maidr/commit/f0ea94dc3f3b5d25020081309f52e1de81286d0f))
* **audio:** defer empty-state tones behind AudioContext.resume() ([#645](https://github.com/xability/maidr/issues/645)) ([d8176e8](https://github.com/xability/maidr/commit/d8176e8afd516b952305fe584559f3403586c016))
* enable intersection rotor on date-axis multiline layers and speed up Go-To dialog navigation ([#646](https://github.com/xability/maidr/issues/646)) ([5259269](https://github.com/xability/maidr/commit/52592698d835355cd7f861587953be2796914d7e))
* name merged multi-series line layers in the Vega-Lite adapter ([#649](https://github.com/xability/maidr/issues/649)) ([38f0499](https://github.com/xability/maidr/commit/38f0499a6b0f7ee889b30a247d2707b184a89e22))


### Features

* **position:** announce the group name for multiline plots ([#647](https://github.com/xability/maidr/issues/647)) ([ca49158](https://github.com/xability/maidr/commit/ca49158b2d67789733df9576c511f1137f74c28b))

# [3.73.0](https://github.com/xability/maidr/compare/v3.72.1...v3.73.0) (2026-07-13)


### Bug Fixes

* **facet:** restore Y label in example and announce blank axis labels as unavailable ([#640](https://github.com/xability/maidr/issues/640)) ([ff3d508](https://github.com/xability/maidr/commit/ff3d50834d833d6e09d4bad06dc87e224d90f059))


### Features

* **candlestick:** rework delta layer with Ctrl+L toggle, OHLC nav, and directional sonification ([#635](https://github.com/xability/maidr/issues/635)) ([8618376](https://github.com/xability/maidr/commit/861837670c7f4addb56b5a327c7550334ec979e8))
* **description:** support 'd' shortcut at multi-panel figure level ([#638](https://github.com/xability/maidr/issues/638)) ([e35d0b3](https://github.com/xability/maidr/commit/e35d0b342f80967a3bd7e8463dd01372d03eb717))
* **go-to:** format search options, add Esc/Home/End, and open/close audio cues ([#637](https://github.com/xability/maidr/issues/637)) ([8da2ca2](https://github.com/xability/maidr/commit/8da2ca297df133956924f65ef679c4ebf6b78f63))
* improve consistent labels, figure-wide axes, and navigation cues at the multi-panel figure overview ([#639](https://github.com/xability/maidr/issues/639)) ([0904e97](https://github.com/xability/maidr/commit/0904e9715173cd99c38f44f44ff7ca231973293f))

## [3.72.1](https://github.com/xability/maidr/compare/v3.72.0...v3.72.1) (2026-07-06)


### Bug Fixes

* **text:** announce arrow navigation for single-panel plots ([#633](https://github.com/xability/maidr/issues/633)) ([233b98c](https://github.com/xability/maidr/commit/233b98c3d78cf519449d2a23cc4ffda804e9d607))
* **text:** restore edge boundary alert for single-panel navigation ([#634](https://github.com/xability/maidr/issues/634)) ([cceb384](https://github.com/xability/maidr/commit/cceb3845d3c7b011d16518c94792bac27f32f3d4))

# [3.72.0](https://github.com/xability/maidr/compare/v3.71.0...v3.72.0) (2026-07-06)


### Bug Fixes

* capture title from the json ([#616](https://github.com/xability/maidr/issues/616)) ([e347ddd](https://github.com/xability/maidr/commit/e347ddda5a47a2e03fb1ed47495cbbc319c06ec8))
* monitor only the focused layer and stop live-region chatter in live demo ([#622](https://github.com/xability/maidr/issues/622)) ([5a22453](https://github.com/xability/maidr/commit/5a22453a38e778a160dd5d822301c603f094bb0f))
* **rotor:** address orientation-independent candlestick compare + grid-mode re-announce ([#630](https://github.com/xability/maidr/issues/630) items 1–2) ([#631](https://github.com/xability/maidr/issues/631)) ([a112a9f](https://github.com/xability/maidr/commit/a112a9fc9df1b08bcbc33e00a82e5e4182dda2af))
* **rotor:** re-announce compare-mode boundary messages to screen readers ([#629](https://github.com/xability/maidr/issues/629)) ([d734ff4](https://github.com/xability/maidr/commit/d734ff49a45e14f1346f9e5e5fea3a4fffaae602))
* **rotor:** use single-announce rotor boundary messages ([#630](https://github.com/xability/maidr/issues/630) item 3) ([#632](https://github.com/xability/maidr/issues/632)) ([5ff131c](https://github.com/xability/maidr/commit/5ff131cebacf411868fe0f800715c624a260b4f9))


### Features

* **candlestick:** add bullish/bearish/neutral rotor navigation units ([#628](https://github.com/xability/maidr/issues/628)) ([28f0dfc](https://github.com/xability/maidr/commit/28f0dfc839799cd56ebed00b724a1e8ab3cd49f5))
* **candlestick:** add virtual reference-line delta layer with F7 dialog ([#627](https://github.com/xability/maidr/issues/627)) ([ffe0496](https://github.com/xability/maidr/commit/ffe04965c03886f4c3930a6b9624bb648c073c59))
* support multi-panel and faceted plots across all chart-library adapters ([#624](https://github.com/xability/maidr/issues/624)) ([984a7a4](https://github.com/xability/maidr/commit/984a7a4ea7679749525b9db764593f6992e6dfaa))

# [3.71.0](https://github.com/xability/maidr/compare/v3.70.0...v3.71.0) (2026-06-29)


### Features

* add auditory directional guidance towards svg element with mouse ([#587](https://github.com/xability/maidr/issues/587)) ([301109b](https://github.com/xability/maidr/commit/301109b8c2e44016cda2c47a12a7eb1daac182f7)), closes [#3](https://github.com/xability/maidr/issues/3) [#2](https://github.com/xability/maidr/issues/2) [#1](https://github.com/xability/maidr/issues/1) [#4](https://github.com/xability/maidr/issues/4) [#6](https://github.com/xability/maidr/issues/6) [#7](https://github.com/xability/maidr/issues/7)

# [3.70.0](https://github.com/xability/maidr/compare/v3.69.0...v3.70.0) (2026-06-15)


### Features

* add Ollama support and live model discovery to maidrAI ([#621](https://github.com/xability/maidr/issues/621)) ([498089c](https://github.com/xability/maidr/commit/498089cbcbd8d79bfc9c061ef2810b34d1317ff9))
* add realtime/streaming data support ([#620](https://github.com/xability/maidr/issues/620)) ([10424aa](https://github.com/xability/maidr/commit/10424aa2ff0966039392f4dc3888c139115e6316))

# [3.69.0](https://github.com/xability/maidr/compare/v3.68.0...v3.69.0) (2026-05-28)


### Features

* add amCharts 5 binder for MAIDR ([#544](https://github.com/xability/maidr/issues/544)) ([#560](https://github.com/xability/maidr/issues/560)) ([58294b7](https://github.com/xability/maidr/commit/58294b7d3aa7279d90a847925a3388596f4c320a))
* add AnyChart charting library adapter ([#545](https://github.com/xability/maidr/issues/545)) ([#557](https://github.com/xability/maidr/issues/557)) ([b9bf719](https://github.com/xability/maidr/commit/b9bf719083373407770a1aa75ad8c3c621300124))
* add Frappe Charts integration examples ([#546](https://github.com/xability/maidr/issues/546)) ([#559](https://github.com/xability/maidr/issues/559)) ([ed09586](https://github.com/xability/maidr/commit/ed095860c88f9f042a9b4e01d7d343ecd82ed3e9))
* add Highcharts charting library adapter ([#549](https://github.com/xability/maidr/issues/549)) ([cdb0cfb](https://github.com/xability/maidr/commit/cdb0cfb12650798020920e8ca3ceb25069ab2795)), closes [#539](https://github.com/xability/maidr/issues/539)
* add Victory charting library support ([#558](https://github.com/xability/maidr/issues/558)) ([52f3f91](https://github.com/xability/maidr/commit/52f3f9122b6d626452a300a31153dfdff941c008)), closes [#543](https://github.com/xability/maidr/issues/543)

# [3.68.0](https://github.com/xability/maidr/compare/v3.67.0...v3.68.0) (2026-05-25)


### Features

* add Chart.js charting library support ([#538](https://github.com/xability/maidr/issues/538)) ([#554](https://github.com/xability/maidr/issues/554)) ([eaefcfc](https://github.com/xability/maidr/commit/eaefcfc03424f6a23f07baf334c1790b02b11df6))

# [3.67.0](https://github.com/xability/maidr/compare/v3.66.1...v3.67.0) (2026-05-07)


### Features

* description modal with d key ([#592](https://github.com/xability/maidr/issues/592)) ([797ecce](https://github.com/xability/maidr/commit/797eccee61de3e6488c8fa48ebb4a36da5334423))
* let user select braille display model ([#608](https://github.com/xability/maidr/issues/608)) ([c2886bb](https://github.com/xability/maidr/commit/c2886bb46c6141a49b2cde1798c37b481dfd91ca))

## [3.66.1](https://github.com/xability/maidr/compare/v3.66.0...v3.66.1) (2026-05-04)


### Bug Fixes

* harden altair adapter pipeline across line, box, count, dodged plots ([#609](https://github.com/xability/maidr/issues/609)) ([14a08a4](https://github.com/xability/maidr/commit/14a08a408788a7e7ef3474079cbe392487c1c15f))

# [3.66.0](https://github.com/xability/maidr/compare/v3.65.0...v3.66.0) (2026-05-02)


### Bug Fixes

* honor custom z label in multiline plots and align l z with l x / l y semantics ([#607](https://github.com/xability/maidr/issues/607)) ([7741e85](https://github.com/xability/maidr/commit/7741e85347fbffa9ebdb7a2cd913ac66204c9a08))


### Features

* add intersecting point rotor mode for multiline plots ([#604](https://github.com/xability/maidr/issues/604)) ([b4f8257](https://github.com/xability/maidr/commit/b4f8257c45ac85aa0edd71d142142aa5c6716fdb)), closes [#2](https://github.com/xability/maidr/issues/2) [#3](https://github.com/xability/maidr/issues/3) [#4](https://github.com/xability/maidr/issues/4) [#1](https://github.com/xability/maidr/issues/1) [#1](https://github.com/xability/maidr/issues/1)
* add Vega-Lite adapter for accessible chart binding ([#540](https://github.com/xability/maidr/issues/540)) ([#556](https://github.com/xability/maidr/issues/556)) ([86ec308](https://github.com/xability/maidr/commit/86ec3085ca94b13225221326ff6769af171575ff))

# [3.65.0](https://github.com/xability/maidr/compare/v3.64.1...v3.65.0) (2026-04-28)


### Features

* add D3.js charting library support via maidr/d3 binder ([#551](https://github.com/xability/maidr/issues/551)) ([03f1dc6](https://github.com/xability/maidr/commit/03f1dc693b590ac9df6da19f868a677f19b5cffe)), closes [#537](https://github.com/xability/maidr/issues/537)

## [3.64.1](https://github.com/xability/maidr/compare/v3.64.0...v3.64.1) (2026-04-23)


### Bug Fixes

* refactor axes configuration ([#603](https://github.com/xability/maidr/issues/603)) ([e294a86](https://github.com/xability/maidr/commit/e294a86f540744885677c8d5b67949c61ee6c92a))

# [3.64.0](https://github.com/xability/maidr/compare/v3.63.1...v3.64.0) (2026-04-22)


### Features

* support simultaneous representation of multiple traces in multiline braille displays ([#599](https://github.com/xability/maidr/issues/599)) ([b0e6281](https://github.com/xability/maidr/commit/b0e6281c5caed16173baecddf7ff5cd94d69a6ac))

## [3.63.1](https://github.com/xability/maidr/compare/v3.63.0...v3.63.1) (2026-04-17)


### Bug Fixes

* change fill to z and fix minor regressions ([#602](https://github.com/xability/maidr/issues/602)) ([fa4b4ec](https://github.com/xability/maidr/commit/fa4b4ec520a2d6d5e141f674569bb333acf24e1b))

# [3.63.0](https://github.com/xability/maidr/compare/v3.62.0...v3.63.0) (2026-04-16)


### Features

* add Google Charts integration adapter ([#541](https://github.com/xability/maidr/issues/541)) ([#552](https://github.com/xability/maidr/issues/552)) ([d7357f8](https://github.com/xability/maidr/commit/d7357f8c56e137ec89927572a583114c3b0ba7e8))

# [3.62.0](https://github.com/xability/maidr/compare/v3.61.0...v3.62.0) (2026-04-13)


### Bug Fixes

* braille cursor issue and extra braille text at beginning in nvda eliminated ([#596](https://github.com/xability/maidr/issues/596)) ([5e0d998](https://github.com/xability/maidr/commit/5e0d9982e11bc55d436aee7de6bb2c6fca1febd1))


### Features

* enable automatic keybinding capture in help menu ([#597](https://github.com/xability/maidr/issues/597)) ([d207bc0](https://github.com/xability/maidr/commit/d207bc0de20b753498268c290e6ce8d9132bd8e0))

# [3.61.0](https://github.com/xability/maidr/compare/v3.60.1...v3.61.0) (2026-04-08)


### Features

* add Recharts adapter for accessible chart integration ([#555](https://github.com/xability/maidr/issues/555)) ([2d4e4e4](https://github.com/xability/maidr/commit/2d4e4e4286dc0cc1b10ba68b155f01d0408bd789)), closes [#542](https://github.com/xability/maidr/issues/542)

## [3.60.1](https://github.com/xability/maidr/compare/v3.60.0...v3.60.1) (2026-04-08)


### Bug Fixes

* improve scatter plot grid navigation ([#595](https://github.com/xability/maidr/issues/595)) ([615219c](https://github.com/xability/maidr/commit/615219cb148364060b9a607f23f25ac0ea5484a8))

# [3.60.0](https://github.com/xability/maidr/compare/v3.59.2...v3.60.0) (2026-04-08)


### Features

* plotly js adapter ([#591](https://github.com/xability/maidr/issues/591)) ([a3a49e3](https://github.com/xability/maidr/commit/a3a49e31b98d44ad53fd3ec3bea16b6fa93735bb))

## [3.59.2](https://github.com/xability/maidr/compare/v3.59.1...v3.59.2) (2026-04-07)


### Bug Fixes

* escape key works in braille mode for subplot exit ([#593](https://github.com/xability/maidr/issues/593)) ([e30144a](https://github.com/xability/maidr/commit/e30144a19ce020d9d6b0071b3fbfcb6b2554e344))

## [3.59.1](https://github.com/xability/maidr/compare/v3.59.0...v3.59.1) (2026-04-02)


### Bug Fixes

* fetch braille output length from settings ([#590](https://github.com/xability/maidr/issues/590)) ([b64fb4e](https://github.com/xability/maidr/commit/b64fb4ecd8f7724c18987d4586f3b478cf3e5401))

# [3.59.0](https://github.com/xability/maidr/compare/v3.58.3...v3.59.0) (2026-04-01)


### Features

* support grid based movement for scatterplots ([#570](https://github.com/xability/maidr/issues/570)) ([951166e](https://github.com/xability/maidr/commit/951166ede1ff4338df47015359b8cdae9c51df94))

## [3.58.3](https://github.com/xability/maidr/compare/v3.58.2...v3.58.3) (2026-03-26)


### Bug Fixes

* clarify scatterplot without line layer ([#589](https://github.com/xability/maidr/issues/589)) ([a70daf8](https://github.com/xability/maidr/commit/a70daf8818bdf4359403f0c5c3caa48881f36cf6))

## [3.58.2](https://github.com/xability/maidr/compare/v3.58.1...v3.58.2) (2026-03-16)


### Bug Fixes

* clarify point or slope intersection in multiline plot ([#582](https://github.com/xability/maidr/issues/582)) ([d1931ae](https://github.com/xability/maidr/commit/d1931ae82b5f88e61981e6b6943d7ca1d18f6b18))

## [3.58.1](https://github.com/xability/maidr/compare/v3.58.0...v3.58.1) (2026-03-13)


### Bug Fixes

* unify instruction text announcement ([#583](https://github.com/xability/maidr/issues/583)) ([76859e7](https://github.com/xability/maidr/commit/76859e748fe429ae5eb908c608c452c13b13bf18))

# [3.58.0](https://github.com/xability/maidr/compare/v3.57.0...v3.58.0) (2026-03-13)


### Features

* support plotly plots ([#577](https://github.com/xability/maidr/issues/577)) ([acd6f89](https://github.com/xability/maidr/commit/acd6f89bee204b03d5842a52e93651708e187aaa))

# [3.57.0](https://github.com/xability/maidr/compare/v3.56.0...v3.57.0) (2026-03-12)


### Features

* notify users of current position with p key ([7e0172a](https://github.com/xability/maidr/commit/7e0172a554d4f83d2d38ef7fcedb4cc2107e700d))

# [3.56.0](https://github.com/xability/maidr/compare/v3.55.2...v3.56.0) (2026-03-10)


### Features

* go to extrema in heatmap ([#569](https://github.com/xability/maidr/issues/569)) ([7946bdc](https://github.com/xability/maidr/commit/7946bdc5e63218388a13c42afa85f44914ac1ca4))

## [3.55.2](https://github.com/xability/maidr/compare/v3.55.1...v3.55.2) (2026-03-07)


### Bug Fixes

* support svg polygon element highlighting ([#568](https://github.com/xability/maidr/issues/568)) ([0098c1f](https://github.com/xability/maidr/commit/0098c1f9103f32020883afa6815c1282b94fabbd))

## [3.55.1](https://github.com/xability/maidr/compare/v3.55.0...v3.55.1) (2026-03-05)


### Bug Fixes

* address violin plot horizonatal orientation bug ([#567](https://github.com/xability/maidr/issues/567)) ([f9efcdc](https://github.com/xability/maidr/commit/f9efcdcd89b8d3a25df076e4133510251ccbfb12))

# [3.55.0](https://github.com/xability/maidr/compare/v3.54.0...v3.55.0) (2026-03-05)


### Features

* go to intersection ([#563](https://github.com/xability/maidr/issues/563)) ([fc19a99](https://github.com/xability/maidr/commit/fc19a994c51e891c46bf083f22c2bd6ec8446af6))

# [3.54.0](https://github.com/xability/maidr/compare/v3.53.0...v3.54.0) (2026-03-04)


### Features

* support matplotlib violin plot ([#510](https://github.com/xability/maidr/issues/510)) ([30b16c3](https://github.com/xability/maidr/commit/30b16c32e50acfb420651974fcbaa3de7b3507c6))

# [3.53.0](https://github.com/xability/maidr/compare/v3.52.0...v3.53.0) (2026-02-26)


### Bug Fixes

* address empty space SR announcement in react comps (JAWS & NVDA) ([#564](https://github.com/xability/maidr/issues/564)) ([d180d2e](https://github.com/xability/maidr/commit/d180d2edaa9e1a51c4e58dd8537ce47100b3af5e))


### Features

* address JAWS/NVDA not recognizing image assets ([#565](https://github.com/xability/maidr/issues/565)) ([c41495d](https://github.com/xability/maidr/commit/c41495dc19750f20c1b6d42c315d5b6272fafbee))

# [3.52.0](https://github.com/xability/maidr/compare/v3.51.1...v3.52.0) (2026-02-25)


### Features

* restore screen reader graphics navigation for interactive charts ([#561](https://github.com/xability/maidr/issues/561)) ([9e3a1e5](https://github.com/xability/maidr/commit/9e3a1e5f9cc094b9efd778a68d169bd475c86467))

## [3.51.1](https://github.com/xability/maidr/compare/v3.51.0...v3.51.1) (2026-02-25)


### Bug Fixes

* address scatter plot navigation ([#562](https://github.com/xability/maidr/issues/562)) ([3b12fa8](https://github.com/xability/maidr/commit/3b12fa822cc0c821a14b06e325b117ec67dfea88))

# [3.51.0](https://github.com/xability/maidr/compare/v3.50.1...v3.51.0) (2026-02-23)


### Features

* react component ([#532](https://github.com/xability/maidr/issues/532)) ([b5ce186](https://github.com/xability/maidr/commit/b5ce186aebb8ebc5b34f5585992c3ce7fedb5cdc))

## [3.50.1](https://github.com/xability/maidr/compare/v3.50.0...v3.50.1) (2026-02-19)


### Bug Fixes

* remove JAWS/NVDA special char announcement for spacebar ([#530](https://github.com/xability/maidr/issues/530)) ([6939df9](https://github.com/xability/maidr/commit/6939df90573e93a1b8859cfe7cc6897ef155a247))

# [3.50.0](https://github.com/xability/maidr/compare/v3.49.0...v3.50.0) (2026-02-17)


### Features

* fix terse mode label announcements ([#525](https://github.com/xability/maidr/issues/525)) ([c2c5c27](https://github.com/xability/maidr/commit/c2c5c27b59ca359fb5c34860ffba7c81daf7bcf7))

# [3.49.0](https://github.com/xability/maidr/compare/v3.48.1...v3.49.0) (2026-02-10)


### Features

* smooth stereo panning ([#518](https://github.com/xability/maidr/issues/518)) ([b464c87](https://github.com/xability/maidr/commit/b464c87aed31aafca1865d87c0d391f3efcd54db))

## [3.48.1](https://github.com/xability/maidr/compare/v3.48.0...v3.48.1) (2026-02-07)


### Bug Fixes

* resolve layer switching regression ([#519](https://github.com/xability/maidr/issues/519)) ([2433ce9](https://github.com/xability/maidr/commit/2433ce9134b8bd76d698c734e2c1e2ceaebcb2fc))

# [3.48.0](https://github.com/xability/maidr/compare/v3.47.0...v3.48.0) (2026-01-31)


### Features

* fix audio panning for line plots ([#516](https://github.com/xability/maidr/issues/516)) ([47d6122](https://github.com/xability/maidr/commit/47d61221655642ed0c42b8ed97ac9b38b46388d3))

# [3.47.0](https://github.com/xability/maidr/compare/v3.46.2...v3.47.0) (2026-01-30)


### Features

* support custom formatting ([#515](https://github.com/xability/maidr/issues/515)) ([52ee8bb](https://github.com/xability/maidr/commit/52ee8bb768269dc4c23196c9a9b1669e35e5722d))

## [3.46.2](https://github.com/xability/maidr/compare/v3.46.1...v3.46.2) (2026-01-28)


### Bug Fixes

* add back sine, square, sawtooth, triangle waveforms ([#514](https://github.com/xability/maidr/issues/514)) ([94f3db3](https://github.com/xability/maidr/commit/94f3db34e7a44ea94518a9d9417f1580db3a96d2))

## [3.46.1](https://github.com/xability/maidr/compare/v3.46.0...v3.46.1) (2026-01-28)


### Bug Fixes

* exit l scope when axis/figure metadata is present ([#513](https://github.com/xability/maidr/issues/513)) ([c19b2f5](https://github.com/xability/maidr/commit/c19b2f53daf7041fdf3668648de2b78a8a61455a))

# [3.46.0](https://github.com/xability/maidr/compare/v3.45.0...v3.46.0) (2026-01-27)


### Features

* fix label scope freeze wherever data is not available ([#512](https://github.com/xability/maidr/issues/512)) ([ddc3de9](https://github.com/xability/maidr/commit/ddc3de99f66e284ceef828fb59f626ff5e16ef4a))

# [3.45.0](https://github.com/xability/maidr/compare/v3.44.1...v3.45.0) (2026-01-19)


### Features

* support high contrast mode via C toggle key ([#406](https://github.com/xability/maidr/issues/406)) ([68c9bac](https://github.com/xability/maidr/commit/68c9bac2ce3c8704f1fe7864813fd4413e65b840))

## [3.44.1](https://github.com/xability/maidr/compare/v3.44.0...v3.44.1) (2026-01-11)


### Reverts

* Revert "feat: support matplotlib violin plot ([#492](https://github.com/xability/maidr/issues/492))" ([#509](https://github.com/xability/maidr/issues/509)) ([a4ce32c](https://github.com/xability/maidr/commit/a4ce32c4901c9c58b8a3d5704b14bb25558b8715))

# [3.44.0](https://github.com/xability/maidr/compare/v3.43.1...v3.44.0) (2026-01-11)


### Features

* support matplotlib violin plot ([#492](https://github.com/xability/maidr/issues/492)) ([e2c9435](https://github.com/xability/maidr/commit/e2c9435a5263bc974a9d6de7919129e5e782ac88))

## [3.43.1](https://github.com/xability/maidr/compare/v3.43.0...v3.43.1) (2025-12-24)


### Bug Fixes

* fix build error ([#507](https://github.com/xability/maidr/issues/507)) ([e8113c2](https://github.com/xability/maidr/commit/e8113c234e7db46c58bf4e3e27f1b22934609faf))

# [3.43.0](https://github.com/xability/maidr/compare/v3.42.4...v3.43.0) (2025-12-24)


### Features

* extend rotor text mode, sonification ([#506](https://github.com/xability/maidr/issues/506)) ([24d5bac](https://github.com/xability/maidr/commit/24d5bac79770f611f2138090cc7c2f1a63587933))

## [3.42.4](https://github.com/xability/maidr/compare/v3.42.3...v3.42.4) (2025-12-23)


### Bug Fixes

* release wf ([#504](https://github.com/xability/maidr/issues/504)) ([487b932](https://github.com/xability/maidr/commit/487b932d153ede20202bd5a82b2f6b9ddb213cc2))

## [3.42.3](https://github.com/xability/maidr/compare/v3.42.2...v3.42.3) (2025-12-23)


### Bug Fixes

* add plot listener ([#502](https://github.com/xability/maidr/issues/502)) ([861b826](https://github.com/xability/maidr/commit/861b8260dc5fcdd915a9c03aeedca6aba249aadd))

## [3.42.2](https://github.com/xability/maidr/compare/v3.42.1...v3.42.2) (2025-12-19)


### Bug Fixes

* add env config, artifact for logs ([#500](https://github.com/xability/maidr/issues/500)) ([b6e5106](https://github.com/xability/maidr/commit/b6e5106ee532d278a8a0868eeaf34a04dd681367))

## [3.42.1](https://github.com/xability/maidr/compare/v3.42.0...v3.42.1) (2025-12-19)


### Bug Fixes

* remove cache ([#499](https://github.com/xability/maidr/issues/499)) ([a92f7d6](https://github.com/xability/maidr/commit/a92f7d6da3d8cdeffb5002b56087bc5c76bdca25))
* remove npm config from interfering ([#498](https://github.com/xability/maidr/issues/498)) ([8966902](https://github.com/xability/maidr/commit/8966902dbfaae833fb02f221fca6b6115a8ef20f))

# [3.42.0](https://github.com/xability/maidr/compare/v3.41.0...v3.42.0) (2025-12-19)


### Features

* add provenance flag to npm publish command ([#497](https://github.com/xability/maidr/issues/497)) ([d68ff62](https://github.com/xability/maidr/commit/d68ff62a4fb7580095fc1df06e4718a0fdffcb9f))

# [3.41.0](https://github.com/xability/maidr/compare/v3.40.0...v3.41.0) (2025-12-19)


### Features

* test release on PR merge ([#496](https://github.com/xability/maidr/issues/496)) ([823f072](https://github.com/xability/maidr/commit/823f072b6616cbc3e7ba3e1387de95dfe7d6d48b))

# [3.40.0](https://github.com/xability/maidr/compare/v3.39.0...v3.40.0) (2025-12-19)


### Bug Fixes

* test release workflow ([#493](https://github.com/xability/maidr/issues/493)) ([ad9a64d](https://github.com/xability/maidr/commit/ad9a64d56b457da60d8ed4073436175b018c626e))


### Features

* change release yml for trusted publishing ([#494](https://github.com/xability/maidr/issues/494)) ([c1d6955](https://github.com/xability/maidr/commit/c1d6955e3411f6ecf5bac93ae0b251bc90d4983a))
* fix smooth plot naming conventions ([#488](https://github.com/xability/maidr/issues/488)) ([cd48595](https://github.com/xability/maidr/commit/cd48595efeb84b37bedf025d9337ab4196481ad5))
* integrate claude code ([#484](https://github.com/xability/maidr/issues/484)) ([#485](https://github.com/xability/maidr/issues/485)) ([490b87c](https://github.com/xability/maidr/commit/490b87c49ce7e195a9a38a7721c88f01fd1cd3bb))
* push release ([#490](https://github.com/xability/maidr/issues/490)) ([a027250](https://github.com/xability/maidr/commit/a0272505306e1858b579aa7ed147fe0675eda319))

# [3.39.0](https://github.com/xability/maidr/compare/v3.38.1...v3.39.0) (2025-12-09)


### Features

* support violin plot ([#477](https://github.com/xability/maidr/issues/477)) ([d68343f](https://github.com/xability/maidr/commit/d68343f0ca370adc05e74d420cc43897a8ca9a0b))

## [3.38.1](https://github.com/xability/maidr/compare/v3.38.0...v3.38.1) (2025-12-02)


### Bug Fixes

* removing version, semantic release to release new version tag ([#482](https://github.com/xability/maidr/issues/482)) ([dc2bf34](https://github.com/xability/maidr/commit/dc2bf3443bd4e5fa3069f5013669cb96bcdf36d4))

# [3.38.0](https://github.com/xability/maidr/compare/v3.37.0...v3.38.0) (2025-12-02)


### Features

* braille architecture chnage ([#481](https://github.com/xability/maidr/issues/481)) ([60c2c18](https://github.com/xability/maidr/commit/60c2c1867c7e970eccd338fb268d2753a2723cf1))

# [3.38.0](https://github.com/xability/maidr/compare/v3.37.0...v3.38.0) (2025-12-02)


### Features

* braille architecture chnage ([#481](https://github.com/xability/maidr/issues/481)) ([60c2c18](https://github.com/xability/maidr/commit/60c2c1867c7e970eccd338fb268d2753a2723cf1))

# [3.38.0](https://github.com/xability/maidr/compare/v3.37.0...v3.38.0) (2025-12-02)


### Features

* braille architecture chnage ([#481](https://github.com/xability/maidr/issues/481)) ([60c2c18](https://github.com/xability/maidr/commit/60c2c1867c7e970eccd338fb268d2753a2723cf1))

# [3.37.0](https://github.com/xability/maidr/compare/v3.36.3...v3.37.0) (2025-11-13)


### Features

* add onHover settings for scatterplots ([#446](https://github.com/xability/maidr/issues/446)) ([ba27f08](https://github.com/xability/maidr/commit/ba27f087ffc1e509c550d08c4d3c0a7b61a9030a)), closes [#453](https://github.com/xability/maidr/issues/453) [#454](https://github.com/xability/maidr/issues/454) [#447](https://github.com/xability/maidr/issues/447)

## [3.36.3](https://github.com/xability/maidr/compare/v3.36.2...v3.36.3) (2025-11-11)


### Bug Fixes

* address smooth plot braille not functional ([#468](https://github.com/xability/maidr/issues/468)) ([7c79cc1](https://github.com/xability/maidr/commit/7c79cc1429b2d132a9c433499809118e2171e05a))

## [3.36.2](https://github.com/xability/maidr/compare/v3.36.1...v3.36.2) (2025-11-04)


### Bug Fixes

* address selector failures in boxplot ([#465](https://github.com/xability/maidr/issues/465)) ([76ef8d3](https://github.com/xability/maidr/commit/76ef8d33f99b885fb360f3a17e2736cc991fdd57))

## [3.36.1](https://github.com/xability/maidr/compare/v3.36.0...v3.36.1) (2025-11-02)


### Bug Fixes

* address boxplot label misalignment ([#464](https://github.com/xability/maidr/issues/464)) ([6ec7db7](https://github.com/xability/maidr/commit/6ec7db715e84da6dc64f3c20010dedb2204db593))

# [3.36.0](https://github.com/xability/maidr/compare/v3.35.0...v3.36.0) (2025-10-31)


### Features

* support custom dom ordering ([#461](https://github.com/xability/maidr/issues/461)) ([ddf3bf4](https://github.com/xability/maidr/commit/ddf3bf43d42140c60abfb925ea70a6a881ba8f68))

# [3.35.0](https://github.com/xability/maidr/compare/v3.34.0...v3.35.0) (2025-10-30)


### Features

* support for both maidr-data & maidr payload within svg ([#460](https://github.com/xability/maidr/issues/460)) ([8611c69](https://github.com/xability/maidr/commit/8611c6983eff11ca6f1b910235460b866f6345bb))

# [3.34.0](https://github.com/xability/maidr/compare/v3.33.0...v3.34.0) (2025-10-27)


### Features

* support rotor-based navigation via alt+shift+arrowup or arrowdown ([#429](https://github.com/xability/maidr/issues/429)) ([3ff61ec](https://github.com/xability/maidr/commit/3ff61ecaee55744390d1174245b68be0908371c2)), closes [#432](https://github.com/xability/maidr/issues/432) [#433](https://github.com/xability/maidr/issues/433) [#437](https://github.com/xability/maidr/issues/437) [#436](https://github.com/xability/maidr/issues/436)
* trigger release for rotor fature ([#457](https://github.com/xability/maidr/issues/457)) ([bd6e5ff](https://github.com/xability/maidr/commit/bd6e5ff33006d882b6904f6b1115f2f7083abee7))

# [3.33.0](https://github.com/xability/maidr/compare/v3.32.0...v3.33.0) (2025-10-23)


### Features

* starting position is always lower left ([#455](https://github.com/xability/maidr/issues/455)) ([96c3a75](https://github.com/xability/maidr/commit/96c3a75fecafbbc76eab73c63a0b65c05bd3d7dd))

# [3.32.0](https://github.com/xability/maidr/compare/v3.31.0...v3.32.0) (2025-10-15)


### Features

* support reverse dom ordering for dodged/stacked plots ([#453](https://github.com/xability/maidr/issues/453)) ([f61e7e0](https://github.com/xability/maidr/commit/f61e7e0a9d9c64808d043b3f98b81f262c554365))

# [3.31.0](https://github.com/xability/maidr/compare/v3.30.1...v3.31.0) (2025-10-10)


### Bug Fixes

* address issue where esc doesn't work after toggling to label scope ([#444](https://github.com/xability/maidr/issues/444)) ([b54cd4b](https://github.com/xability/maidr/commit/b54cd4b9ddb3fc8db025bb5940fd9802cbdbced3))


### Features

* support outlier visual highlight in boxplots ([#450](https://github.com/xability/maidr/issues/450)) ([979a390](https://github.com/xability/maidr/commit/979a3905ed3ef5af5fd7c137842837d9309d5ff5))

## [3.30.1](https://github.com/xability/maidr/compare/v3.30.0...v3.30.1) (2025-09-22)


### Bug Fixes

* addressed an issue where the LLM response hangs on chart descriptions regardless of the user prompt ([#443](https://github.com/xability/maidr/issues/443)) ([faf63fe](https://github.com/xability/maidr/commit/faf63feda47294d6f830409c5ea526629a291e43))

# [3.30.0](https://github.com/xability/maidr/compare/v3.29.0...v3.30.0) (2025-09-18)


### Features

* remove boxplot hover functionality ([#442](https://github.com/xability/maidr/issues/442)) ([d28f54d](https://github.com/xability/maidr/commit/d28f54da14aa35849fbe516c0b70f992abca36a1))
* retain boxplot labels case ([#441](https://github.com/xability/maidr/issues/441)) ([6a94a5d](https://github.com/xability/maidr/commit/6a94a5dd62277916310ceaaa240df2233359911d))

# [3.29.0](https://github.com/xability/maidr/compare/v3.28.0...v3.29.0) (2025-09-18)


### Features

* revert onhover ([#440](https://github.com/xability/maidr/issues/440)) ([9e45d5e](https://github.com/xability/maidr/commit/9e45d5e9143eaafa1f98569796ff832e044cd174))

# [3.28.0](https://github.com/xability/maidr/compare/v3.27.1...v3.28.0) (2025-09-17)


### Features

* support mouse hover visual highlight ([#436](https://github.com/xability/maidr/issues/436)) ([621b5fe](https://github.com/xability/maidr/commit/621b5fed13d2e4881529d1fe49207e782b6d7780))

## [3.27.1](https://github.com/xability/maidr/compare/v3.27.0...v3.27.1) (2025-09-15)


### Bug Fixes

* address pending welcome message in chat and auto scroll ([#437](https://github.com/xability/maidr/issues/437)) ([609eefb](https://github.com/xability/maidr/commit/609eefb3333f6513d22b27c10c2091f41c584cb0))

# [3.27.0](https://github.com/xability/maidr/compare/v3.26.1...v3.27.0) (2025-09-12)


### Features

* fix subplot nav announcements & cleanup junk in chat component ([#433](https://github.com/xability/maidr/issues/433)) ([97b88f2](https://github.com/xability/maidr/commit/97b88f24f9bb03bb90b4acc3a12e51f75f97bcd7))

## [3.26.1](https://github.com/xability/maidr/compare/v3.26.0...v3.26.1) (2025-09-08)


### Bug Fixes

* address multi-panel plot navigation ([#432](https://github.com/xability/maidr/issues/432)) ([4d5bab9](https://github.com/xability/maidr/commit/4d5bab9a80ebcf66ca587fde7507e39e98d2b730))

# [3.26.0](https://github.com/xability/maidr/compare/v3.25.0...v3.26.0) (2025-09-04)


### Features

* go to extrema/ Specific point for Line plots via g key ([#426](https://github.com/xability/maidr/issues/426)) ([2ff729c](https://github.com/xability/maidr/commit/2ff729c73428fc74d3c1804af819e6aac171e20d))

# [3.25.0](https://github.com/xability/maidr/compare/v3.24.0...v3.25.0) (2025-09-03)


### Features

* add command palette ([#354](https://github.com/xability/maidr/issues/354)) ([0445e24](https://github.com/xability/maidr/commit/0445e248669400a421f87f96d1b3eef4dfc5bb7a))

# [3.24.0](https://github.com/xability/maidr/compare/v3.23.3...v3.24.0) (2025-09-02)


### Features

* go to specific value in candlestick plots ([#427](https://github.com/xability/maidr/issues/427)) ([b1d1191](https://github.com/xability/maidr/commit/b1d11914ee576285db9a6d8d72fc543bdfcdc6bb)), closes [#428](https://github.com/xability/maidr/issues/428)

## [3.23.3](https://github.com/xability/maidr/compare/v3.23.2...v3.23.3) (2025-08-20)


### Bug Fixes

* address nav bug after title diplay ([#424](https://github.com/xability/maidr/issues/424)) ([f309eff](https://github.com/xability/maidr/commit/f309effe588fd34360851a1f414b7298e80bb632))

## [3.23.2](https://github.com/xability/maidr/compare/v3.23.1...v3.23.2) (2025-08-20)


### Bug Fixes

* address boundary spatial audio bug ([#423](https://github.com/xability/maidr/issues/423)) ([7a97d0b](https://github.com/xability/maidr/commit/7a97d0b2f2488af54db119501153fa632aaf4e0a))

## [3.23.1](https://github.com/xability/maidr/compare/v3.23.0...v3.23.1) (2025-08-19)


### Bug Fixes

* address boundary spatial audio bug ([#422](https://github.com/xability/maidr/issues/422)) ([008bf22](https://github.com/xability/maidr/commit/008bf2245f1faf271a0f167d451b5187f6b65b92))

# [3.23.0](https://github.com/xability/maidr/compare/v3.22.1...v3.23.0) (2025-08-19)


### Features

* go-to navigation for candlestick plots ([#418](https://github.com/xability/maidr/issues/418)) ([91a00ff](https://github.com/xability/maidr/commit/91a00ffdd3cce385eb57feba9a6cde393803d6a9))

## [3.22.1](https://github.com/xability/maidr/compare/v3.22.0...v3.22.1) (2025-08-15)


### Bug Fixes

* address screen reader announcement freeze ([#416](https://github.com/xability/maidr/issues/416)) ([caa6229](https://github.com/xability/maidr/commit/caa62290d34e0215913d34363227aacfba73c7cf))

# [3.22.0](https://github.com/xability/maidr/compare/v3.21.1...v3.22.0) (2025-08-12)


### Features

* announce group count in multiline plot instructions with edge case handling ([#409](https://github.com/xability/maidr/issues/409)) ([84db540](https://github.com/xability/maidr/commit/84db54020525941468bcb4baa0545e660cf983d9))

## [3.21.1](https://github.com/xability/maidr/compare/v3.21.0...v3.21.1) (2025-08-12)


### Bug Fixes

* **display:** reset focus on teardown to prevent missing braille view ([#410](https://github.com/xability/maidr/issues/410)) ([c1d6a94](https://github.com/xability/maidr/commit/c1d6a94624d4c27c2a969e9b7de3e052dcfbe72a))

# [3.21.0](https://github.com/xability/maidr/compare/v3.20.4...v3.21.0) (2025-08-11)


### Features

* **candlestick:** support visual highlight per segment ([#407](https://github.com/xability/maidr/issues/407)) ([3423669](https://github.com/xability/maidr/commit/3423669016dfccecae32637b0915ab0b17c9e360))

## [3.20.4](https://github.com/xability/maidr/compare/v3.20.3...v3.20.4) (2025-08-01)


### Bug Fixes

* adress audio service error in safari ([#404](https://github.com/xability/maidr/issues/404)) ([4642af3](https://github.com/xability/maidr/commit/4642af3e554f75e9c1f53d25227671c47af0d255))

## [3.20.3](https://github.com/xability/maidr/compare/v3.20.2...v3.20.3) (2025-07-29)


### Bug Fixes

* correct candlestick text formatting issues in terse and verbose modes ([#400](https://github.com/xability/maidr/issues/400)) ([9198858](https://github.com/xability/maidr/commit/919885801352f0c0d2c6d01a38cc5a9b10d83d78))

## [3.20.2](https://github.com/xability/maidr/compare/v3.20.1...v3.20.2) (2025-07-24)


### Bug Fixes

* correct react tooltip ([#398](https://github.com/xability/maidr/issues/398)) ([1a1404f](https://github.com/xability/maidr/commit/1a1404fea099a528e166e19ac1223b534d05b891))

## [3.20.1](https://github.com/xability/maidr/compare/v3.20.0...v3.20.1) (2025-07-24)


### Bug Fixes

* reset trace state in multi-panel plots and refactor layer switch ([#403](https://github.com/xability/maidr/issues/403)) ([69d1f2f](https://github.com/xability/maidr/commit/69d1f2f98aaa32a32c722986a187a40a2d88f8dc))

# [3.20.0](https://github.com/xability/maidr/compare/v3.19.0...v3.20.0) (2025-07-23)


### Features

* add volatility to candlestick plot ([#397](https://github.com/xability/maidr/issues/397)) ([ce0facf](https://github.com/xability/maidr/commit/ce0facfa622e4560421e0504f6c1c4993872ac96))

# [3.19.0](https://github.com/xability/maidr/compare/v3.18.4...v3.19.0) (2025-07-23)


### Features

* add boundary for layer navigation ([#393](https://github.com/xability/maidr/issues/393)) ([3d36d32](https://github.com/xability/maidr/commit/3d36d32fe8ef0e4e3f5b31282575eba2704ff4b6))

## [3.18.4](https://github.com/xability/maidr/compare/v3.18.3...v3.18.4) (2025-07-23)


### Bug Fixes

* address layer switch logic and reset tracestate on subplot entry ([#396](https://github.com/xability/maidr/issues/396)) ([04b08b9](https://github.com/xability/maidr/commit/04b08b92a9dce480366f81e83bff50af00f20b52))

## [3.18.3](https://github.com/xability/maidr/compare/v3.18.2...v3.18.3) (2025-07-16)


### Bug Fixes

* address subplot announcement message ([#392](https://github.com/xability/maidr/issues/392)) ([03976fe](https://github.com/xability/maidr/commit/03976fe02e49904a0d6dddeb3f181a520fad6162))

## [3.18.2](https://github.com/xability/maidr/compare/v3.18.1...v3.18.2) (2025-07-15)


### Bug Fixes

* address anouncements for single line plots ([#390](https://github.com/xability/maidr/issues/390)) ([0bc8366](https://github.com/xability/maidr/commit/0bc83665b3bead1070cd46d0cef85baef3f54412))

## [3.18.1](https://github.com/xability/maidr/compare/v3.18.0...v3.18.1) (2025-07-11)


### Bug Fixes

* add values to layer announcement ([#388](https://github.com/xability/maidr/issues/388)) ([6f97792](https://github.com/xability/maidr/commit/6f9779214e25cb139ec96c55f4996859c48bc1f8))

# [3.18.0](https://github.com/xability/maidr/compare/v3.17.10...v3.18.0) (2025-07-11)


### Features

* support intersection points in multiline plots ([#387](https://github.com/xability/maidr/issues/387)) ([905b3ea](https://github.com/xability/maidr/commit/905b3ea101acaf0229e8e048840254e0552de58b))

## [3.17.10](https://github.com/xability/maidr/compare/v3.17.9...v3.17.10) (2025-07-01)


### Bug Fixes

* address layer switch by finding exact/nearest x-value ([#384](https://github.com/xability/maidr/issues/384)) ([ba85db5](https://github.com/xability/maidr/commit/ba85db5e30fb1f1848ab1fffd39e55f8d86680fc))

## [3.17.9](https://github.com/xability/maidr/compare/v3.17.8...v3.17.9) (2025-07-01)


### Bug Fixes

* improve accessibility support in settings menu ([#347](https://github.com/xability/maidr/issues/347)) ([53c4238](https://github.com/xability/maidr/commit/53c4238644c7756222b686deed2ace1fb14f14bd))

## [3.17.8](https://github.com/xability/maidr/compare/v3.17.7...v3.17.8) (2025-07-01)


### Bug Fixes

* remove unnecessary sonification models from stacked bar plot ([#383](https://github.com/xability/maidr/issues/383)) ([72d2b5f](https://github.com/xability/maidr/commit/72d2b5f7217495ee9309ec41e14e0670f04a8789))

## [3.17.7](https://github.com/xability/maidr/compare/v3.17.6...v3.17.7) (2025-06-30)


### Bug Fixes

* add missing navigation constants file ([#382](https://github.com/xability/maidr/issues/382)) ([f42ad66](https://github.com/xability/maidr/commit/f42ad66a806b2955bd221c2295b8fc9a9471bff8))
* address inconsistent x-values during inter-layer navigation ([#380](https://github.com/xability/maidr/issues/380)) ([8a3c6ba](https://github.com/xability/maidr/commit/8a3c6baa01191c6918f662cb960b3eeaae432f48))

## [3.17.6](https://github.com/xability/maidr/compare/v3.17.5...v3.17.6) (2025-06-27)


### Bug Fixes

* revert specialized logic for linetrace ([#374](https://github.com/xability/maidr/issues/374)) ([12914c6](https://github.com/xability/maidr/commit/12914c6b64c28386447ecc3d7277b61109a0788c))

## [3.17.5](https://github.com/xability/maidr/compare/v3.17.4...v3.17.5) (2025-06-26)


### Bug Fixes

* address y labels in candlestick plots ([#371](https://github.com/xability/maidr/issues/371)) ([d636e86](https://github.com/xability/maidr/commit/d636e86c7ef2c21c15fcd9052967e4a87d94b7b3))

## [3.17.4](https://github.com/xability/maidr/compare/v3.17.3...v3.17.4) (2025-06-26)


### Bug Fixes

* support multi-line axis label & titles ([#370](https://github.com/xability/maidr/issues/370)) ([f69dce5](https://github.com/xability/maidr/commit/f69dce5084b654d525243b687551906b17b7f938))

## [3.17.3](https://github.com/xability/maidr/compare/v3.17.2...v3.17.3) (2025-06-26)


### Bug Fixes

* update welcome message and rename LLM agents ([#323](https://github.com/xability/maidr/issues/323)) ([a0c83d8](https://github.com/xability/maidr/commit/a0c83d81be53cfc35f3c459e53de48d080fc6175))

## [3.17.2](https://github.com/xability/maidr/compare/v3.17.1...v3.17.2) (2025-06-26)


### Bug Fixes

* address empty labels in candlestick plots ([#369](https://github.com/xability/maidr/issues/369)) ([79245dd](https://github.com/xability/maidr/commit/79245ddc98ffe86aa680771e12ec35edace207b7))

## [3.17.1](https://github.com/xability/maidr/compare/v3.17.0...v3.17.1) (2025-06-25)


### Bug Fixes

* address scatter plot navigation ([#368](https://github.com/xability/maidr/issues/368)) ([3551146](https://github.com/xability/maidr/commit/35511466d329d39a3bc192a008818330d5c2ce8d))

# [3.17.0](https://github.com/xability/maidr/compare/v3.16.0...v3.17.0) (2025-06-25)


### Features

* integrate custom prompting and provide suggested questions for active chat ([#326](https://github.com/xability/maidr/issues/326)) ([f6a342d](https://github.com/xability/maidr/commit/f6a342d4d6e2008f169fd513597e3f6e290405b2))

# [3.16.0](https://github.com/xability/maidr/compare/v3.15.2...v3.16.0) (2025-06-21)


### Bug Fixes

* address navigation in unequally sized multiline plots ([#364](https://github.com/xability/maidr/issues/364)) ([515e92d](https://github.com/xability/maidr/commit/515e92d687a3935035a3177188bbe15d16aa6d39))
* **candlestick:** use distinctive bear tone ([#362](https://github.com/xability/maidr/issues/362)) ([3e42082](https://github.com/xability/maidr/commit/3e420823b2bb7925f5419b1bba768b65c432bb66))


### Features

* **candlestick:** add braille dot8 indicator for bear state ([#349](https://github.com/xability/maidr/issues/349)) ([e6e0bf8](https://github.com/xability/maidr/commit/e6e0bf8a2c4a30c3946247548a125947f92f37ac))
* utilize user-defined color for highlighting ([#345](https://github.com/xability/maidr/issues/345)) ([49f2c97](https://github.com/xability/maidr/commit/49f2c9734f1a9fc32934074a69a3b4f321c5eeae))

## [3.15.2](https://github.com/xability/maidr/compare/v3.15.1...v3.15.2) (2025-06-19)


### Bug Fixes

* address 2D layout plot highlight ([#360](https://github.com/xability/maidr/issues/360)) ([8fd89e7](https://github.com/xability/maidr/commit/8fd89e7b746ed7458ec049ad7262a7a764da07ae))

## [3.15.1](https://github.com/xability/maidr/compare/v3.15.0...v3.15.1) (2025-06-19)


### Reverts

* Revert "fix: use distinctive bear tone ([#350](https://github.com/xability/maidr/issues/350))" ([#359](https://github.com/xability/maidr/issues/359)) ([18016a2](https://github.com/xability/maidr/commit/18016a2fee9b887c1b886c47d5bdcc825f57b294))

# [3.15.0](https://github.com/xability/maidr/compare/v3.14.1...v3.15.0) (2025-06-19)


### Features

* support multi-panel plot highlight ([#357](https://github.com/xability/maidr/issues/357)) ([0b94828](https://github.com/xability/maidr/commit/0b948284bb6fd06628fcd9d1824b4add35df1a0b))

## [3.14.1](https://github.com/xability/maidr/compare/v3.14.0...v3.14.1) (2025-06-19)


### Bug Fixes

* use distinctive bear tone ([#350](https://github.com/xability/maidr/issues/350)) ([120274b](https://github.com/xability/maidr/commit/120274b438c1866fbd86fc5cbb63e5ea28be4633))

# [3.14.0](https://github.com/xability/maidr/compare/v3.13.0...v3.14.0) (2025-06-14)


### Features

* support highlight on candlestick ([#343](https://github.com/xability/maidr/issues/343)) ([e17497b](https://github.com/xability/maidr/commit/e17497ba5846e5c8860fe3c163cd2c8524e99e8a))

# [3.13.0](https://github.com/xability/maidr/compare/v3.12.6...v3.13.0) (2025-06-14)


### Features

* add fallback svg highlight for smooth line trace ([#336](https://github.com/xability/maidr/issues/336)) ([9b18427](https://github.com/xability/maidr/commit/9b18427c25aaa3e27ed25eb1ea21353f32da28eb))
* store aria-live config in state and fix chat  ([#338](https://github.com/xability/maidr/issues/338)) ([3eadad3](https://github.com/xability/maidr/commit/3eadad358929952dc3c940de8f33819d1a511b26))

## [3.12.6](https://github.com/xability/maidr/compare/v3.12.5...v3.12.6) (2025-06-14)


### Bug Fixes

* organize tooltip styling ([#337](https://github.com/xability/maidr/issues/337)) ([d7beaa7](https://github.com/xability/maidr/commit/d7beaa7bfc272db4ddf78c7289fbe44ef45b65db))

## [3.12.5](https://github.com/xability/maidr/compare/v3.12.4...v3.12.5) (2025-06-11)


### Bug Fixes

* revert hotkeys to 3.13.10 ([#331](https://github.com/xability/maidr/issues/331)) ([be10503](https://github.com/xability/maidr/commit/be105039aaab953e03bb987d2d733a0563a62d38))

## [3.12.4](https://github.com/xability/maidr/compare/v3.12.3...v3.12.4) (2025-06-11)


### Bug Fixes

* remove warning suppression in vite config ([#330](https://github.com/xability/maidr/issues/330)) ([da5f280](https://github.com/xability/maidr/commit/da5f280fcd45f02b97ec751e342e862f21d926b7))

## [3.12.3](https://github.com/xability/maidr/compare/v3.12.2...v3.12.3) (2025-06-11)


### Bug Fixes

* restore css ([#329](https://github.com/xability/maidr/issues/329)) ([4c90168](https://github.com/xability/maidr/commit/4c90168c4b009bd3971d31f0dc79e784c1f8ffdc))

## [3.12.2](https://github.com/xability/maidr/compare/v3.12.1...v3.12.2) (2025-06-11)


### Bug Fixes

* remove redundant tooltip styles ([#328](https://github.com/xability/maidr/issues/328)) ([859f371](https://github.com/xability/maidr/commit/859f3715ad8a752606542851855b2d4a8ca2f465))

## [3.11.4](https://github.com/xability/maidr/compare/v3.11.3...v3.11.4) (2025-06-08)


### Bug Fixes

* adapt highlight color for heatmap cell based on cell color ([#318](https://github.com/xability/maidr/issues/318)) ([f285b64](https://github.com/xability/maidr/commit/f285b64711ff5a46d2126a3cd2562e971c962ede))

## [3.11.3](https://github.com/xability/maidr/compare/v3.11.2...v3.11.3) (2025-06-07)


### Bug Fixes

* address visual highlighting on multi lineplot ([#317](https://github.com/xability/maidr/issues/317)) ([feb3dc4](https://github.com/xability/maidr/commit/feb3dc4fb61b7b8c1f52f2c972e4f26bf59633ff))

## [3.11.2](https://github.com/xability/maidr/compare/v3.11.1...v3.11.2) (2025-06-06)


### Bug Fixes

* implement observer on settings for audio and autoplay services ([#313](https://github.com/xability/maidr/issues/313)) ([c0a952a](https://github.com/xability/maidr/commit/c0a952af8aa600d9ce40f8ff1d37ab9345b728d1))

## [3.11.1](https://github.com/xability/maidr/compare/v3.11.0...v3.11.1) (2025-06-06)


### Bug Fixes

* integrate min and max frequency into settings flow ([#310](https://github.com/xability/maidr/issues/310)) ([f903d5c](https://github.com/xability/maidr/commit/f903d5cbb9c9535624020350895514544ab21062))

# [3.11.0](https://github.com/xability/maidr/compare/v3.10.2...v3.11.0) (2025-06-04)


### Features

* support sonification differences between bull and bear states in candlestick charts ([#288](https://github.com/xability/maidr/issues/288)) ([053910e](https://github.com/xability/maidr/commit/053910eaad6d811fc6e45167de3c5188f5fcfa73))

## [3.10.2](https://github.com/xability/maidr/compare/v3.10.1...v3.10.2) (2025-06-03)


### Bug Fixes

* correct panning for multiple tones like in boxplot and smooth ([#295](https://github.com/xability/maidr/issues/295)) ([9d2d7e6](https://github.com/xability/maidr/commit/9d2d7e6a58dac6672148df16fc7980958304175b))

## [3.10.1](https://github.com/xability/maidr/compare/v3.10.0...v3.10.1) (2025-06-03)


### Bug Fixes

* validate llm agent api key ([#287](https://github.com/xability/maidr/issues/287)) ([ddf12d0](https://github.com/xability/maidr/commit/ddf12d07030debbaf528ec7c7f1f7e351eebac13))

# [3.10.0](https://github.com/xability/maidr/compare/v3.9.2...v3.10.0) (2025-06-03)


### Features

* made boundary audio spatial ([#306](https://github.com/xability/maidr/issues/306)) ([93e7744](https://github.com/xability/maidr/commit/93e774498931b86bc8e19a2021add373387af6c1))

## [3.9.2](https://github.com/xability/maidr/compare/v3.9.1...v3.9.2) (2025-06-02)


### Bug Fixes

* integrate prompt level into chat flow ([#297](https://github.com/xability/maidr/issues/297)) ([6a1f126](https://github.com/xability/maidr/commit/6a1f12688345c859cc72e774ce6e93779719a967))

## [3.9.1](https://github.com/xability/maidr/compare/v3.9.0...v3.9.1) (2025-06-01)


### Bug Fixes

* integrate volume toggle with audioservice ([#299](https://github.com/xability/maidr/issues/299)) ([d8f27fd](https://github.com/xability/maidr/commit/d8f27fde9717640e8ff5fc40239500b30f212f14))

# [3.9.0](https://github.com/xability/maidr/compare/v3.8.0...v3.9.0) (2025-05-30)


### Features

* enable markdown rendering for LLM agent messages ([#257](https://github.com/xability/maidr/issues/257)) ([48f2081](https://github.com/xability/maidr/commit/48f2081175ad82157c288f98de085315decd1ac4))

# [3.8.0](https://github.com/xability/maidr/compare/v3.7.1...v3.8.0) (2025-05-29)


### Features

* show settings button when no agents are enabled ([#248](https://github.com/xability/maidr/issues/248)) ([27ba2ca](https://github.com/xability/maidr/commit/27ba2cabf0bf616bc6dccb45dc83798769de0b7c))

## [3.7.1](https://github.com/xability/maidr/compare/v3.7.0...v3.7.1) (2025-05-28)


### Bug Fixes

* optimize candlestick navigation with value-based sorting ([#286](https://github.com/xability/maidr/issues/286)) ([6dce5df](https://github.com/xability/maidr/commit/6dce5df281e0d117cfbdf29ee1cc293a9ccf49ec))

# [3.7.0](https://github.com/xability/maidr/compare/v3.6.0...v3.7.0) (2025-05-28)


### Features

* enhance navigation with y-value-based movement for UPWARD/DOWNWARD directions ([#285](https://github.com/xability/maidr/issues/285)) ([4b94f17](https://github.com/xability/maidr/commit/4b94f176e31d3c0807663335169986091dfc5834))

# [3.6.0](https://github.com/xability/maidr/compare/v3.5.0...v3.6.0) (2025-05-28)


### Features

* let users choose specific llm models within providers ([#253](https://github.com/xability/maidr/issues/253)) ([7803099](https://github.com/xability/maidr/commit/7803099358e96cce6622daf68700f5f2783c682b))

# [3.5.0](https://github.com/xability/maidr/compare/v3.4.1...v3.5.0) (2025-05-27)


### Features

* support audio palette for multiclass plots ([#279](https://github.com/xability/maidr/issues/279)) ([3d70841](https://github.com/xability/maidr/commit/3d7084147130ac5c75097f279456e2f3186f2faa))

## [3.4.1](https://github.com/xability/maidr/compare/v3.4.0...v3.4.1) (2025-05-25)


### Bug Fixes

* assign application role to svg upon activation ([#277](https://github.com/xability/maidr/issues/277)) ([e0a5a43](https://github.com/xability/maidr/commit/e0a5a43b03036c283276ef1659a0d1b10e5a31d4))

# [3.4.0](https://github.com/xability/maidr/compare/v3.3.2...v3.4.0) (2025-05-23)


### Features

* support smooth continuous audio ([#268](https://github.com/xability/maidr/issues/268)) ([7ef714d](https://github.com/xability/maidr/commit/7ef714d5ff6fe0b4a97791696b5f5f4276e992cb))

## [3.3.2](https://github.com/xability/maidr/compare/v3.3.1...v3.3.2) (2025-05-20)


### Bug Fixes

* address e2e test failures ([#267](https://github.com/xability/maidr/issues/267)) ([aed1870](https://github.com/xability/maidr/commit/aed1870d4839b944214fb529c2bb09c999e5d583))

## [3.3.1](https://github.com/xability/maidr/compare/v3.3.0...v3.3.1) (2025-05-19)


### Bug Fixes

* modify filename of vite bundle post build ([#262](https://github.com/xability/maidr/issues/262)) ([949e4ca](https://github.com/xability/maidr/commit/949e4ca0b0028e223af7b9a6914133ad82ff18bb))

# [3.3.0](https://github.com/xability/maidr/compare/v3.2.2...v3.3.0) (2025-05-17)


### Features

* add smooth layer ([#255](https://github.com/xability/maidr/issues/255)) ([86fb3f7](https://github.com/xability/maidr/commit/86fb3f782a25cb3a0976176f6f100cf83921d99c))

## [3.2.2](https://github.com/xability/maidr/compare/v3.2.1...v3.2.2) (2025-05-15)


### Bug Fixes

* tooltip text rendering ([#252](https://github.com/xability/maidr/issues/252)) ([f6548ba](https://github.com/xability/maidr/commit/f6548ba4929a628fe330d8d5b7290144b7505509))

## [3.2.1](https://github.com/xability/maidr/compare/v3.2.0...v3.2.1) (2025-05-15)


### Bug Fixes

* announce new chat responses ([#246](https://github.com/xability/maidr/issues/246)) ([0e40ab2](https://github.com/xability/maidr/commit/0e40ab2dd5af937ef7ad6354cf4d8e2c62254f1c))

# [3.2.0](https://github.com/xability/maidr/compare/v3.1.0...v3.2.0) (2025-05-14)


### Bug Fixes

* implementation of missing handler methods and cleanup of event listeners ([#251](https://github.com/xability/maidr/issues/251)) ([fe27acb](https://github.com/xability/maidr/commit/fe27acb579c75b919318be88c959a7e4bb35a245))


### Features

* add instruction message tooltip on plot hover  ([#244](https://github.com/xability/maidr/issues/244)) ([44966d4](https://github.com/xability/maidr/commit/44966d48f7a7a9462615162653cdae0e5a83c1dc))

# [3.1.0](https://github.com/xability/maidr/compare/v3.0.2...v3.1.0) (2025-05-07)


### Features

* add audio cue while waiting for llm response ([#242](https://github.com/xability/maidr/issues/242)) ([e7971a6](https://github.com/xability/maidr/commit/e7971a6e664208d6487df52a65fb1178495b96c8))

## [3.0.2](https://github.com/xability/maidr/compare/v3.0.1...v3.0.2) (2025-05-06)


### Bug Fixes

* enhance subplot text to include selection instruction ([#241](https://github.com/xability/maidr/issues/241)) ([b4aefbd](https://github.com/xability/maidr/commit/b4aefbd3d5b884b7fd5b761ef4d7bc971dc7971d))

## [3.0.1](https://github.com/xability/maidr/compare/v3.0.0...v3.0.1) (2025-05-03)


### Bug Fixes

* retain the same aria label for llm toggle checkboxes in settings ([#236](https://github.com/xability/maidr/issues/236)) ([c045beb](https://github.com/xability/maidr/commit/c045beb0f8281bccf1a6a7ef7b032aaba8f092f2))

# [3.0.0](https://github.com/xability/maidr/compare/v2.10.1...v3.0.0) (2025-05-01)


* feat!: release v3 ([#232](https://github.com/xability/maidr/issues/232)) ([ca6c18b](https://github.com/xability/maidr/commit/ca6c18b046d2a40a09a5bfa78c01cd9f151cfc41))
* feat!: release v3 ([#233](https://github.com/xability/maidr/issues/233)) ([de13d2d](https://github.com/xability/maidr/commit/de13d2d337e8a72709895e88abeae871614e1071))


### BREAKING CHANGES

* Move maidr-ts to maidr
* Move maidr-ts to maidr

## [2.10.1](https://github.com/xability/maidr/compare/v2.10.0...v2.10.1) (2025-05-01)


### Bug Fixes

* prevent braille onclick to move out of bounds ([#230](https://github.com/xability/maidr/issues/230)) ([a6509b7](https://github.com/xability/maidr/commit/a6509b70fe84db4693ff4224281e8b00a7bc74ec))

# [2.10.0](https://github.com/xability/maidr-ts/compare/v2.9.0...v2.10.0) (2025-05-01)


### Features

* support candlestick braille ([#226](https://github.com/xability/maidr-ts/issues/226)) ([879b3a2](https://github.com/xability/maidr-ts/commit/879b3a254270d8671a83ea6bb6c865c9c213ab38))

# [2.9.0](https://github.com/xability/maidr-ts/compare/v2.8.1...v2.9.0) (2025-04-29)


### Features

* support candlestick plot ([#179](https://github.com/xability/maidr-ts/issues/179)) ([7aaeb0b](https://github.com/xability/maidr-ts/commit/7aaeb0b2c09573265de03cdefa537ab9655b3f69))

## [2.8.1](https://github.com/xability/maidr-ts/compare/v2.8.0...v2.8.1) (2025-04-28)


### Bug Fixes

* braille onclick to move the plot ([#220](https://github.com/xability/maidr-ts/issues/220)) ([5c60780](https://github.com/xability/maidr-ts/commit/5c6078036f0b267baa12f0beaed6ec30e8d2a012))

# [2.8.0](https://github.com/xability/maidr-ts/compare/v2.7.2...v2.8.0) (2025-04-28)


### Features

* support local storage service ([#225](https://github.com/xability/maidr-ts/issues/225)) ([2009f33](https://github.com/xability/maidr-ts/commit/2009f33cf07a0d8e694156fedbf22c1609296e1c))

## [2.7.2](https://github.com/xability/maidr-ts/compare/v2.7.1...v2.7.2) (2025-04-28)


### Bug Fixes

* ci build ([#223](https://github.com/xability/maidr-ts/issues/223)) ([7a24727](https://github.com/xability/maidr-ts/commit/7a247273a8145d1c17581aef961e339db0d6f5c3))

## [2.7.1](https://github.com/xability/maidr-ts/compare/v2.7.0...v2.7.1) (2025-04-28)


### Bug Fixes

* **chat:** disable user input if no agent is enabled ([#175](https://github.com/xability/maidr-ts/issues/175)) ([26d3f23](https://github.com/xability/maidr-ts/commit/26d3f2350f4d2586437362d6113d8187b6179db5))

# [2.7.0](https://github.com/xability/maidr-ts/compare/v2.6.0...v2.7.0) (2025-04-28)


### Features

* support boxplot braille ([#216](https://github.com/xability/maidr-ts/issues/216)) ([fb5f280](https://github.com/xability/maidr-ts/commit/fb5f280424a2304d1bfbbe32abc40c9c5570dee2))

# [2.6.0](https://github.com/xability/maidr-ts/compare/v2.5.2...v2.6.0) (2025-04-28)


### Features

* provide audio feedback when moved out of bounds ([#219](https://github.com/xability/maidr-ts/issues/219)) ([3ab065c](https://github.com/xability/maidr-ts/commit/3ab065c79ef62c3fa4d07161e8020d5da891a934))

## [2.5.2](https://github.com/xability/maidr-ts/compare/v2.5.1...v2.5.2) (2025-04-22)


### Bug Fixes

* set the caret to the first position in review mode ([#215](https://github.com/xability/maidr-ts/issues/215)) ([7390fbb](https://github.com/xability/maidr-ts/commit/7390fbb2b26da0098253999108fcd54a9279fed8))

## [2.5.1](https://github.com/xability/maidr-ts/compare/v2.5.0...v2.5.1) (2025-04-22)


### Bug Fixes

* remove unnecessary verb in heatmap terse mode [#213](https://github.com/xability/maidr-ts/issues/213) ([#214](https://github.com/xability/maidr-ts/issues/214)) ([e91f693](https://github.com/xability/maidr-ts/commit/e91f693b43ed7cab31a4437239f87aa644ceb04d))

# [2.5.0](https://github.com/xability/maidr-ts/compare/v2.4.7...v2.5.0) (2025-04-22)


### Features

* support highlight for boxplot ([#202](https://github.com/xability/maidr-ts/issues/202)) ([6d3eb7d](https://github.com/xability/maidr-ts/commit/6d3eb7d2e0c8390d300dc1578910b4dc1d522162))

## [2.4.7](https://github.com/xability/maidr-ts/compare/v2.4.6...v2.4.7) (2025-04-22)


### Bug Fixes

* lifecycle in multi figure ([#204](https://github.com/xability/maidr-ts/issues/204)) ([6244802](https://github.com/xability/maidr-ts/commit/6244802d500fd6067d4680efad3ba85a9aced479))

## [2.4.6](https://github.com/xability/maidr-ts/compare/v2.4.5...v2.4.6) (2025-04-17)


### Bug Fixes

* audio residue during autoplay ([#191](https://github.com/xability/maidr-ts/issues/191)) ([d96311a](https://github.com/xability/maidr-ts/commit/d96311a3f2633ced0bbb3e94719fa713866fff52))

## [2.4.5](https://github.com/xability/maidr-ts/compare/v2.4.4...v2.4.5) (2025-04-17)


### Bug Fixes

* keybindings and edge highlighting ([#190](https://github.com/xability/maidr-ts/issues/190)) ([2c829fc](https://github.com/xability/maidr-ts/commit/2c829fcc848dab610c4b2e98f0e9eed3236f14c5))
* keybindings and edge highlighting ([#190](https://github.com/xability/maidr-ts/issues/190)) ([#194](https://github.com/xability/maidr-ts/issues/194)) ([b4ded63](https://github.com/xability/maidr-ts/commit/b4ded630867312f9438eb1851219937a432a10d0))

## [2.4.4](https://github.com/xability/maidr-ts/compare/v2.4.3...v2.4.4) (2025-04-16)


### Bug Fixes

* gpt authorization and react rendering and focus ([#182](https://github.com/xability/maidr-ts/issues/182)) ([767d574](https://github.com/xability/maidr-ts/commit/767d574ec4ebc50c3653e212063a37d3b0d58d1b))

## [2.4.3](https://github.com/xability/maidr-ts/compare/v2.4.2...v2.4.3) (2025-04-15)


### Bug Fixes

* revert 'review react component ([#171](https://github.com/xability/maidr-ts/issues/171))' ([#177](https://github.com/xability/maidr-ts/issues/177)) ([15a9f7f](https://github.com/xability/maidr-ts/commit/15a9f7fd5b286415da1e4ba821145054bbfcac30))

## [2.4.2](https://github.com/xability/maidr-ts/compare/v2.4.1...v2.4.2) (2025-04-10)


### Bug Fixes

* show the keyboard shortcuts properly on toggle ([#172](https://github.com/xability/maidr-ts/issues/172)) ([13918b3](https://github.com/xability/maidr-ts/commit/13918b36b1ad1aa9d6e4806d29e5a15008081b2b))

## [2.4.1](https://github.com/xability/maidr-ts/compare/v2.4.0...v2.4.1) (2025-04-10)


### Bug Fixes

* update scatter plot row by row highlighting ([#168](https://github.com/xability/maidr-ts/issues/168)) ([3d39140](https://github.com/xability/maidr-ts/commit/3d39140fd920b799fe3147339b55555400e229ee))

# [2.4.0](https://github.com/xability/maidr-ts/compare/v2.3.1...v2.4.0) (2025-04-10)


### Features

* visual highlighting for scatterplot ([#158](https://github.com/xability/maidr-ts/issues/158)) ([59c13cc](https://github.com/xability/maidr-ts/commit/59c13cc0ebf82175d1d0fc86599c826ef643fe3a))

## [2.3.1](https://github.com/xability/maidr-ts/compare/v2.3.0...v2.3.1) (2025-04-08)


### Performance Improvements

* support mvvm architecture ([#167](https://github.com/xability/maidr-ts/issues/167)) ([ddcb1b2](https://github.com/xability/maidr-ts/commit/ddcb1b24d99f8570833d1eb6402f035d9cc2d18f))

# [2.3.0](https://github.com/xability/maidr-ts/compare/v2.2.0...v2.3.0) (2025-04-08)


### Features

* move text feature to react ([#163](https://github.com/xability/maidr-ts/issues/163)) ([a443bd5](https://github.com/xability/maidr-ts/commit/a443bd5c349f6e67e625ce668cf62436a8ab8c83))

# [2.2.0](https://github.com/xability/maidr-ts/compare/v2.1.0...v2.2.0) (2025-03-30)


### Features

* support line plot highlighting ([#159](https://github.com/xability/maidr-ts/issues/159)) ([454da00](https://github.com/xability/maidr-ts/commit/454da0076a318572b4bb63d6963979df90b59c9e))

# [2.1.0](https://github.com/xability/maidr-ts/compare/v2.0.1...v2.1.0) (2025-03-28)


### Features

* support highlighting for bar plot, histogram, and heatmap ([#157](https://github.com/xability/maidr-ts/issues/157)) ([50064bc](https://github.com/xability/maidr-ts/commit/50064bcaaac93d9bb5985adf10fdd1b40dcf7a65))

## [2.0.1](https://github.com/xability/maidr-ts/compare/v2.0.0...v2.0.1) (2025-03-24)


### Bug Fixes

* update audio to cycle combined mode in multi layer ([#156](https://github.com/xability/maidr-ts/issues/156)) ([9b9fa83](https://github.com/xability/maidr-ts/commit/9b9fa83b19bb58d68591a99db47b76c71817be70))

# [2.0.0](https://github.com/xability/maidr-ts/compare/v1.2.2...v2.0.0) (2025-03-18)


* feat!: release multi layer and subplots ([#155](https://github.com/xability/maidr-ts/issues/155)) ([f8fef21](https://github.com/xability/maidr-ts/commit/f8fef21da17091a692c4a3c24efa1892a117fc64))


### BREAKING CHANGES

* The MAIDR JSON has been modified to include layers and subplots

## [1.2.2](https://github.com/xability/maidr-ts/compare/v1.2.1...v1.2.2) (2025-03-18)


### Bug Fixes

* prevent mutating the maidr data to remove duplicate summary level ([#154](https://github.com/xability/maidr-ts/issues/154)) ([d187750](https://github.com/xability/maidr-ts/commit/d187750eaae8c0de14d044a8136f63e3215d8c4e))

## [1.2.1](https://github.com/xability/maidr-ts/compare/v1.2.0...v1.2.1) (2025-03-12)


### Bug Fixes

* add aria label for llm chat and settings ([#137](https://github.com/xability/maidr-ts/issues/137)) ([25020ec](https://github.com/xability/maidr-ts/commit/25020ecd8d087dbcdac47dcb33c5b9e3664baf5d))

# [1.2.0](https://github.com/xability/maidr-ts/compare/v1.1.2...v1.2.0) (2025-03-06)


### Features

* support jupyter notebook DOM handling ([#127](https://github.com/xability/maidr-ts/issues/127)) ([d10d2f4](https://github.com/xability/maidr-ts/commit/d10d2f4435d92b50b6cfbf0db77e1cdfb511fee7))

## [1.1.2](https://github.com/xability/maidr-ts/compare/v1.1.1...v1.1.2) (2025-03-04)


### Bug Fixes

* stop autoplay using arrow keys ([#129](https://github.com/xability/maidr-ts/issues/129)) ([29a1b3f](https://github.com/xability/maidr-ts/commit/29a1b3f3696796ec31b621777457167cae3253f4))

## [1.1.1](https://github.com/xability/maidr-ts/compare/v1.1.0...v1.1.1) (2025-03-04)


### Bug Fixes

* include dist files in package.json ([#128](https://github.com/xability/maidr-ts/issues/128)) ([0fab03c](https://github.com/xability/maidr-ts/commit/0fab03c03990b3ba0ab9195e8b3bbbfa68e9054c))

# [1.1.0](https://github.com/xability/maidr-ts/compare/v1.0.1...v1.1.0) (2025-03-04)


### Features

* show fill label on `f` key ([#125](https://github.com/xability/maidr-ts/issues/125)) ([5c69baa](https://github.com/xability/maidr-ts/commit/5c69baaee879b298b446b8869b1f760254a7c482))

## [1.0.1](https://github.com/xability/maidr-ts/compare/v1.0.0...v1.0.1) (2025-03-04)


### Bug Fixes

* initial movement and out of bounds settings for 2d plots ([#89](https://github.com/xability/maidr-ts/issues/89)) ([5cc3dbf](https://github.com/xability/maidr-ts/commit/5cc3dbf850ad3b7dc636af5f61ad1b73a4afd48c))

# 1.0.0 (2025-03-01)


### Bug Fixes

* add package-lock.json ([#120](https://github.com/xability/maidr-ts/issues/120)) ([89760d8](https://github.com/xability/maidr-ts/commit/89760d8c19998384eafb7cb1cf6d013d95a36dcd))
* **braille:** restrict the effect of selectionchange event ([#29](https://github.com/xability/maidr-ts/issues/29)) ([b7bfb35](https://github.com/xability/maidr-ts/commit/b7bfb3567ccf0e94909d68f6813c2798194b3647))
* commit message length in semantic release ([#121](https://github.com/xability/maidr-ts/issues/121)) ([3198065](https://github.com/xability/maidr-ts/commit/319806595ed0b5c3b2526b882781392c70edc1f8))
* move describe point to default scope ([#47](https://github.com/xability/maidr-ts/issues/47)) ([9b22902](https://github.com/xability/maidr-ts/commit/9b22902fe50c314ef7f359fdb31d520d69d092f6))
* prevent audio feedback on leftmost and rightmost bars (close [#14](https://github.com/xability/maidr-ts/issues/14)) ([bee2b5a](https://github.com/xability/maidr-ts/commit/bee2b5a0b76ce166ffcae8be7b2ce5c3b816375e))
* remove notification div on blur ([#94](https://github.com/xability/maidr-ts/issues/94)) ([363cd87](https://github.com/xability/maidr-ts/commit/363cd87c8ae5240b0e74a96ed5bcfa78f3ed13ef))
* reorganize HTML hierarchy ([#34](https://github.com/xability/maidr-ts/issues/34)) ([142be79](https://github.com/xability/maidr-ts/commit/142be7970bce2ffa373c7d529795fcd69d007377))
* retain notification container ([#96](https://github.com/xability/maidr-ts/issues/96)) ([49a08d0](https://github.com/xability/maidr-ts/commit/49a08d0208ab320e5972d3a13b7acb675dd29de8))
* start on first point after focus ([#85](https://github.com/xability/maidr-ts/issues/85)) ([35b2bd2](https://github.com/xability/maidr-ts/commit/35b2bd2006d8175b37678a777306610c4e73f7ea))


### Features

* add help menu in react ([#84](https://github.com/xability/maidr-ts/issues/84)) ([eae28a8](https://github.com/xability/maidr-ts/commit/eae28a84706bea5da00dfb564519a1260c7d79ef))
* add llm chat ([#97](https://github.com/xability/maidr-ts/issues/97)) ([fae85f7](https://github.com/xability/maidr-ts/commit/fae85f7671f57c5b0b512b20ab2e5cd1a95034ee))
* add maidr instruction when plot gets focused ([#79](https://github.com/xability/maidr-ts/issues/79)) ([3876225](https://github.com/xability/maidr-ts/commit/38762253bc67690f2f9f637fc1f11f02439edfec))
* add new architecture ([#3](https://github.com/xability/maidr-ts/issues/3)) ([c0c42b2](https://github.com/xability/maidr-ts/commit/c0c42b2177192679b4d7d07ed86d84c4478651ba))
* add scoping hotkeys ([#43](https://github.com/xability/maidr-ts/issues/43)) ([cde46b1](https://github.com/xability/maidr-ts/commit/cde46b15f3a046b413a0dbdd58a8e95162b55c88))
* add title, subtitle and caption to label scope ([#49](https://github.com/xability/maidr-ts/issues/49)) ([45f6cb4](https://github.com/xability/maidr-ts/commit/45f6cb42becd2f0b592a08bcd9b13e81fce1b296))
* integrate review mode with `r` key ([#36](https://github.com/xability/maidr-ts/issues/36)) ([6e279de](https://github.com/xability/maidr-ts/commit/6e279ded23dedf5b6085710952de417556cbe211))
* map braille display's input actions to plot ([#22](https://github.com/xability/maidr-ts/issues/22)) ([7010e92](https://github.com/xability/maidr-ts/commit/7010e9222820f48e3c92d453681da49ea93c819c))
* move to extreme points ([#54](https://github.com/xability/maidr-ts/issues/54)) ([52dc91f](https://github.com/xability/maidr-ts/commit/52dc91f9f3a357a6e6033ac1f40dcf23da21061e))
* support autoplay ([#44](https://github.com/xability/maidr-ts/issues/44)) ([eee0dd6](https://github.com/xability/maidr-ts/commit/eee0dd698c5783f87bdacf41dad1936511a0b70e))
* support boxplot without braille  ([#71](https://github.com/xability/maidr-ts/issues/71)) ([ea566fe](https://github.com/xability/maidr-ts/commit/ea566fe43abf98511e372d854d034db9464a530e))
* support heatmap ([#65](https://github.com/xability/maidr-ts/issues/65)) ([37f1f0f](https://github.com/xability/maidr-ts/commit/37f1f0f75efe0cca110e11fcc58b2e26d7ee5b40))
* support histogram ([#58](https://github.com/xability/maidr-ts/issues/58)) ([fc15163](https://github.com/xability/maidr-ts/commit/fc151637dde31b6c60de8e7c4b74e39a00096e2c))
* support maidr object handling with an attribute to svg or img tag ([#91](https://github.com/xability/maidr-ts/issues/91)) ([4399561](https://github.com/xability/maidr-ts/commit/43995612d3e172ea497795b2da7c098d8e0196c5))
* support scatter plot ([#86](https://github.com/xability/maidr-ts/issues/86)) ([a24468c](https://github.com/xability/maidr-ts/commit/a24468c520835fe1f539999fe09c342cecbe34dc))
* support segmented plots ([#70](https://github.com/xability/maidr-ts/issues/70)) ([fde4815](https://github.com/xability/maidr-ts/commit/fde4815592e493e5de6f6125655fc657b7c3dc87))
* update managers to observe the plot ([#24](https://github.com/xability/maidr-ts/issues/24)) ([06d808e](https://github.com/xability/maidr-ts/commit/06d808ef038f3c63745df6b86f12858049e52854))
