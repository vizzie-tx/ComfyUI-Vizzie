# ComfyUI-Vizzie

ComfyUI-Vizzie adds configurable numeric controls, a filterable dropdown,
a sampler seed control, and named presets for changing several settings at once.

| Node | Output | Default step |
| --- | --- | --- |
| **Configurable Int** | `INT` | `1` |
| **Configurable Int Slider** | `INT` | `1` |
| **Configurable Float** | `FLOAT` | `0.1` |
| **Configurable Float Slider** | `FLOAT` | `0.1` |
| **Configurable Combo** | `COMBO` | — |
| **Configurable Seed** | `INT` | `1` |
| [**Configurable Presets**](#configurable-presets) | One per entry in `outputs` | — |

The Slider variants are identical to the numeric versions, other than
the display mode.

## Installation

Clone the repository into your ComfyUI installation's `custom_nodes` directory.

```sh
cd /path/to/ComfyUI/custom_nodes
git clone https://github.com/vizzie-tx/ComfyUI-Vizzie.git
```

Restart ComfyUI and refresh the browser. The nodes require only ComfyUI
and its frontend. See the [ComfyUI custom node installation
guide](https://docs.comfy.org/installation/install_custom_node) for help
finding your installation directory.

## Numeric controls

1. Search for one of the nodes listed above, or find
   them under **utilities → primitive**.
2. Connect the node's output to an input of the matching type. If the
   destination parameter is displayed as a widget, expose it as an
   input first.
3. Open the node's properties to adjust `min`, `max`, and `step`. Use
   whole numbers for the Int varieties and finite numbers for
   the Floats. The step must be positive, and the minimum must
   be less than or equal to the maximum.
4. Set the node's `value` widget.

The numeric variants copy `min`, `max`, and `step` from the first connected
widget of the matching type with compatible settings. They adopt the
widget's name as their title and snap their current value to its grid.
Additional connections keep the current title and settings while
a compatible target remains connected. Reopening a workflow restores
its saved settings.

On both Float nodes, set `precision` to an integer from 0 to 100 to choose how many decimal places to display. This setting leaves the snapping grid unchanged. Clearing it, changing `min` or `step`, or copying settings from a connection restores automatic precision.

The widget snaps to the nearest value on the grid `min + n × step`, where `n` is a nonnegative integer. Halfway values round to the higher step. When `max` falls between steps, the highest selectable value is the last step below `max`. Clear a property to restore its default, provided the resulting settings are valid.

| Example | Node | `min` | `max` | `step` | Result |
| --- | --- | --- | --- | --- | --- |
| Image width in multiples of 32 | Configurable Int | `32` | `2048` | `32` | `1000` snaps to `992`. |
| Frame counts on a grid starting at 5 | Configurable Int | `5` | `124` | `17` | `24` snaps to `22`. The grid begins at `5`, `22`, `39`. |
| Decimal strength | Configurable Float | `0.05` | `1.0` | `0.2` | `0.38` snaps to `0.45`. The highest selectable value is `0.85`. |

Choose bounds and a step that match the downstream node or model.
Snapping happens in the ComfyUI frontend. If you wire an upstream node
into `value` or supply it directly in an API prompt, the backend passes
that value through unchanged.

## Configurable Combo

1. Add **Configurable Combo** from **utilities → primitive** and connect its
   output to a native dropdown input, such as a checkpoint or sampler. Expose
   the destination widget as an input first if needed.
2. To filter the dropdown, open the node's properties and edit
   `includeSubstrings` and `excludeSubstrings`. Separate terms with `|`.
   For example, include `sdxl/ | flux/` and exclude `experimental | backup`.
3. Choose a value from the filtered dropdown. The node passes the exact
   selected value to the connected input.

Each term matches a literal substring case-insensitively. Leading and
trailing whitespace and empty terms are ignored. An empty include field
starts with all options. Otherwise, the dropdown keeps options that match
any include term. It then removes options that match any exclude term,
preserving the source order.

The first compatible widget supplies the choices, initial selection, and
node title. That configuration stays in effect while any compatible widget
remains connected. After the last one disconnects, the next compatible
connection supplies a fresh configuration. Workflows save the source widget
reference and filters, and rebuild the dropdown from the source on reload.

The selection is preserved while it remains available. If a filter removes
it, choose another value before queueing. If the filtered list is empty,
the dropdown displays `(no match for filters)`.

## Configurable Seed

Add **Configurable Seed** from **utilities → primitive** and connect its
`SEED` output to a sampler's seed input, such as KSampler's `seed` or
KSampler Advanced's `noise_seed`. The first compatible connection supplies
the seed, title, bounds, and step. The bounds are limited to Configurable
Seed's supported range of `−2^50` through `2^50`. These settings stay in
effect while any compatible target remains connected. Choose the control
mode on Configurable Seed.

| Control mode | Seed submitted | Pending seed after the queue accepts the job |
| --- | --- | --- |
| Fixed | Pending seed | Keeps its value. |
| Increment after generate | Pending seed | Increases by one step, up to the highest supported value on the grid. |
| Decrement after generate | Pending seed | Decreases by one step, down to the lower bound. |
| Randomize after generate | Pending seed | Receives a random value within the configured bounds and step. |
| Use Last | Last emitted seed | Keeps its value. |
| Use Nonrandom Value | `42` | Keeps its value. |

With an editable seed and an advancing mode, each accepted job reserves its
own seed. For example, a batch of four starting at `10` in Increment mode
with step `1` reserves `10`, `11`, `12`, and `13`. The pending seed
becomes `14` as soon as all four jobs are accepted. Removing a queued job
leaves its seed consumed. New manual edits supply the pending seed for
future submissions.

The browser records the last seed when the node emits it, even if a
downstream node later fails. **Use Last** becomes available after the first
emission and displays the last seed read-only. Switching back to an
editable mode restores the pending seed. Saving the workflow preserves the
pending seed, last emitted seed, and control mode.

Note: For technical reasons, Use Nonrandom Value always emits 42.

## Configurable Presets

Add **Configurable Presets** from **utilities → primitive** to drive several
inputs from one dropdown. With the default configuration, connect `width`
and `height` to **Empty Latent Image** and `steps` and `cfg` to **KSampler**.
Select **Portrait** in the `preset` dropdown to set the image size to
832 × 1216, the step count to 24, and CFG to 5.5.

```json
{
  "outputs": ["width", "height", "steps", "cfg"],
  "settings": {
    "Draft": [768, 512, 12, 4],
    "Portrait": [832, 1216, 24, 5.5],
    "Square": [1024, 1024, 28, 6]
  }
}
```

Edit the JSON in `config`, then **click outside the editor** to apply it.
The node keeps the selected preset by name. If you remove it, the dropdown
selects the first remaining preset.

- `outputs` lists unique output names in slot order. Each named row in
  `settings` needs one value per output in that same order.
- The node infers each output type across all rows. Whole numbers give
  `INT`, and any fractional number makes the column `FLOAT`. Strings and
  booleans give `STRING` and `BOOLEAN`. Mixing these with numbers or each
  other is invalid, as are nulls, arrays, and objects within a row.
- To keep CFG as a float even when every value is a whole number, replace
  `"cfg"` in `outputs` with `{"name": "cfg", "type": "FLOAT"}`. Omit
  `type` or use `"*"` to infer it. Connections never set the output types.

If validation fails, the editor keeps your draft and displays a diagnostic.
If an edit would rename, remove, reorder, or change the type of a connected
output, the node lists the affected outputs. Disconnect those links to
apply the pending edit automatically. Until an edit applies, queueing and
saving use the last valid configuration.

## Subgraphs

Numeric controls and Configurable Combo support promoting the `value`
widget to the parent subgraph node. Configurable Seed supports promoting
`seed` and `control mode` independently.
Promoted numeric controls use the inner node's grid and re-snap their
stored values when the constraints change or the workflow loads. A promoted
Configurable Combo uses the inner node's filtered choices and refreshes
them on reload. Promoted seed controls reflect the inner node's seed and
control mode, and cloned subgraphs keep independent seed state. See the [ComfyUI subgraph
guide](https://docs.comfy.org/interface/features/subgraph) for help
working with subgraphs.

For **Configurable Presets**, promote `preset` to let users switch settings
from the parent node. The dropdown follows changes to the inner preset
list. You can also promote `config` to edit the JSON there. Subgraph
output ports use the individual output names.

For the other nodes, a custom title labels its subgraph ports, whether
the title is set manually before connecting or adopted from a widget
during autoconfiguration. This also applies when converting
already-connected nodes into a subgraph. Existing custom port labels
are preserved, and disconnecting a link keeps the label.

