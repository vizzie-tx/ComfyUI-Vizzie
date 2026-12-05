import { app } from "../../scripts/app.js";
import { getSubgraphNode, subgraphWidgetForWidget, walkGraph, widgetForInput } from "./utils.js";

const nodeName = "Vizzie_ConfigurableCombo";
const filterProperties = ["includeSubstrings", "excludeSubstrings"];
const noMatch = "(no match for filters)";
let defaultTitle = nodeName;

function comboValues(widget) {
    const values = widget?.options?.values;
    if (Array.isArray(values) || typeof values === "function") return values;
}

function filterTerms(value) {
    return String(value ?? "").split("|").map((term) => term.trim().toLowerCase()).filter(Boolean);
}

function applyVisibleValues(widget, values) {
    widget.options.values = values;
    if (!values.includes(widget.value)) {
        widget.value = values.length === 1 && values[0] === noMatch ? noMatch : "";
    }
}

function filterOptions(node, widget) {
    if (!widget?.options || node.allValues === undefined) return;

    const include = filterTerms(node.properties?.includeSubstrings);
    const exclude = filterTerms(node.properties?.excludeSubstrings);
    const values = node.allValues.filter((value) => {
        const text = String(value).toLowerCase();
        return (!include.length || include.some((term) => text.includes(term))) &&
            !exclude.some((term) => text.includes(term));
    });
    applyVisibleValues(widget, values.length ? values : [noMatch]);
    refreshPromotedOptions(node);
    node.setDirtyCanvas?.(true);
}

function refreshPromotedOptions(node) {
    if (node.comfyClass !== nodeName || node.allValues === undefined) return;

    const widget = node.widgets?.find((widget) => widget.name === "value");
    if (!widget) return;

    const promotedWidget = subgraphWidgetForWidget(node, widget);
    if (!promotedWidget?.options) return;

    // Some promoted widgets expose options through a getter.
    applyVisibleValues(promotedWidget, widget.options.values);
    getSubgraphNode(node.graph)?.setDirtyCanvas?.(true);
}

function applyOptions(node, values, sourceWidget, sourceNode, copySelection = false) {
    const widget = node.widgets?.find((widget) => widget.name === "value");
    if (!widget?.options) return;

    const options = typeof values === "function" ? values.call(sourceWidget.options, sourceWidget, sourceNode) : values;
    if (!Array.isArray(options)) return;

    node.allValues = [...options];
    if (copySelection) widget.value = sourceWidget.value;
    filterOptions(node, widget);
    return widget;
}

function graphId(graph) {
    return graph === app.graph ? null : graph.id;
}

function restoreOptions(node, graph) {
    const source = node.properties?.sourceWidget;
    if (node.comfyClass !== nodeName || !source) return;

    // Older saves only identify the node and widget. Search outward from the
    // combo's graph so those references still work after conversion.
    for (let scope = graph; scope; scope = getSubgraphNode(scope)?.graph) {
        if (source.graphId !== undefined && source.graphId !== graphId(scope)) continue;

        const target = scope.getNodeById(source.nodeId);
        const widget = target?.widgets?.find((widget) => widget.name === source.name);
        const values = comboValues(widget);
        if (values === undefined) continue;

        applyOptions(node, values, widget, target);
        source.graphId = graphId(scope);
        return;
    }
}

function renameSubgraphPort(node, side, link) {
    const { LiteGraph } = window;
    const title = node.title?.trim();
    if (!title || title === defaultTitle || title === nodeName || title === node.constructor.title?.trim()) return;

    const graph = node.graph;
    if (side === LiteGraph.INPUT && String(link.origin_id) === "-10") {
        const input = graph.inputs?.[link.origin_slot];
        if (input && (!input.label || input.label === input.name) && title !== input.name) {
            graph.renameInput?.(input, title);
        }
    } else if (side === LiteGraph.OUTPUT && String(link.target_id) === "-20") {
        const output = graph.outputs?.[link.target_slot];
        if (output && (!output.label || output.label === output.name) && title !== output.name) {
            graph.renameOutput?.(output, title);
        }
    }
}

