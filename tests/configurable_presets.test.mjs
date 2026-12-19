import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";

// Reproduce the extension URLs used by ComfyUI and stub only its app module.
const root = await mkdtemp(join(tmpdir(), "vizzie-tests-"));
after(() => rm(root, { recursive: true, force: true }));
const extension = join(root, "extensions", "vizzie");
await mkdir(join(root, "scripts"), { recursive: true });
await writeFile(join(root, "package.json"), '{"type":"module"}');
await writeFile(join(root, "scripts", "app.js"), `
    export const app = {
        extensions: new Map(),
        registerExtension(extension) { this.extensions.set(extension.name, extension); },
    };
`);
await cp(new URL("../web/", import.meta.url), extension, { recursive: true });
const { app } = await import(pathToFileURL(join(root, "scripts", "app.js")));
await import(pathToFileURL(join(extension, "configurable_presets.js")));
globalThis.window = { LiteGraph: { INPUT: 1, OUTPUT: 2 } };
const name = "Vizzie_ConfigurablePresets";
const extensionHooks = app.extensions.get("Vizzie.ConfigurablePresets");
const initial = JSON.stringify({ outputs: ["width"], settings: { Draft: [512] } });

class Presets {
    comfyClass = name;
    outputs = [];
    inputs = [{ name: "preset" }];
    widgets = [{ name: "preset", value: "Draft", options: {} }, { name: "config", value: initial, element: new EventTarget() }];
    size = [400, 250];
    constructor() { this.onNodeCreated(); }
    configure({ config, preset }) {
        this.widgets[1].value = config;
        this.widgets[0].value = preset;
    }
    addOutput(name, type) { this.outputs.push({name, type}); }
    removeOutput(index) { this.outputs.splice(index, 1); }
    computeSize() { return [200, 100]; }
    setSize(size) { this.size = size; }
}
extensionHooks.beforeRegisterNodeDef(Presets, { name });

test("restore, edit, preserve selection and protect wired slots", () => {
    const node = new Presets();
    const [preset, config] = node.widgets;
    assert.deepEqual(node.outputs, [{ name: "width", type: "INT" }]);
    const saved = JSON.stringify({
        outputs: [{ name: "cfg" }, "enabled", "title"],
        settings: { A: [4, true, "one"], B: [5.5, false, "two"] },
    });
    node.configure({ config: saved, preset: "B" });
    assert.deepEqual(node.outputs.map(o => o.type), ["FLOAT", "BOOLEAN", "STRING"]);
    assert.equal(preset.value, "B");
    const blur = () => config.element.dispatchEvent(new Event("blur"));
    let warning;
    app.extensionManager = {toast: { add(message) { warning = message; } }};
    config.value = "{";
    blur();
    assert.equal(warning.severity, "error");
    assert.equal(config.value, "{");
    assert.equal(config.serializeValue(), saved);
    assert.equal(node.outputs.length, 3);
    node.outputs[0].links = [1];
    config.value = initial;
    blur();
    assert.match(warning.detail, /cfg/);
    assert.equal(config.value, initial);
    assert.equal(config.serializeValue(), saved);
    node.outputs[0].links = [];
    blur();
    assert.equal(config.serializeValue(), initial);
    assert.equal(node.outputs.length, 1);
    assert.equal(preset.value, "Draft");
    assert.deepEqual(node.size, [400, 250]);
});

test("refresh the promoted dropdown and name subgraph outputs by slot", () => {
    const node = new Presets();
    const input = { linkIds: [1] };
    const port = {name: "INT"};
    const promoted = {widgetId: 2, options: {}};
    node.graph = {
        inputs: [input], outputs: [port], nodes: [node],
        getLink: () => ({target_slot: 0}), getNodeById: () => node,
        renameOutput(output, title) { output.label = title; },
    };
    app.graph = {nodes: [{subgraph: node.graph, inputs: [{_subgraphSlot: input, widgetId: 2}], widgets: [promoted]}]};
    extensionHooks.afterLoadGraph();
    assert.deepEqual(promoted.options.values, ["Draft"]);
    node.onConnectionsChange(2, 0, true, {origin_slot: 0, target_id: -20, target_slot: 0});
    assert.equal(port.label, "width");
    node.widgets[1].value = JSON.stringify({outputs:["width"], settings:{A:[1], B:[2]}});
    node.widgets[1].element.dispatchEvent(new Event("blur"));
    assert.deepEqual(promoted.options.values, ["A", "B"]);
    assert.equal(promoted.value, "A");
});

test("valid edits remain drafts until blur, including when queued or saved", () => {
    const node = new Presets();
    const [preset, config] = node.widgets;
    const draft = JSON.stringify({outputs: ["label"], settings: {New: ["test"]}});
    config.value = draft;
    config.callback?.(draft);
    assert.equal(preset.value, "Draft");
    assert.equal(node.outputs[0].type, "INT");
    assert.equal(config.serializeValue(), initial);
    const workflow = {widgets_values: [preset.value, draft]};
    node.onSerialize(workflow);
    assert.equal(workflow.widgets_values[1], initial);
    config.element.dispatchEvent(new Event("blur"));
    assert.equal(config.serializeValue(), draft);
    assert.equal(preset.value, "New");
    assert.equal(node.outputs[0].type, "STRING");
});

