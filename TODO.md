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

- [x] Provide an editable seed, a control mode, and a single `INT` output for a sampler's seed input. Save `next_seed` and `last_seed` with the workflow.
- [x] Display and edit `next_seed` in the four ordinary modes. Show `last_seed` read-only in **Use Last** and enable that mode after the first emitted seed.
- [x] Verify save/reload, promoted seed and mode edits, and independent state in cloned subgraphs.
- [x] Use the submitted mode when handling an execution result and preserve seed edits made after submission.
- [x] Verify that repeated advancing submissions emit separate results and that repeated Fixed submissions can use the cache in live ComfyUI.
- [x] Verify submitted mode, manual edits during execution, and the advancing-seed queue limit from the ComfyUI browser.
- [x] Verify that canceling before the seed runs leaves state unchanged and interrupting after it emits preserves the update.
- [x] Verify that a two-run batch queues one run and shows an informational toast for the skipped run.
- [x] Verify that a downstream execution error preserves the emitted seed as `last_seed` and the incremented `next_seed`.
- [ ] Verify each mode at seed zero and the supported bounds. Compare the seed range and stepping with KSampler.
- [ ] Consider an explicit **Edit last seed** action later. It would copy `last_seed` into `next_seed` and switch to Fixed so users can edit it.

| Mode | Seed emitted | State after execution |
| --- | --- | --- |
| Fixed | `next_seed` | Record the emitted seed as `last_seed` and keep the pending seed. |
| Randomize after generate | `next_seed` | Record the emitted seed and choose a new pending seed. |
| Increment after generate | `next_seed` | Record the emitted seed and increment the pending seed. |
| Decrement after generate | `next_seed` | Record the emitted seed and decrement the pending seed. |
| Use Last | `last_seed` | Keep both values. |
| Use Nonrandom Value | `42` | Record the emitted seed as `last_seed` and keep the pending seed. |

If Increment emits `42`, the pending seed becomes `43`. Use Last repeats `42`, and switching back to Increment resumes at `43`.

KSampler updates its seed through frontend queue hooks. Configurable Seed
updates saved workflow state when the browser receives the seed node's
execution result. A cancellation before the node emits leaves seed state
unchanged. An advancing seed queues one run at a time. A batch request queues
one run and shows an informational notice. Queue the next run after the seed
emits or the first job is canceled.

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
