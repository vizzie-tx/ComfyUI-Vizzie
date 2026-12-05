# ComfyUI-Vizzie roadmap

## 1. Configurable Combo (complete)

- [x] Use a native `COMBO` connection and pass through the exact selected value.
- [x] Keep the first widget's configuration while any compatible target remains connected. Reconfigure on the next compatible connection after the last target disconnects.
- [x] Save the source widget reference and restore the options on workflow load, including when the source is in a parent graph.
- [x] Save `includeSubstrings` and `excludeSubstrings` and apply pipe-separated, case-insensitive substring filters in include-then-exclude order.
- [x] Preserve a selection that still matches. Clear a selection removed by filtering and show `(no match for filters)` when the menu is empty.
- [x] Apply the filtered choices to the promoted dropdown on the parent subgraph node.
- [x] Use the combo's custom title for subgraph ports while preserving existing custom port labels.
- [x] Verify Configurable Combo in a live ComfyUI environment.

Current support covers saved workflow reload and subgraph promotion.
Copy/paste, friendly option labels, and configurable filter separators
are deferred until a use case arises.

## 2. Seed Control

- [ ] Compare against KSampler's built-in seed widget first. Reproduce Fixed, Randomize, Increment, and Decrement with single and batch queues, and check bounds and what happens when a queued job is canceled before execution. Use the built-in behavior as the baseline for the controls and document timing differences from the Python execution model.
- [ ] Provide an editable seed, a control mode, and a single `INT` output for a sampler's seed input. Track `next_seed` as the pending seed and `last_seed` as the most recent seed emitted by this node.
- [ ] Implement the state transitions in Python when the seed node executes. Advance the state at that point, regardless of whether the rest of the queued workflow succeeds, fails, or is canceled.
- [ ] Display and edit `next_seed` in the four ordinary modes. In **Use Last**, display `last_seed` in a read-only field. Disable that mode until a seed has been emitted. Switching out of it restores the pending seed and makes the field editable again.
- [ ] Verify how execution state reaches the displayed widget and survives save/reload. Test that separate node instances keep independent state and that rapid queues, batch queues, and execution caching allow each intended advance exactly once.
- [ ] Test all five modes, seed zero, increments and decrements at the supported seed bounds, and failures after the seed node has emitted a value. Match the standard seed control's bounds and boundary behavior.
- [ ] Consider an explicit **Edit last seed** action later. It would copy `last_seed` into `next_seed` and switch to Fixed so users can edit it.

| Mode | Seed emitted | State after execution |
| --- | --- | --- |
| Fixed | `next_seed` | Record the emitted seed as `last_seed` and keep the pending seed. |
| Randomize after generate | `next_seed` | Record the emitted seed and choose a new pending seed. |
| Increment after generate | `next_seed` | Record the emitted seed and increment the pending seed. |
| Decrement after generate | `next_seed` | Record the emitted seed and decrement the pending seed. |
| Use Last | `last_seed` | Keep both values. |

If Increment emits `42`, the pending seed becomes `43`. Use Last repeats `42`, and switching back to Increment resumes at `43`.

KSampler declares a seed input with `control_after_generate` and consumes the submitted seed during sampling. ComfyUI's frontend updates the widget through queue hooks, with timing controlled by a setting. The proposed node advances its state when Python executes, so a job canceled before the node runs is an important comparison case. [KSampler implementation](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py#L1453-L1478) · [Frontend queue hooks](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/core/graph/widgets/valueControlWidgets.ts#L142-L175)

## 3. JSON Presets

- [ ] Prototype workflow-defined output slots and verify that ComfyUI accepts the linked types when queueing and preserves the links across save/reload. Use actual width, height, steps, and CFG inputs.
- [ ] Accept a JSON object with an ordered `outputs` array of names and a `presets` object mapping names to value arrays. Validate that every preset has one value per output and that output names are unique. Report row length and value errors with the preset and output names where applicable.
- [ ] Infer each output's type across all presets. Whole numbers infer `INT`, and a fractional value widens a numeric column to `FLOAT`. Uniform string and Boolean columns infer `STRING` and `BOOLEAN`. Reject mixed kinds, including Booleans mixed with numbers, as well as nulls, objects, and nested arrays.
- [ ] Show preset names in a dropdown and emit the values from the selected row in output order. Preserve the selection by name when the JSON changes. Require a fresh selection if that preset is removed.
- [ ] Detect edits that would change the type or position of a wired output. Surface the affected connections before applying a change that could break a link or route a different value to it.
- [ ] Consider named derived outputs using a small set of static operations such as multiply, divide, clamp, and round to a multiple. For example, derive aligned dimensions from a stored base size and scale.

```json
{
  "outputs": ["width", "height", "steps", "cfg"],
  "presets": {
    "Draft": [768, 512, 12, 4],
    "Portrait": [832, 1216, 24, 5.5],
    "Square": [1024, 1024, 28, 6]
  }
}
```

The first three outputs infer `INT`, and `cfg` infers `FLOAT`. This covers named resolution presets and can also bundle related sampling settings.

## 4. Configurable Boolean

- [ ] Evaluate the benefit in the example control panel. The main use case is exposing an existing toggle while turning a workflow into a reusable subgraph.
- [ ] On the first compatible widget connection, copy the widget name and current value, including `false`. Use that name for the node title and connected subgraph input and output ports, preserving existing custom port labels.
- [ ] Preserve the saved value and naming on reload. Reuse connection and subgraph naming hooks from the numeric controls or Combo where practical.
- [ ] Keep a single `BOOLEAN` output. Authors can use a NOT node when they need the complementary value.

## 5. ResolutionPreview

- [ ] Add a node with two `INT` inputs, `width` and `height`, and pass both values through unchanged as `INT` outputs.
- [ ] Display the raw resolution as `width × height`, total megapixels, and the actual aspect ratio calculated as width divided by height.
- [ ] Display the nearest standard aspect ratio from `1:1`, `2:3`, `3:2`, `4:3`, `3:4`, `16:9`, and `9:16`, along with the percentage error relative to that standard ratio.

## Supporting work

- [ ] Build a sample subgraph control panel using numeric sliders, a filtered Combo, and a JSON Presets selector. Try the Boolean prototype in the same example and check promotion, naming, and reload behavior in ComfyUI.
- [ ] Verify CI on GitHub and record the ComfyUI and frontend versions used for browser smoke tests. Keep Registry publication disabled until release preparation.
- [ ] Revisit other control ideas after the four candidates. A prompt template could combine a promoted multiline field with an author-set prefix and suffix. An image input could expose a native upload picker and return image, mask, width, and height.
