import { app } from "../../scripts/app.js";

export function isSubgraphIO(slot) {
  return slot != null && Array.isArray(slot.linkIds) && 'parent' in slot
}

export function walkGraph(graph, callback) {
  for (const node of graph.nodes ?? []) {
    callback(node, graph)
    if (node.subgraph) walkGraph(node.subgraph, callback)
  }
}

export function getSubgraphNode(targetSubgraph, rootGraph = app.graph) {
    if (!targetSubgraph || targetSubgraph === rootGraph) return null;

    for (const node of rootGraph.nodes ?? []) {
        if (node.subgraph === targetSubgraph) {
            return node;
        }
        if (node.subgraph) {
            const found = getSubgraphNode(targetSubgraph, node.subgraph);
            if (found) return found;
        }
    }
    return null;
}

export function widgetForInput(node, input) {
    if (!input) return;

    const name = input.widget?.name ?? input.name;
    return node.getWidgetFromSlot?.(input)
        ?? node.widgets?.find((widget) => widget.name === name);
}

export function subgraphWidgetForWidget(node, w) {
    const subgraph = node.graph;
    const subgraphNode = getSubgraphNode(subgraph)
    
    if (!subgraphNode) return null;
    
    for (const input of subgraph.inputs) {
        for (const linkId of input.linkIds ?? []) {
            const link = subgraph.getLink(linkId);
            if (!link) continue;

            const targetNode = subgraph.getNodeById(link.target_id);
            if (targetNode !== node) continue;

            const slot = targetNode.inputs?.[link.target_slot];
            const targetWidget = widgetForInput(targetNode, slot);

            if (targetWidget !== w) continue;

            const hostInput = subgraphNode.inputs.find(
                i => i._subgraphSlot === input
            );

            return subgraphNode.widgets?.find(
                widget => widget.widgetId === hostInput?.widgetId
            ) ?? null;
        }
    }

    return null;
}

export function connectedWidget(graph, link, type) {
    if (String(link.target_id) === "-20") return;

    const target = graph.getNodeById(link.target_id);
    const input = target?.inputs?.[link.target_slot];
    if (input?.type !== type) return;

    const widget = widgetForInput(target, input);
    if (widget) return { target, widget };
}

export function hasOtherWidgetConnection(graph, link, targetConfiguration) {
    const links = graph.links instanceof Map ? graph.links.values() : Object.values(graph.links ?? {});
    for (const other of links) {
        if (String(other.id) === String(link.id) ||
            String(other.origin_id) !== String(link.origin_id) ||
            other.origin_slot !== link.origin_slot) continue;
        if (targetConfiguration(graph, other)) return true;
    }
    return false;
}

export function trackNodeConfiguration(nodeType) {
    const { configure } = nodeType.prototype;
    const configuring = new WeakSet();
    nodeType.prototype.configure = function (...args) {
        configuring.add(this);
        try {
            return configure?.apply(this, args);
        } finally {
            configuring.delete(this);
        }
    };
    return configuring;
}
