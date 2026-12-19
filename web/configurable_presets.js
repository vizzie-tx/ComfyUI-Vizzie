import { app } from "../../scripts/app.js";
import { registerSubgraphPortTitle, renameSubgraphPort } from "./subgraph_ports.js";
import { subgraphWidgetForWidget, trackNodeConfiguration, walkGraph } from "./utils.js";

const nodeName = "Vizzie_ConfigurablePresets";

function parseJsonConfig(json) {
    let data;
    try {
        data = JSON.parse(json);
    } catch (error) {
        return `Invalid JSON: ${error.message}`;
    }

    if (!Array.isArray(data?.outputs) || !data.outputs.length) {
        return '"outputs" must be a nonempty array.';
    }

    const outputs = [];
    const names = new Set();
    for (const [i, entry] of data.outputs.entries()) {
        const output = typeof entry === "string" ? { name: entry } : entry;
        if (!output || typeof output !== "object" || Array.isArray(output)) {
            return `outputs[${i}] must be a name or an output descriptor.`;
        }
        const { name = `out_${i}` } = output;
        if (typeof name !== "string" || !name.trim()) {
            return `outputs[${i}] needs a nonempty string name.`;
        }
        if (names.has(name)) return `Duplicate output name "${name}".`;
        names.add(name);
        const type = output.type ?? "*";
        if (!["STRING", "BOOLEAN", "FLOAT", "INT", "*"].includes(type)) {
            return `Output "${name}" has unsupported type ${JSON.stringify(type)}. Use STRING, BOOLEAN, FLOAT, INT or *.`;
        }
        outputs.push({ ...output, name, type });
    }

    const { settings } = data;
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
        return '"settings" must be an object mapping preset names to arrays.';
    }
    const presets = Object.keys(settings);
    if (!presets.length) return 'Add at least one preset to "settings".';
    for (const key of presets) {
        if (!key.trim()) return "Preset names cannot be blank.";
        const row = settings[key];
        if (!Array.isArray(row)) return `Preset "${key}" must be an array.`;
        if (row.length !== outputs.length) {
            return `Preset "${key}" has ${row.length} values. Expected ${outputs.length} for ${outputs.map(o => o.name).join(", ")}.`;
        }
    }

    for (const [i, output] of outputs.entries()) {
        const infer = output.type === "*";
        for (const key of presets) {
            const value = settings[key][i];
            let actual;
            if (typeof value === "string") actual = "STRING";
            else if (typeof value === "boolean") actual = "BOOLEAN";
            else if (Number.isFinite(value)) actual = Number.isInteger(value) ? "INT" : "FLOAT";
            else {
                // Error handlign
                const received = Array.isArray(value) ? "an array"
                    : value && typeof value === "object" ? "an object" : String(value);
                return `Preset "${key}", output "${output.name}" requires a string, boolean or finite number. Got ${received}.`;
            }

            if (output.type === "*" || (infer && output.type === "INT" && actual === "FLOAT")) {
                output.type = actual;
            } else if (output.type !== actual && !(output.type === "FLOAT" && actual === "INT")) {
                return `Preset "${key}", output "${output.name}" has type ${actual}. Expected ${output.type}${infer ? " based on earlier presets" : ""}.`;
            }
        }
    }
    return [outputs, presets];
}

function applyConfiguration(node, outputs, presets) {
    for (let i = 0; i < outputs.length; i++) {
        const { name = `out_${i}`, type = "*" } = outputs[i];
        if (i < node.outputs.length) {
            node.outputs[i].name = name;
            node.outputs[i].type = type;
        } else {
            node.addOutput(name, type);
        }
    }

    while (node.outputs.length > outputs.length) {
        node.removeOutput(node.outputs.length - 1);
    }

    const presetWidget = node.widgets?.find(w => w.name === "preset");

    if (presetWidget) {
        presetWidget.options.values = presets;
        if (presets.length && !presets.includes(presetWidget.value)) {
            presetWidget.value = presets[0];
        }
    }

    refreshPromotedPreset(node);
    const [width, height] = node.computeSize();
    node.setSize([Math.max(node.size[0], width), Math.max(node.size[1], height)]);
    node.setDirtyCanvas?.(true, true);
}

const bindPromotedEditor = new WeakMap();
const pendingRetries = new WeakMap();

function refreshPromotedPreset(node) {
    if (node.comfyClass !== nodeName || !node.graph) return;
    bindPromotedEditor.get(node)?.();
    const preset = node.widgets.find(w => w.name === "preset");
    if (!preset) return;
    const promoted = subgraphWidgetForWidget(node, preset);
    if (!promoted?.options) return;
    // A restored subgraph instance can have its own selection.
    const values = preset.options.values;
    const selected = promoted.value;
    const next = values.includes(selected) ? selected : preset.value;
    promoted.options.values = values;
    if (promoted.value !== next) promoted.value = next;
}

