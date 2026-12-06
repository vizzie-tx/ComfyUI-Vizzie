import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const extensions = new Map();
const events = new EventTarget();
const jobs = new Map();
const requests = [];
const conversionListeners = [];
const increment = "increment after generate";
const decrement = "decrement after generate";
const randomize = "randomize after generate";
let submit;

globalThis.app = { registerExtension(extension) { extensions.set(extension.name, extension); } };
globalThis.window = { LiteGraph: { INPUT: 1, OUTPUT: 2 } };
globalThis.document = {
    addEventListener(name, listener) {
        if (name === "subgraph-converted") conversionListeners.push(listener);
    },
};
globalThis.api = {
    addEventListener: (...args) => events.addEventListener(...args),
    async fetchApi(route, options) {
        if (route === "/prompt") return submit(JSON.parse(options.body));
        if (route === "/queue") {
            return { ok: true, async json() { return { queue_running: [], queue_pending: Array.from(jobs.values()) }; } };
        }
        return { ok: true, async json() { return {}; } };
    },
    async queuePrompt(number, prompt) {
        return this.fetchApi("/prompt", { method: "POST", body: JSON.stringify({ number, prompt: prompt.output }) });
    },
};

const modules = new Map();
function moduleUrl(name) {
    if (!modules.has(name)) {
        const source = readFileSync(new URL("../web/" + name, import.meta.url), "utf8")
            .replace(/^import .*scripts\/(?:app|api).js";$/gm, "")
            .replace(/from "\.\/([^"]+)"/g, (_, dependency) => 'from "' + moduleUrl(dependency) + '"');
        modules.set(name, "data:text/javascript," + encodeURIComponent(source));
    }
    return modules.get(name);
}

await import(moduleUrl("configurable_seed.js"));
const extension = extensions.get("Vizzie.ConfigurableSeed");
extension.setup();
extensions.get("Vizzie.SubgraphPortLabels").setup();

class Seed {
    comfyClass = "Vizzie_ConfigurableSeed";
    widgets = [
        { name: "seed", value: 0, options: {} },
        { name: "control mode", value: increment, options: {} },
    ];
    setDirtyCanvas() {}
}

class Preview {
    static nodeData = { output_node: true };
}

extension.beforeRegisterNodeDef(Seed, {
    name: "Vizzie_ConfigurableSeed",
    input: { required: {
        seed: ["INT", { min: -100, max: 100 }],
        "control mode": ["COMBO", { options: [increment, decrement, randomize, "fixed", "use last"] }],
    } },
});

const node = new Seed();
const unused = new Seed();
const nodes = { 1: node, 2: new Preview(), 3: unused };
app.graph = { nodes: Object.values(nodes), getNodeById: (id) => nodes[id] };
node.onNodeCreated();
unused.onNodeCreated();

function queue(mode = increment, number = 0) {
    const input = (seed) => ({ class_type: "Vizzie_ConfigurableSeed", inputs: { seed, "control mode": mode } });
    return api.queuePrompt(number, { output: {
        1: input(node.properties.next_seed),
        2: { class_type: "PreviewAny", inputs: { source: ["1", 0] } },
        3: input(0),
    } });
}

function accept(body) {
    requests.push(body);
    jobs.set(body.prompt_id, [body.number, body.prompt_id, body.prompt]);
    return { prompt_id: body.prompt_id };
}

function emit(body) {
    const seed = body.prompt[1].inputs.seed;
    const token = body.prompt[1]._meta.vizzie_seed_execution;
    events.dispatchEvent(new CustomEvent("executed", { detail: { output: { seed: [seed], execution_token: [token] } } }));
}

