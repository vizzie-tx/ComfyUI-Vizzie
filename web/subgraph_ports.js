import { app } from "../../scripts/app.js";

const defaultTitles = new Map();
const inputTitles = new Map();
const useOutputNames = new Set();

export function registerSubgraphPortTitle(nodeName, defaultTitle, preferredInputTitles, useSlotNames = false) {
    defaultTitles.set(nodeName, defaultTitle);
    if (useSlotNames) useOutputNames.add(nodeName);
    if (preferredInputTitles) inputTitles.set(nodeName, preferredInputTitles);
}

export function renameSubgraphPort(node, side, link) {
    const { LiteGraph } = window;
    const slot = side === LiteGraph.INPUT ? node.inputs?.[link.target_slot] : undefined;
    const inputTitle = inputTitles.get(node.comfyClass)?.get(slot?.widget?.name ?? slot?.name);
    const nodeTitle = node.title?.trim();
    const customTitle = nodeTitle !== defaultTitles.get(node.comfyClass) &&
        nodeTitle !== node.comfyClass && nodeTitle !== node.constructor.title?.trim();
    const outputTitle = side === LiteGraph.OUTPUT && useOutputNames.has(node.comfyClass)
        ? node.outputs?.[link.origin_slot]?.name : undefined;
    const title = outputTitle ?? inputTitle ?? (customTitle ? nodeTitle : undefined);
    if (!title) return;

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

export function renameConnectedSubgraphPorts(graph, sourceNode) {
    const { LiteGraph } = window;
    for (const [ports, side] of [[graph.inputs, LiteGraph.INPUT], [graph.outputs, LiteGraph.OUTPUT]]) {
        for (const port of ports ?? []) {
            for (const id of port.linkIds ?? []) {
                const link = graph.getLink(id);
                if (!link) continue;

                const node = graph.getNodeById(side === LiteGraph.INPUT ? link.target_id : link.origin_id);
                if (node && (!sourceNode || node === sourceNode) && defaultTitles.has(node.comfyClass)) {
                    renameSubgraphPort(node, side, link);
                }
            }
        }
    }
}

app.registerExtension({
    name: "Vizzie.SubgraphPortLabels",
    setup() {
        // Conversion creates boundary links while configuring the new graph.
        document.addEventListener("subgraph-converted", (event) => {
            const graph = event.detail?.subgraphNode?.subgraph;
            if (graph) renameConnectedSubgraphPorts(graph);
        });
    },
});
