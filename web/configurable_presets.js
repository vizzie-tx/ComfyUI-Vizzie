import { app } from "../../scripts/app.js";
import { registerSubgraphPortTitle, renameSubgraphPort } from "./subgraph_ports.js";
import { subgraphWidgetForWidget, trackNodeConfiguration, walkGraph } from "./utils.js";

const nodeName = "Vizzie_ConfigurablePresets";

function parseJsonConfig(json) {

    let data = null;

    try {
        data = JSON.parse(json);
    } catch {
        // TODO: Alert user to error
        return;
    }

    if (!Array.isArray(data?.outputs) || !data.outputs.length) {
        // TODO: Alert error
        return;
    }

    const outputs = [];

    for (const output of data.outputs) {
        if (typeof output === "string") {
            outputs.push({"name": output, "type": "*"});
        } else if (output != null && typeof output === "object"
            && !Array.isArray(output)) {
            outputs.push({...output, type: output.type ?? "*"});
        } else {
            // TODO: Report error
            return;
        }
    }

    if (!data.settings || typeof data.settings !== "object"
        || Array.isArray(data.settings)) {
            // TODO: Report error
            return;
        }

    const names = new Set();
    for (const [i, output] of outputs.entries()) {
        if (output.name === undefined) output.name = `out_${i}`;
        if (typeof output.name !== "string" || !output.name.trim() || names.has(output.name)) return;
        names.add(output.name);
    }

    const numOutputs = outputs.length;
    const presets = Object.keys(data.settings);

    if (!presets.length || presets.some(key => !key.trim())) return;
    for (const key of presets) {
        const values = data.settings?.[key];
        if (!Array.isArray(values) || values.length != numOutputs) {
            // TODO: Error notification
            return;
        }
    }

    const settings = Object.values(data.settings);

    for (let i = 0; i < numOutputs; i++) {
        const values = settings.map(e => e[i]);
        let foundString = false;
        let foundBool = false;
        let foundInt = false;
        let foundFloat = false;

        if (!["STRING", "BOOLEAN", "FLOAT", "INT", "*"].includes(outputs[i].type)) {
            // TODO: Error handling
            return;
        }
        for (const value of values) {
            switch(typeof value) {
            case "string":
                foundString = true;
                break;
            case "boolean":
                foundBool = true;
                break;
            case "number":
                if (!Number.isFinite(value)) return;
                if (Number.isInteger(value)) {
                    foundInt = true;
                } else {
                    foundFloat = true;
                }
                break;
            default:
                // TODO: Handle error
                return;
            }
        }

        if (foundString) {
            if (foundBool || foundInt || foundFloat
                || (outputs[i].type != "*" && outputs[i].type != "STRING")) {
                    // TODO: Error handling
                    return;
                }
            outputs[i].type = "STRING";
        } else if (foundBool) {
            if (foundInt || foundFloat
                || (outputs[i].type != "*" && outputs[i].type != "BOOLEAN")) {
                    // TODO: Error Handling
                    return;
                }
            outputs[i].type = "BOOLEAN";
        } else if (!foundInt && !foundFloat) {
            // TODO: Error handlign
            return;
        } else {
            if (["STRING", "BOOLEAN"].includes(outputs[i].type)) {
                // TODO: Error Handling
                return;
            }
            if (outputs[i].type == "INT" && foundFloat) {
                // TODO: Error Handling
                return;
            }
            if (outputs[i].type == "*" && foundFloat) {
                outputs[i].type = "FLOAT";
            } else if (outputs[i].type == "*" && foundInt) {
                outputs[i].type = "INT";
            }
            // If we get here, the explicit numeric type is correct.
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

function refreshPromotedPreset(node) {
    if (node.comfyClass !== nodeName || !node.graph) return;
    bindPromotedEditor.get(node)?.();
    const preset = node.widgets.find(w => w.name === "preset");
    if (!preset) return;
    const promoted = subgraphWidgetForWidget(node, preset);
    if (!promoted?.options) return;
    promoted.options.values = preset.options.values;
    if (promoted.value !== preset.value) promoted.value = preset.value;
}

function setupPresets(node, configuring) {
    const config = node.widgets?.find(w => w.name === "config");
    if (!config) return;

    let lastValid;
    function update(json, editing = false) {
        const parsed = parseJsonConfig(json);
        if (!parsed) {
            if (editing) {
                app.extensionManager.toast.add({
                    severity: "error", summary: "Invalid preset configuration",
                    detail: "Check the JSON, output names, and preset row lengths and types. The previous configuration is still active.",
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
                app.extensionManager.toast.add({
                    severity: "warn", summary: "Preset change cancelled",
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
        if (!configuring.has(node) && config.value !== lastValid) update(config.value, true);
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
            if (connected && link && this.graph && !configuring.has(this)) {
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