test("in-flight seed reservations survive removal and last seed follows emission order", async () => {
    submit = accept;
    node.widgets[0].callback(10);
    await Promise.all([queue(), queue(), queue(), queue(increment, -1)]);

    assert.deepEqual(requests.map((body) => body.prompt[1].inputs.seed), [10, 11, 12, 13]);
    assert.equal(new Set(requests.map((body) => body.prompt_id)).size, 4);
    assert.equal(node.properties.next_seed, 14);
    assert.equal(node.properties.last_seed, null);
    assert.equal(unused.properties.next_seed, 0);
    assert.equal(requests[0].prompt[3]._meta, undefined);

    jobs.delete(requests[1].prompt_id);
    events.dispatchEvent(new CustomEvent("status"));
    await new Promise((resolve) => setImmediate(resolve));
    emit(requests[3]);
    emit(requests[0]);
    emit(requests[2]);
    emit(requests[0]); // Duplicate notification.
    emit(requests[1]); // A removed prompt no longer has a tracked token.
    assert.equal(node.properties.last_seed, 12);
    assert.equal(node.properties.next_seed, 14);

    submit = () => { throw Object.assign(new Error("Invalid prompt"), { status: 400 }); };
    await assert.rejects(queue(), /Invalid prompt/);
    assert.equal(node.properties.next_seed, 14);

    submit = (body) => {
        accept(body);
        throw new Error("Response lost");
    };
    await queue(decrement);
    assert.equal(requests.at(-1).prompt[1].inputs.seed, 14);
    assert.equal(node.properties.next_seed, 13);
    assert.equal(node.properties.last_seed, 12);

    submit = (body) => {
        node.widgets[0].callback(40);
        accept(body);
        emit(body);
        return { prompt_id: body.prompt_id };
    };
    await queue();
    assert.equal(requests.at(-1).prompt[1].inputs.seed, 13);
    assert.equal(node.properties.last_seed, 13);
    assert.equal(node.properties.next_seed, 40);
});

test("randomize reserves seeds on the connected widget's grid", async (context) => {
    submit = accept;
    const firstRequest = requests.length;
    nodes[4] = {
        inputs: [{ name: "noise_seed", type: "INT" }],
        widgets: [{ name: "noise_seed", value: 4, options: { min: 0, max: 10, step2: 4 } }],
    };
    const link = { id: 1, origin_id: 1, origin_slot: 0, target_id: 4, target_slot: 0 };
    node.graph = app.graph;
    node.graph.links = { 1: link };
    node.onConnectionsChange(window.LiteGraph.OUTPUT, 0, true, link);
    assert.deepEqual(node.properties.seedGrid, { min: 0, max: 10, step: 4 });

    const draws = [2, 0, 1, 2];
    const getRandomValues = crypto.getRandomValues.bind(crypto);
    context.mock.method(crypto, "getRandomValues", (values) => {
        if (!(values instanceof Uint32Array)) return getRandomValues(values);
        values[0] = 0;
        values[1] = draws.shift();
        return values;
    });

    const lastSeed = node.properties.last_seed;
    await Promise.all(Array.from({ length: 4 }, () => queue(randomize)));
    assert.deepEqual(requests.slice(firstRequest).map((body) => body.prompt[1].inputs.seed), [4, 8, 0, 4]);
    assert.equal(node.properties.next_seed, 8);
    assert.equal(node.properties.last_seed, lastSeed);
    assert.equal(draws.length, 0);
});

test("subgraph conversion labels the mode input and respects custom labels", () => {
    const inner = new Seed();
    inner.title = "noise_seed";
    inner.inputs = [{ name: "seed" }, { name: "control mode" }];
    const graph = inner.graph = {
        nodes: [inner],
        inputs: [{ name: "seed", linkIds: [1] }, { name: "seed", label: "Custom mode", linkIds: [2] }],
        getLink: (id) => ({ origin_id: -10, origin_slot: id - 1, target_id: 1, target_slot: 1 }),
        getNodeById: () => inner,
        renameInput(port, title) { port.name = title; },
    };
    const event = { detail: { subgraphNode: { subgraph: graph } } };
    for (const listener of conversionListeners) listener(event);
    assert.equal(graph.inputs[0].name, "control mode");
    assert.equal(graph.inputs[1].label, "Custom mode");
    assert.equal(graph.inputs[1].name, "seed");
});
