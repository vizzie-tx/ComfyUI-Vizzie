import { app } from "../../scripts/app.js";
import { registerSubgraphPortTitle, renameConnectedSubgraphPorts, renameSubgraphPort } from "./subgraph_ports.js";
import { setNumericWidgetOptions } from "./numeric_widgets.js";
import { hookedPromotedWidget, hookPromotedWidget } from "./promoted_widgets.js";
import { installSeedExecution, recordPendingSeedEdit, registerSeedHandlers } from "./seed_execution.js";
import { connectedWidget, getSubgraphNode, hasOtherWidgetConnection, trackNodeConfiguration, walkGraph } from "./utils.js";

const nodeName = "Vizzie_ConfigurableSeed";
const useLastMode = "use last";
const controlModeName = "control mode";
const refreshPromotion = new WeakMap();

function newRandomSeed(grid) {
    const values = new Uint32Array(2);
    const count = grid ? Math.floor((grid.max - grid.min) / grid.step) + 1 : 2 ** 50;
    const range = 2 ** 52;
    const limit = range - range % count;
    let sample;
    do {
        crypto.getRandomValues(values);
        sample = (values[0] & 0xFFFFF) * 0x100000000 + values[1];
    } while (sample >= limit);
    return (grid?.min ?? 0) + (sample % count) * (grid?.step ?? 1);
}