test("a promoted JSON editor commits the shared widget value on blur", () => {
    const node = new Presets();
    node.inputs = [{name: "config"}];
    const input = {linkIds: [1]};
    const promoted = {widgetId: 3, element: new EventTarget()};
    node.graph = {
        inputs: [input], nodes: [node],
        getLink: () => ({target_slot: 0}), getNodeById: () => node,
    };
    app.graph = {nodes: [{subgraph: node.graph, inputs: [{_subgraphSlot: input, widgetId: 3}], widgets: [promoted]}]};
    extensionHooks.afterConfigureGraph();
    node.widgets[1].value = JSON.stringify({outputs: ["width"], settings: {Large: [2048]}});
    assert.equal(node.widgets[0].value, "Draft");
    promoted.element.dispatchEvent(new Event("blur"));
    assert.equal(node.widgets[0].value, "Large");
});

test("retry only the submitted change after the final conflict clears", async () => {
    const node = new Presets();
    const config = node.widgets[1];
    const submitted = JSON.stringify({outputs: ["width"], settings: {Wide: [1.5]}});
    const draft = JSON.stringify({outputs: ["title"], settings: {New: ["draft"]}});
    let warnings = 0;
    app.extensionManager = {toast: {add() { warnings++; }}};
    node.outputs[0].links = [1, 2];
    config.value = submitted;
    config.element.dispatchEvent(new Event("blur"));
    config.value = draft;
    for (const remaining of [[2], []]) {
        node.onConnectionsChange(2, 0, false);
        node.outputs[0].links = remaining;
        await Promise.resolve();
        assert.equal(config.serializeValue(), remaining.length ? initial : submitted);
    }
    assert.equal(warnings, 1);
    assert.equal(node.outputs[0].type, "FLOAT");
    assert.equal(config.value, draft);
    assert.equal(node.widgets[0].value, "Wide");
});

test("reverting or submitting invalid JSON cancels a pending change", async () => {
    app.extensionManager = {toast: {add() {}}};
    for (const replacement of [initial, "{"]) {
        const node = new Presets();
        const config = node.widgets[1];
        node.outputs[0].links = [1];
        config.value = JSON.stringify({outputs: ["height"], settings: {A: [20]}});
        config.element.dispatchEvent(new Event("blur"));
        node.outputs[0].links = [];
        node.onConnectionsChange(2, 0, false);
        config.value = replacement;
        config.element.dispatchEvent(new Event("blur"));
        await Promise.resolve();
        assert.equal(config.serializeValue(), initial);
        assert.equal(node.outputs[0].name, "width");
    }
});

test("blur reports specific parser errors without replacing the active configuration", () => {
    const node = new Presets();
    const config = node.widgets[1];
    const messages = [];
    app.extensionManager = {toast: {add(message) { messages.push(message.detail); }}};
    for (const [json, expected] of [
        ["{", /Invalid JSON/],
        ["{}", /outputs/],
        ['{"outputs":["width"]}', /settings/],
        ['{"outputs":["width","width"]}', /Duplicate.*width/],
        ['{"outputs":[{"name":"width","type":"BAD"}]}', /width.*BAD/],
        ['{"outputs":["width"],"settings":{"Large":[]}}', /Large.*0.*1.*width/],
        ['{"outputs":["width"],"settings":{"Large":[null]}}', /Large.*width.*null/],
        ['{"outputs":["width"],"settings":{"A":[1],"B":[true]}}', /B.*width.*BOOLEAN.*INT/],
        ['{"outputs":[{"name":"width","type":"INT"}],"settings":{"A":[1.5]}}', /A.*width.*FLOAT.*INT/],
    ]) {
        config.value = json;
        config.element.dispatchEvent(new Event("blur"));
        assert.match(messages.shift(), expected);
        assert.equal(config.serializeValue(), initial);
    }
});

test("tab restore keeps a valid promoted selection across graph refreshes", () => {
    const node = new Presets();
    const input = {linkIds: [1]};
    const promoted = {widgetId: 2, options: {}, value: "B"};
    node.graph = {
        inputs: [input], nodes: [node],
        getLink: () => ({target_slot: 0}), getNodeById: () => node,
    };
    app.graph = {nodes: [{subgraph: node.graph, inputs: [{_subgraphSlot: input, widgetId: 2}], widgets: [promoted]}]};
    node.configure({config: JSON.stringify({outputs: ["width"], settings: {A: [1], B: [2]}}), preset: "A"});
    extensionHooks.afterConfigureGraph();
    extensionHooks.afterLoadGraph();
    assert.equal(promoted.value, "B");
    assert.deepEqual(promoted.options.values, ["A", "B"]);
    promoted.value = "removed";
    extensionHooks.afterLoadGraph();
    assert.equal(promoted.value, "A");
});
