# Shapes and symbols

Original SVG artwork for the Vic Jam shape palette: 44 resizable shapes and 67 icons, including eight aircraft seen from above. Open [catalog.html](catalog.html) in a browser to search the set, switch appearance and fill, and copy IDs. It works from disk with no server.

![A sample order flow in light and dark](preview/board.png)

| | Light | Dark |
| --- | --- | --- |
| Shapes | [shapes-light.png](preview/shapes-light.png) | [shapes-dark.png](preview/shapes-dark.png) |
| Icons | [icons-light.png](preview/icons-light.png) | [icons-dark.png](preview/icons-dark.png) |
| Picker sizes and stretching | [sizes-light.png](preview/sizes-light.png) | [sizes-dark.png](preview/sizes-dark.png) |

[guides.png](preview/guides.png) shows label boxes and anchors. [line-only.png](preview/line-only.png) shows the set with no fill.

The app uses a generated copy, [shape-assets.ts](../../app/src/board/shape-assets.ts), because it builds without this folder. Rebuild it after any change here. An app test fails when the two differ.

## Two families

| | Shapes | Icons |
| --- | --- | --- |
| Use | A node that holds a label | A symbol with its label underneath |
| viewBox | `0 0 176 104`, or `0 0 104 104` when proportional | `0 0 48 48` |
| Frame | 168 × 96 or 96 × 96, inset by 4 | The whole viewBox, with artwork in the middle 44 × 44 |
| Resizing | `stretch` in both directions, or `proportional` | `proportional` |
| Outline | Stays 2 units wide at any node size | Scales with the icon |
| Smallest width | 44 pixels | 24 pixels |

A 168 × 96 frame is the board's default node size. Icons look best on the board at 48 to 72 units.

## Manifest

[manifest.json](manifest.json) lists every asset. All coordinates are viewBox units with the origin at the top left.

- `id` is permanent. Save it in boards. Names, aliases, categories and artwork can change without changing the ID.
- `frame` is the rectangle that lines up with the node's `x`, `y`, `width` and `height`.
- `anchors` has one connector point on the outline for each side. These often differ from the middle of the node, for example on a parallelogram.
- `label.box` is the clear area for text. `label.align` places text at its center or top. `label.ink` is `canvas` when the text sits on a translucent body and needs the canvas text color, otherwise `body`.
- `label.placement` is `below` when there is no room inside.
- `aliases` and `aws` are search terms. Match every asset that has an `aws` list when someone types "aws", because many service names start with "Amazon".

To convert a manifest point to the board:

```js
const [fx, fy, fw, fh] = asset.frame;
const x = node.x + (px - fx) / fw * node.width;
const y = node.y + (py - fy) / fh * node.height;
```

## Drawing an asset

Put the SVG inline and use the frame as its viewBox. The artwork then fills the node exactly and half the outline sits outside it, as with the board's current shapes.

```html
<svg viewBox="4 4 168 96" preserveAspectRatio="none" width="100%" height="100%"
     style="overflow: visible; fill: #ffefac; stroke: var(--wire); color: #414e5b">
```

Keep `preserveAspectRatio="none"` for `stretch` assets only. Three paints on the root color everything:

| Property | Colors | Set it to |
| --- | --- | --- |
| `fill` | The body | The node fill, or `none` for line art |
| `stroke` | The outline and any lines on the canvas | The connector color, `--wire` |
| `color` | Lines and marks on top of the body | `#414e5b` on light fills, white on dark fills, `--wire` when the fill is `none` |

Outline and detail are separate because a dark board has a light outline around a pastel body. A single color would disappear against one of them.

- **Accessibility:** name the node from its label and asset name, and hide the inline SVG with `aria-hidden="true"`. Drop its `<title>` if the browser tooltip gets in the way.
- **Standalone use:** an `<img>` or exported file shows the default white body and slate lines. Use inline SVG for dark boards.
- **Stretching:** corners and curves stretch with the node, so extreme proportions look distorted. The editor can keep drawing its own box, ellipse and diamond.

## Adding or changing artwork

1. Draw on whole units where possible, with round joins and a 2 unit outline. Use only `path`, `rect`, `circle` and `ellipse`, one per line. Leave out `fill` and `stroke` to inherit the body and outline. Use `currentColor` for detail.
2. Never hide a line behind a body. It would show when the fill is `none`.
3. Add `vector-effect="non-scaling-stroke"` to every stroked element in a shape, and to none in an icon.
4. Add the manifest entry. Search the aliases first so one concept has one symbol.
5. Run the checks, then look at the new images in `preview/`.

```sh
node assets/shapes/tools/catalog.mjs             # rebuild catalog.html
node assets/shapes/tools/app.mjs                 # rebuild the app's copy
node assets/shapes/tools/validate.mjs            # manifest, markup and catalog
node --test assets/shapes/tools/validate.test.mjs
node assets/shapes/tools/render.mjs              # pixel checks and previews, needs Chrome
```

There are no packages to install. `validate.mjs` accepts only the markup described above, so scripts, styles, links, images, fonts, IDs and nested elements all fail. `render.mjs` checks clipping, frames, anchors, label boxes, icon centering and near duplicates in Chrome.

## License and AWS names

The artwork was drawn for this repository and copies no third-party icons or logos. It falls under the repository's [GPL-3.0 license](../../LICENSE), as recorded in the manifest. That license has no exception for artwork embedded in exported boards, and the terms for exported boards are still undecided.

AWS service names appear only as search terms, on neutral pictograms for the general concept. AWS and Amazon names are trademarks of Amazon.com, Inc. or its affiliates, which do not endorse this set. Do not add official AWS icons here without documented redistribution rights.

`zipline` is likewise a search term only, on an original delivery drone. It is a trademark of Zipline International Inc., which does not endorse this set.