app.registerExtension({
    name: "Vizzie.ConfigurableSeed",
    setup: installSeedExecution,
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name != nodeName) return;

        const { onNodeCreated, onConfigure, onConnectionsChange } = nodeType.prototype;
        const [type, bounds] = nodeData.input.required.seed;
        const defaultTitle = nodeData.display_name?.trim() || nodeName;
        registerSubgraphPortTitle(nodeName, defaultTitle, new Map([[controlModeName, controlModeName]]));
        const modes = nodeData.input.required[controlModeName][1].options;
        const modesBeforeExecution = modes.filter((mode) => mode !== useLastMode);
        const configuring = trackNodeConfiguration(nodeType);

        function snapSeed(value, { min, max, step = 1 }) {
            const clamped = Math.min(max, Math.max(min, value));
            const index = Math.min(Math.round((clamped - min) / step), Math.floor((max - min) / step));
            return min + index * step;
        }

        function targetConfiguration(graph, link) {
            const { widget } = connectedWidget(graph, link, type) ?? {};
            if (!widget?.options || !Number.isSafeInteger(widget.value)) return;
            if (!/(^|_)seed$/i.test(widget.name) && !widget.options.control_after_generate) return;

            const { min, max, step, step2 } = widget.options;
            const grid = {
                min: Math.max(bounds.min, Math.ceil(min ?? bounds.min)),
                max: Math.min(bounds.max, Math.floor(max ?? bounds.max)),
                step: step2 ?? (step === undefined ? 1 : step / 10),
            };
            if (Number.isSafeInteger(grid.min) && Number.isSafeInteger(grid.max) && grid.min <= grid.max &&
                Number.isSafeInteger(grid.step) && grid.step > 0) return { grid, widget };
        }

        function updateDisplayedValue(node) {
            const seedWidget = node.widgets?.find(w => w.name === "seed");
            const modeWidget = node.widgets?.find(w => w.name === controlModeName);

            if (!seedWidget || !modeWidget) return;

            const hasLastSeed = node.properties.last_seed != null;
            modeWidget.options.values = hasLastSeed ? modes : modesBeforeExecution;
            if (!hasLastSeed && modeWidget.value === useLastMode) modeWidget.value = "fixed";

            const useLast = modeWidget.value === useLastMode;
            const useNonrandom = modeWidget.value === "use nonrandom value";
            
            const currentSeed =  useLast ? node.properties.last_seed : (useNonrandom ? 42 : node.properties.next_seed);

            seedWidget.options ??= {}
            const grid = node.properties.seedGrid;
            if (grid) setNumericWidgetOptions(seedWidget, grid);
            seedWidget.value = currentSeed;
            seedWidget.options.read_only = useLast || useNonrandom;

            const promotedMode = hookedPromotedWidget(modeWidget);
            if (promotedMode?.options) {
                promotedMode.options.values = modeWidget.options.values;
                if (promotedMode.value !== modeWidget.value) promotedMode.value = modeWidget.value;
            }

            const promotedSeed = hookedPromotedWidget(seedWidget);
            if (promotedSeed?.options) {
                if (grid) setNumericWidgetOptions(promotedSeed, grid);
                promotedSeed.options.read_only = seedWidget.options.read_only;
                if (promotedSeed.value !== currentSeed) promotedSeed.value = currentSeed;
            }

            node.setDirtyCanvas(true, true);
            getSubgraphNode(node.graph)?.setDirtyCanvas?.(true, true);
        };

        function connectPromotedWidgets(node) {
            const seed = node.widgets?.find((widget) => widget.name === "seed");
            const mode = node.widgets?.find((widget) => widget.name === controlModeName);
            if (!seed || !mode) return;

            const promotedMode = hookPromotedWidget(node, mode, (value, forward) => {
                if (mode.options.values.includes(value)) mode.value = value;
                const result = forward(mode.value);
                updateDisplayedValue(node);
                return result;
            });
            if (promotedMode && modes.includes(promotedMode.value)) mode.value = promotedMode.value;

            hookPromotedWidget(node, seed, (value, forward) => {
                if (!seed.options.read_only && Number.isSafeInteger(value)) {
                    node.properties.next_seed = snapSeed(value, node.properties.seedGrid ?? bounds);
                    recordPendingSeedEdit(node);
                    value = node.properties.next_seed;
                } else {
                    value = seed.value;
                }
                const result = forward(value);
                updateDisplayedValue(node);
                return result;
            });
            updateDisplayedValue(node);
        }

        nodeType.prototype.onConnectionsChange = function (side, slot, connected, link) {
            const result = onConnectionsChange?.apply(this, arguments);
            if (side === window.LiteGraph.INPUT && String(link?.origin_id) === "-10") {
                queueMicrotask(() => connectPromotedWidgets(this));
            }

            const graph = this.graph;
            if (!connected || !link || !graph || configuring.has(this)) return result;
            renameSubgraphPort(this, side, link);
            if (side !== window.LiteGraph.OUTPUT) return result;

            const configuration = targetConfiguration(graph, link);
            if (!configuration) return result;
            if (hasOtherWidgetConnection(graph, link, targetConfiguration)) return result;

            const { grid, widget } = configuration;
            this.properties.seedGrid = grid;
            this.properties.next_seed = snapSeed(widget.value, grid);
            recordPendingSeedEdit(this);
            const title = widget.name?.trim();
            if (title) {
                this.title = title;
                renameConnectedSubgraphPorts(graph, this);
            }
            updateDisplayedValue(this);
            return result;
        };

        nodeType.prototype.onConfigure = function(...args) {
            const result = onConfigure?.apply(this, arguments);

            recordPendingSeedEdit(this);
            updateDisplayedValue(this);
            return result;
        };
        
        nodeType.prototype.onNodeCreated = function () {
            const result = onNodeCreated?.apply(this, arguments);
            const node = this;
            refreshPromotion.set(node, connectPromotedWidgets);
            registerSeedHandlers(node, {
                advance(seed, mode) {
                    const grid = node.properties.seedGrid;
                    const step = grid?.step ?? 1;
                    let next;
                    switch (mode) {
                        case "increment after generate":
                            next = seed + step;
                            break;
                        case "decrement after generate":
                            next = seed - step;
                            break;
                        case "randomize after generate":
                            next = newRandomSeed(grid);
                            break;
                    }
                    if (next !== undefined) node.properties.next_seed = snapSeed(next, grid ?? bounds);
                    updateDisplayedValue(node);
                },
                emitted(seed) {
                    node.properties.last_seed = seed;
                    updateDisplayedValue(node);
                },
            });

            const seedWidget = node.widgets?.find((w) => w.name == "seed");
            const modeWidget = node.widgets?.find((w) => w.name === controlModeName);
        
            if (seedWidget) {
                node.properties ??= {};
                node.properties.next_seed ??= seedWidget?.value;
                node.properties.last_seed ??= null;

                const originalCallback = seedWidget.callback;
                seedWidget.callback = function (value, ...args) {
                    if (seedWidget.options?.read_only || !Number.isSafeInteger(value)) {
                        updateDisplayedValue(node);
                        return;
                    }

                    node.properties.next_seed = snapSeed(value, node.properties.seedGrid ?? bounds);
                    recordPendingSeedEdit(node);
                    const result = originalCallback?.call(this, node.properties.next_seed, ...args);
                    updateDisplayedValue(node);
                    return result;
                };
            }

            if (modeWidget) {
                const originalCallback = modeWidget.callback;

                modeWidget.callback = function (value, ...args) {
                    const result = originalCallback?.call(this, value, ...args);
                    updateDisplayedValue(node);
                    return result;
                }
            }

            updateDisplayedValue(node);
            return result;
        };
    },
    afterConfigureGraph() {
        walkGraph(app.graph, (node) => refreshPromotion.get(node)?.(node));
    },
    afterLoadGraph() {
        walkGraph(app.graph, (node) => refreshPromotion.get(node)?.(node));
    },
});