function renameConnectedSubgraphPorts(graph, sourceNode) {
    const { LiteGraph } = window;
    for (const [ports, side] of [[graph.inputs, LiteGraph.INPUT], [graph.outputs, LiteGraph.OUTPUT]]) {
        for (const port of ports ?? []) {
            for (const id of port.linkIds ?? []) {
                const link = graph.getLink(id);
                if (!link) continue;

                const node = graph.getNodeById(side === LiteGraph.INPUT ? link.target_id : link.origin_id);
                if (node?.comfyClass === nodeName && (!sourceNode || node === sourceNode)) {
                    renameSubgraphPort(node, side, link);
                }
            }
        }
    }
}

app.registerExtension({
    name: "Vizzie.ConfigurableCombo",
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== nodeName) return;

        const { onConnectionsChange, configure, onNodeCreated, onPropertyChanged } = nodeType.prototype;
        const configuring = new WeakSet();
        const [type] = nodeData.input.required.value;
        defaultTitle = nodeData.display_name?.trim() || nodeName;

        function targetConfiguration(graph, link) {
            if (String(link.target_id) === "-20") return;
            
            const target = graph.getNodeById(link.target_id);
            const input = target?.inputs?.[link.target_slot];
            if (input?.type !== type) return;
            
            const widget = widgetForInput(target, input);
            const values = comboValues(widget);
            if (values === undefined) return;
            return { values, widget, target };
        }


        nodeType.prototype.onNodeCreated = function (...args) {
            const result = onNodeCreated?.apply(this, args);
            for (const name of filterProperties) this.addProperty(name, "", "string");
            return result;
        };

        nodeType.prototype.onPropertyChanged = function (name, value, previous) {
            const result = onPropertyChanged?.call(this, name, value, previous);
            if (result !== false && !configuring.has(this) && filterProperties.includes(name)) {
                this.properties[name] = value;
                filterOptions(this, this.widgets?.find((widget) => widget.name === "value"));
            }
            return result;
        };

        nodeType.prototype.onConnectionsChange = function (side, slot, connect, link) {
            const result = onConnectionsChange?.apply(this, arguments);

            const graph = this.graph;
            if (!connect || !link || !graph || configuring.has(this)) return result;

            renameSubgraphPort(this, side, link);
            if (side !== window.LiteGraph.OUTPUT) return result;

            const configuration = targetConfiguration(graph, link);
            if (!configuration) return result;

            const { links } = graph;
            const graphLinks = links instanceof Map ? links.values() : Object.values(links ?? {});
            // Any remaining widget connection keeps the original configuration,
            // even if the widget that supplied it has been disconnected.
            for (const other of graphLinks) {
                if (String(other.id) === String(link.id) ||
                    String(other.origin_id) !== String(link.origin_id) ||
                    other.origin_slot !== slot) continue;
                if (targetConfiguration(graph, other)) return result;
            }

            const { values, widget, target } = configuration;
            const myWidget = applyOptions(this, values, widget, target, true);
            if (!myWidget) return result;

            this.properties ??= {};
            this.properties.sourceWidget = {
                graphId: graphId(graph),
                nodeId: link.target_id,
                name: widget.name,
            };
            const title = widget.name?.trim();
            if (title) {
                this.title = title;
                renameConnectedSubgraphPorts(graph, this);
            }
            return result;
        };
        
        nodeType.prototype.configure = function (...args) {
            configuring.add(this);
            try {
                return configure?.apply(this, args);
            } finally {
                configuring.delete(this);
            }
        }
    },
    setup() {
        document.addEventListener("subgraph-converted", (event) => {
            const host = event.detail?.subgraphNode;
            if (!host?.subgraph) return;

            renameConnectedSubgraphPorts(host.subgraph);

            walkGraph(host.subgraph, (node, graph) => {
                const source = node.properties?.sourceWidget;
                if (node.comfyClass === nodeName && source && graph === host.subgraph &&
                    source.graphId === graphId(host.graph) &&
                    !host.graph.getNodeById(source.nodeId) && graph.getNodeById(source.nodeId)) {
                        source.graphId = graphId(graph);
                    }
                restoreOptions(node, graph);
                refreshPromotedOptions(node);
            });
        });
    },
    afterConfigureGraph() {
        walkGraph(app.graph, restoreOptions);
        walkGraph(app.graph, refreshPromotedOptions);
    },
    afterLoadGraph() {
        // The parent widget may only become available after graph configuration.
        walkGraph(app.graph, refreshPromotedOptions);
    },
});
