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

## 2. Configurable Seed (complete)

- [x] Provide an editable seed, a control mode, and a single `INT` output for a sampler's seed input. Save `next_seed` and `last_seed` with the workflow.
- [x] Display and edit `next_seed` in the four ordinary modes. Show `last_seed` read-only in **Use Last** and enable that mode after the first emitted seed.
- [x] Verify save/reload, promoted seed and mode edits, and independent state in cloned subgraphs.
- [x] Use the submitted mode to reserve a seed at queue acceptance and preserve newer manual edits.
- [x] Verify that repeated advancing submissions emit separate results and that repeated Fixed submissions can use the cache in live ComfyUI.
- [x] Verify submitted mode and manual seed edits during execution from the ComfyUI browser.
- [x] Verify in the browser that a batch of four reserves four seeds. Removing jobs 2 and 4 while job 1 ran preserved their reservations, and jobs 1 and 3 emitted the expected seeds. The final state was `next_seed = 15` and `last_seed = 13`.
- [x] Cover out-of-order and duplicate seed emissions in the frontend tests.
- [x] Verify that a downstream execution error preserves the emitted seed as `last_seed` and the incremented `next_seed`.
- [x] Verify Fixed, Increment, Decrement, Use Last, and Use Nonrandom Value in the browser, including boundary behavior and adoption of KSampler's zero lower bound.
- [x] Test Randomize batch reservations against a connected widget's inherited bounds and step.

Randomize has automated batch coverage. The other five modes were verified
in the browser. See the [Configurable Seed guide](README.md#configurable-seed)
for mode and queue behavior.

## 3. Configurable Boolean

- [ ] Evaluate the benefit in the example control panel. The main use case is exposing an existing toggle while turning a workflow into a reusable subgraph.
- [ ] On the first compatible widget connection, copy the widget name and current value, including `false`. Use that name for the node title and connected subgraph input and output ports, preserving existing custom port labels.
- [ ] Preserve the saved value and naming on reload. Reuse connection and subgraph naming hooks from the numeric controls or Combo where practical.
- [ ] Keep a single `BOOLEAN` output. Authors can use a NOT node when they need the complementary value.

## 4. Preview Resolution

- [ ] Add a node with two `INT` inputs, `width` and `height`, and pass both values through unchanged as `INT` outputs.
- [ ] Display the raw resolution as `width × height`, total megapixels, and the actual aspect ratio calculated as width divided by height.
- [ ] Display the nearest standard aspect ratio from `1:1`, `2:3`, `3:2`, `4:3`, `3:4`, `16:9`, and `9:16`, along with the percentage error relative to that standard ratio.

## 5. JSON Presets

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

## Supporting work

- [ ] Build a sample subgraph control panel using numeric sliders, a filtered Combo, and a JSON Presets selector. Try the Boolean prototype in the same example and check promotion, naming, and reload behavior in ComfyUI.
- [ ] Verify CI on GitHub and record the ComfyUI and frontend versions used for browser smoke tests. Keep Registry publication disabled until release preparation.
- [ ] Revisit other control ideas after the four candidates. A prompt template could combine a promoted multiline field with an author-set prefix and suffix. An image input could expose a native upload picker and return image, mask, width, and height.
