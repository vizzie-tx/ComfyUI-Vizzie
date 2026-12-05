import { api } from "../../scripts/api.js";
import { app } from "../../scripts/app.js";
import { walkGraph } from "./utils.js";

const nodeName = "Vizzie_ConfigurableSeed";
const modeName = "control mode";
const advancingModes = new Set(["increment after generate", "decrement after generate", "randomize after generate"]);
const seedHandlers = new WeakMap();
const editRevisions = new WeakMap();
const advancing = new WeakMap();
const preparing = new WeakSet();
const submissions = new Map();
const earlyCompletions = new Set();
let submitting = 0;

export function registerSeedResultHandler(node, handler) {
    seedHandlers.set(node, handler);
}

export function recordPendingSeedEdit(node) {
    editRevisions.set(node, (editRevisions.get(node) ?? 0) + 1);
}

function nodeAtExecutionId(graph, id) {
    let node;
    for (const part of id.split(":")) {
        node = graph?.getNodeById(part);
        graph = node?.subgraph;
    }
    return node;
}

function isAdvancing(mode) {
    return advancingModes.has(mode) || Array.isArray(mode);
}

function seedCandidates(graph, output, targets) {
    const visited = new Set();
    const pending = targets?.length ? [...targets].map(String) : Object.keys(output);
    const candidates = [];
    while (pending.length) {
        const id = pending.pop();
        if (visited.has(id)) continue;
        visited.add(id);
        const entry = output[id];
        if (!entry) continue;
        if (targets?.length) {
            for (const input of Object.values(entry.inputs)) {
                if (Array.isArray(input) && input.length === 2) pending.push(String(input[0]));
            }
        }
        if (entry.class_type !== nodeName) continue;
        const node = nodeAtExecutionId(graph, id);
        if (seedHandlers.has(node)) candidates.push({ id, entry, node, mode: entry.inputs[modeName] });
    }
    return candidates;
}

function notifyQueue(title, description) {
    const toast = app.extensionManager?.toast;
    if (toast?.info) toast.info(title, { description, duration: 4500 });
    else toast?.add?.({ severity: "info", summary: title, detail: description, life: 4500 });
}

function release(submission) {
    submissions.delete(submission.token);
    if (advancing.get(submission.node) === submission) advancing.delete(submission.node);
}

function applyResult(output) {
    const submission = submissions.get(output?.execution_token?.[0]);
    const seed = output?.seed?.[0];
    if (!submission || !Number.isSafeInteger(seed)) return;

    release(submission);
    const { node, mode, revision } = submission;
    const canAdvance = revision === editRevisions.get(node);
    seedHandlers.get(node)?.(seed, output.control_mode?.[0] ?? mode, canAdvance);
}

async function releaseRemovedSubmissions(blockers) {
    const response = await api.fetchApi("/queue");
    if (!response.ok) return;
    const { queue_running, queue_pending } = await response.json();
    if (!Array.isArray(queue_running) || !Array.isArray(queue_pending)) return;

    const activeIds = new Set([...queue_running, ...queue_pending].map((entry) => entry[1]));
    for (const submission of blockers) {
        if (!submission.promptId || activeIds.has(submission.promptId) || !submissions.has(submission.token)) continue;

        const history = await api.fetchApi("/history/" + encodeURIComponent(submission.promptId));
        if (!history.ok) continue;
        const jobs = await history.json();
        applyResult(jobs[submission.promptId]?.outputs?.[submission.id]);
        release(submission);
    }
}

export function installSeedExecution() {
    api.addEventListener("executed", ({ detail }) => applyResult(detail.output));
    for (const event of ["execution_success", "execution_error", "execution_interrupted"]) {
        api.addEventListener(event, ({ detail }) => {
            if (submitting) earlyCompletions.add(detail.prompt_id);
            for (const submission of submissions.values()) {
                if (submission.promptId === detail.prompt_id) release(submission);
            }
        });
    }

    const queueFromUI = app.queuePrompt;
    app.queuePrompt = async function (number, batchCount = 1, options) {
        const graph = app.rootGraph ?? app.graph;
        let needsPreflight = false;
        walkGraph(graph, (node) => {
            if (!seedHandlers.has(node)) return;
            const mode = node.widgets?.find((widget) => widget.name === modeName)?.value;
            if (advancing.has(node) || preparing.has(node) || batchCount > 1 || isAdvancing(mode)) {
                needsPreflight = true;
            }
        });
        if (!needsPreflight) return queueFromUI.call(this, number, batchCount, options);

        const { output } = await app.graphToPrompt(graph);
        const targets = Array.isArray(options) ? options : options?.queueNodeIds;
        const candidates = seedCandidates(graph, output, targets);
        const blockers = candidates.map(({ node }) => advancing.get(node)).filter((submission) => submission?.promptId);
        if (blockers.length) await releaseRemovedSubmissions(blockers);
        if (candidates.some(({ node }) => preparing.has(node) || advancing.has(node))) {
            notifyQueue("Waiting for Configurable Seed", "Queue again after the current seed is emitted or its job is canceled.");
            return false;
        }

        const reserved = candidates.filter(({ mode }) => isAdvancing(mode));
        for (const { node } of reserved) preparing.add(node);
        try {
            if (reserved.length && batchCount > 1) {
                notifyQueue("Queueing one run", "Configurable Seed advances after it emits. Queue the next run once the seed updates.");
                batchCount = 1;
            }
            return await queueFromUI.call(this, number, batchCount, options);
        } finally {
            for (const { node } of reserved) preparing.delete(node);
        }
    };

    const queuePrompt = api.queuePrompt;
    api.queuePrompt = async function (number, prompt, ...args) {
        const graph = app.rootGraph ?? app.graph;
        const candidates = seedCandidates(graph, prompt.output ?? {}, args[0]?.partialExecutionTargets)
            .map((candidate) => ({ ...candidate, revision: editRevisions.get(candidate.node) }));
        if (!candidates.length) return queuePrompt.call(this, number, prompt, ...args);

        const blockers = candidates.map(({ node }) => advancing.get(node)).filter(Boolean);
        if (blockers.some(({ promptId }) => promptId)) await releaseRemovedSubmissions(blockers);
        if (candidates.some(({ node }) => advancing.has(node))) {
            throw new Error("Configurable Seed is waiting for a seed to be emitted. Queue again after it runs or is canceled.");
        }
        if (candidates.some(({ entry, node, mode, revision }) =>
            revision !== editRevisions.get(node) ||
            (advancingModes.has(mode) && Number.isSafeInteger(entry.inputs.seed) &&
                entry.inputs.seed !== node.properties.next_seed))) {
            throw new Error("Configurable Seed changed while preparing the prompt. Queue again to use the updated seed.");
        }
        const output = { ...prompt.output };
        const entries = candidates.map(({ id, entry, ...snapshot }) => {
            const token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
            const submission = { ...snapshot, id, token };
            submissions.set(token, submission);
            if (isAdvancing(submission.mode)) {
                advancing.set(submission.node, submission);
            }
            output[id] = { ...entry, _meta: { ...entry._meta, vizzie_seed_execution: token } };
            return submission;
        });
        submitting++;
        try {
            const result = await queuePrompt.call(this, number, { ...prompt, output }, ...args);
            for (const submission of entries) {
                submission.promptId = result.prompt_id;
                if (earlyCompletions.has(result.prompt_id)) release(submission);
            }
            return result;
        } catch (error) {
            for (const submission of entries) release(submission);
            throw error;
        } finally {
            if (--submitting === 0) earlyCompletions.clear();
        }
    };
}
