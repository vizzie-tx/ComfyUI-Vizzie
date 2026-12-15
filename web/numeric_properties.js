import { app } from "../../scripts/app.js";
import { automaticPrecision, synchronizeWidget } from "./numeric_widgets.js";
import { hookedPromotedWidget, hookPromotedWidget, unhookPromotedWidget } from "./promoted_widgets.js";
import { registerSubgraphPortTitle, renameConnectedSubgraphPorts, renameSubgraphPort } from "./subgraph_ports.js";
import { connectedWidget, hasOtherWidgetConnection, trackNodeConfiguration, walkGraph } from "./utils.js";

const propertyNames = ["min", "max", "step"];
function hookNumericPromotion(node, widget, snapValue) {
    if (!widget) return;
    hookPromotedWidget(node, widget, (value, forward) => {
        const snapped = snapValue(value, node.properties);
        const promoted = hookedPromotedWidget(widget);
        if (snapped !== promoted.value) promoted.value = snapped;
        return forward(snapped);
    });
    const promoted = hookedPromotedWidget(widget);
    if (promoted) synchronizeWidget(promoted, node.properties, snapValue);
}

function applyProperties(node, snapValue) {
    const widget = node.widgets?.find((widget) => widget.name === "value");
    if (!widget) return;

    synchronizeWidget(widget, node.properties, snapValue);
    const promoted = hookedPromotedWidget(widget);
    if (promoted) synchronizeWidget(promoted, node.properties, snapValue);
    node.setDirtyCanvas?.(true);
}

function installNumericProperties(nodeType, type, defaults, snapValue, hasValidGrid) {
    const { onNodeCreated, onPropertyChanged, onConfigure } = nodeType.prototype;

    const isFloat = type === "FLOAT";

    function precisionValue(node, value) {
        const precision = propertyValue("precision", value);
        if (precision === undefined) {
            const widget = node.widgets?.find((widget) => widget.name === "value");
            return automaticPrecision(widget, node.properties);
        }
        return Number.isInteger(precision) && precision >= 0 && precision <= 100 ? precision : null;
    }

    function propertyValue(name, value) {
        if (value == null || (typeof value === "string" && value.trim() === "")) {
            return defaults[name];
        }
        return typeof value === "string" ? Number(value) : value;
    }

    function isValid(properties) {
        return hasValidGrid(properties) && properties.min >= defaults.min && properties.max <= defaults.max;
    }

    nodeType.prototype.onNodeCreated = function (...args) {
        const result = onNodeCreated?.apply(this, args);
        for (const name of propertyNames) {
            // The numeric editor converts blank input to zero before calling the hook.
            this.addProperty(name, defaults[name], "string");
        }
        const widget = this.widgets?.find((widget) => widget.name === "value");
        if (widget) {
            if (isFloat) this.addProperty("precision", automaticPrecision(widget, this.properties), "string");
            const { callback } = widget;
            const node = this;
            widget.callback = function (value, ...args) {
                const snapped = snapValue(value, node.properties);
                if (widget.value !== snapped) widget.value = snapped;
                return callback?.call(this, snapped, ...args);
            };
        }
        applyProperties(this, snapValue);
        return result;
    };

    nodeType.prototype.onPropertyChanged = function (name, value, previous) {
        const result = onPropertyChanged?.call(this, name, value, previous);
        // Workflow loading restores properties individually before onConfigure.
        if (result === false || previous === undefined) {
            return result;
        }
        if (isFloat && name === "precision") {
            const precision = precisionValue(this, value);
            if (precision === null) return false;
            this.properties.precision = precision;
            applyProperties(this, snapValue);
            return result;
        }
        if (!propertyNames.includes(name)) return result;
        const nextValue = propertyValue(name, value);
        if (!isValid({ ...this.properties, [name]: nextValue })) return false;
        this.properties[name] = nextValue;
        if (isFloat && name !== "max" && nextValue !== previous) {
            this.properties.precision = precisionValue(this);
        }
        applyProperties(this, snapValue);
        return result;
    };

    nodeType.prototype.onConfigure = function (...args) {
        const result = onConfigure?.apply(this, args);
        for (const name of propertyNames) {
            this.properties[name] = propertyValue(name, this.properties[name]);
        }
        if (!isValid(this.properties)) {
            for (const name of propertyNames) {
                this.properties[name] = defaults[name];
            }
        }
        if (isFloat) {
            // Older workflows can inherit the creation default when LiteGraph merges properties.
            const saved = args[0]?.properties ?? this.properties;
            this.properties.precision = precisionValue(this, saved.precision) ?? precisionValue(this);
        }
        applyProperties(this, snapValue);
        return result;
    };

    return isValid;
}

function installNumericConnections(nodeType, type, snapValue, isValid) {
    const { onConnectionsChange } = nodeType.prototype;
    const { LiteGraph } = window;
    const configuring = trackNodeConfiguration(nodeType);

    function targetConfiguration(graph, link) {
        const { widget } = connectedWidget(graph, link, type) ?? {};
        if (!widget?.options) return;

        const { min, max, step, step2 } = widget.options;
        const constraints = { min, max, step: step2 ?? step / 10 };
        if (isValid(constraints)) return { constraints, widget };
    }

    nodeType.prototype.onConnectionsChange = function (side, slot, connect, link) {
        const result = onConnectionsChange?.apply(this, arguments);
        if (!link) return result;

        if (side === LiteGraph.INPUT && String(link.origin_id) === "-10") {
            const widget = this.widgets?.find((widget) => widget.name === "value");
            if (connect) {
                hookNumericPromotion(this, widget, snapValue);
            } else {
                unhookPromotedWidget(widget);
            }
        }

        const graph = this.graph;
        if (!connect || !graph || configuring.has(this)) return result;

        renameSubgraphPort(this, side, link);
        if (side !== LiteGraph.OUTPUT) return result;

        const configuration = targetConfiguration(graph, link);
        if (!configuration) return result;

        if (hasOtherWidgetConnection(graph, link, targetConfiguration)) return result;

        const { constraints, widget } = configuration;
        const myWidget = this.widgets?.find((w) => w.name === "value");
        if (myWidget && Number.isFinite(widget.value)) {
            myWidget.value = widget.value;
        }

        Object.assign(this.properties, constraints);
        if (type === "FLOAT" && myWidget) {
            this.properties.precision = automaticPrecision(myWidget, constraints);
        }
        const title = widget.name?.trim();
        if (title) {
            this.title = title;
            renameConnectedSubgraphPorts(graph, this);
        }
        applyProperties(this, snapValue);
        return result;
    };
}

export function registerNumericNodes(extensionNames, snapValue, hasValidGrid) {
    for (const name of extensionNames) {
        const nodeName = "Vizzie_" + name;
        app.registerExtension({
            name: "Vizzie." + name,
            beforeRegisterNodeDef(nodeType, nodeData) {
                if (nodeData.name !== nodeName) return;

                const [type, defaults] = nodeData.input.required.value;
                const defaultTitle = nodeData.display_name?.trim();
                registerSubgraphPortTitle(nodeName, defaultTitle);
                const isValid = installNumericProperties(nodeType, type, defaults, snapValue, hasValidGrid);
                installNumericConnections(nodeType, type, snapValue, isValid);
            },
            async afterConfigureGraph() {
                walkGraph(app.graph, (node) => {
                    if (node.comfyClass !== nodeName) return;

                    const widget = node.widgets?.find((widget) => widget.name === "value");
                    hookNumericPromotion(node, widget, snapValue);
                });
            },
        });
    }
}