function setupPresets(node, configuring) {
    const config = node.widgets?.find(w => w.name === "config");
    if (!config) return;

    let lastValid;
    function update(json, editing = false, retrying = false) {
        pendingRetries.delete(node);
        const parsed = parseJsonConfig(json);
        if (typeof parsed === "string") {
            if (!retrying) {
                app.extensionManager.toast.add({
                    severity: "error", summary: "Invalid preset configuration",
                    detail: parsed,
                    life: 6000,
                });
            }
            return;
        }
        const [outputs, presets] = parsed;
        if (editing) {
            const affected = node.outputs.filter((slot, i) => slot.links?.length &&
                (slot.name !== outputs[i]?.name || slot.type !== outputs[i]?.type));
            if (affected.length) {
                // Capture the submitted JSON, even if the user starts another draft.
                pendingRetries.set(node, () => update(json, true, true));
                if (retrying) return;
                app.extensionManager.toast.add({
                    severity: "warn", summary: "Preset change pending",
                    detail: `Disconnect these outputs before changing them: ${affected.map(s => s.name).join(", ")}`,
                    life: 6000,
                });
                return;
            }
        }
        lastValid = json;
        applyConfiguration(node, outputs, presets);
    }

    // ComfyUI updates the widget value on every keystroke. Only commit on blur.
    function commit() {
        if (configuring.has(node)) return;
        if (config.value === lastValid) pendingRetries.delete(node);
        else update(config.value, true);
    }
    const editor = config.element ?? config.inputEl;
    editor?.addEventListener("blur", commit);
    let promotedEditor;
    bindPromotedEditor.set(node, () => {
        const promoted = subgraphWidgetForWidget(node, config);
        const next = promoted?.element ?? promoted?.inputEl;
        if (next === promotedEditor) return;
        promotedEditor?.removeEventListener("blur", commit);
        promotedEditor = next;
        promotedEditor?.addEventListener("blur", commit);
    });

    // Keep queued prompts and saved workflow slots consistent with the applied JSON.
    config.serializeValue = () => lastValid ?? config.value;
    const onSerialize = node.onSerialize;
    node.onSerialize = function (data) {
        const result = onSerialize?.call(this, data);
        const index = this.widgets.indexOf(config);
        if (index >= 0 && data.widgets_values && lastValid !== undefined) {
            data.widgets_values[index] = lastValid;
        }
        return result;
    };

    const configure = node.configure;
    node.configure = function (...args) {
        const result = configure.apply(this, args);
        lastValid = undefined;
        update(config.value);
        return result;
    };
    update(config.value);
}

app.registerExtension({
    name: "Vizzie.ConfigurablePresets",
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== nodeName) return;
        registerSubgraphPortTitle(nodeName, nodeData.display_name ?? "Configurable Presets",
            new Map([["config", "JSON"], ["preset", "Preset"]]), true);
        const configuring = trackNodeConfiguration(nodeType);
        const { onNodeCreated, onConnectionsChange } = nodeType.prototype;

        nodeType.prototype.onNodeCreated = function (...args) {
            const result = onNodeCreated?.apply(this, args);
            setupPresets(this, configuring);
            return result;
        };
        nodeType.prototype.onConnectionsChange = function (side, slot, connected, link) {
            const result = onConnectionsChange?.apply(this, arguments);
            if (configuring.has(this)) return result;
            if (side === window.LiteGraph.OUTPUT && pendingRetries.has(this)) {
                // Let LiteGraph finish updating slot links before reconciling outputs.
                const retry = pendingRetries.get(this);
                queueMicrotask(() => {
                    if (pendingRetries.get(this) === retry) retry();
                });
            }
            if (connected && link && this.graph) {
                renameSubgraphPort(this, side, link);
                if (String(link.origin_id) === "-10") {
                    queueMicrotask(() => refreshPromotedPreset(this));
                }
            }
            return result;
        };
    },
    setup() {
        document.addEventListener("subgraph-converted", event => {
            const graph = event.detail?.subgraphNode?.subgraph;
            if (graph) walkGraph(graph, refreshPromotedPreset);
        });
    },
    afterConfigureGraph() {
        walkGraph(app.graph, refreshPromotedPreset);
    },
    afterLoadGraph() {
        walkGraph(app.graph, refreshPromotedPreset);
    },
});
