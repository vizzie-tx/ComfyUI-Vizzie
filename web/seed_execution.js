import { api } from "../../scripts/api.js";
import { app } from "../../scripts/app.js";

const nodeName = "Vizzie_ConfigurableSeed";
const modeName = "control mode";
const advancingModes = new Set(["increment after generate", "decrement after generate", "randomize after generate"]);
const seedHandlers = new WeakMap();
const editRevisions = new WeakMap();
const submissions = new Map();
const requests = new Map();
const uncertain = new Map();
let submissionTail = Promise.resolve();
let checkingQueue = false;

export function registerSeedHandlers(node, handlers) {
    seedHandlers.set(node, handlers);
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

function seedCandidates(graph, output, targets) {
    const visited = new Set();
    const pending = targets?.length
        ? [...targets].map(String)
        : Object.keys(output).filter((id) => nodeAtExecutionId(graph, id)?.constructor.nodeData?.output_node);
    const candidates = [];
    while (pending.length) {
        const id = pending.pop();
        if (visited.has(id)) continue;
        visited.add(id);
        const entry = output[id];
        if (!entry) continue;
        for (const input of Object.values(entry.inputs)) {
            if (Array.isArray(input) && input.length === 2) pending.push(String(input[0]));
        }
        if (entry.class_type !== nodeName) continue;
        const node = nodeAtExecutionId(graph, id);
        if (seedHandlers.has(node)) candidates.push({ id, entry, node, mode: entry.inputs[modeName] });
    }
    return candidates;
}

function accept(request) {
    if (request.accepted) return;
    request.accepted = true;
    uncertain.delete(request.id);
    for (const submission of request.submissions) {
        const { node, mode, seed, revision } = submission;
        if (seed === undefined || revision !== editRevisions.get(node)) continue;

        seedHandlers.get(node).advance(seed, mode);
        recordPendingSeedEdit(node);
    }
}

function forget(request) {
    uncertain.delete(request.id);
    for (const submission of request.submissions) submissions.delete(submission.token);
}

function applyResult(output) {
    const submission = submissions.get(output?.execution_token?.[0]);
    const seed = output?.seed?.[0];
    if (!submission || !Number.isSafeInteger(seed)) return;

    accept(submission.request);
    submissions.delete(submission.token);
    seedHandlers.get(submission.node)?.emitted(seed);
}

async function activePromptIds() {
    const response = await api.fetchApi("/queue");
    if (!response.ok) return;
    const { queue_running, queue_pending } = await response.json();
    if (Array.isArray(queue_running) && Array.isArray(queue_pending)) {
        return new Set([...queue_running, ...queue_pending].map((entry) => entry[1]));
    }
}

async function promptHistory(id) {
    const response = await api.fetchApi("/history/" + encodeURIComponent(id));
    if (response.ok) return { job: (await response.json())[id] };
}

async function reconcile(request) {
    if (request.accepted) return true;
    try {
        if ((await activePromptIds())?.has(request.id) || (await promptHistory(request.id))?.job) {
            accept(request);
            return true;
        }
    } catch {
        // A failed read cannot establish whether the prompt was queued.
    }
    return request.accepted;
}

async function forgetRemovedPrompts() {
    if (checkingQueue || !submissions.size) return;
    checkingQueue = true;
    try {
        const tracked = new Set(Array.from(submissions.values(), ({ request }) => request));
        const active = await activePromptIds();
        if (!active) return;
        for (const request of tracked) {
            if (!request.accepted || active.has(request.id)) continue;
            const history = await promptHistory(request.id);
            // Completed prompts are cleared by their terminal event. A deleted pending prompt has no history.
            if (history && !history.job) forget(request);
        }
    } catch {
        // Retain tracking if the queue could not be checked.
    } finally {
        checkingQueue = false;
    }
}

function promptId() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export function installSeedExecution() {
    api.addEventListener("executed", ({ detail }) => applyResult(detail.output));
    api.addEventListener("status", () => void forgetRemovedPrompts());
    for (const event of ["execution_success", "execution_error", "execution_interrupted"]) {
        api.addEventListener(event, ({ detail }) => {
            for (const { request } of submissions.values()) {
                if (request.id !== detail.prompt_id) continue;
                accept(request);
                forget(request);
                break;
            }
        });
    }

    // Older frontends omit the client prompt ID even when one is supplied to queuePrompt.
    const fetchApi = api.fetchApi;
    api.fetchApi = function (route, options, ...args) {
        if (route === "/prompt" && options?.method === "POST" && typeof options.body === "string" && requests.size) {
            const body = JSON.parse(options.body);
            for (const entry of Object.values(body.prompt ?? {})) {
                const request = requests.get(entry._meta?.vizzie_seed_execution);
                if (!request) continue;
                body.prompt_id = request.id;
                options = { ...options, body: JSON.stringify(body) };
                break;
            }
        }
        return fetchApi.call(this, route, options, ...args);
    };

    const queuePrompt = api.queuePrompt;
    api.queuePrompt = async function (number, prompt, ...args) {
        const graph = app.rootGraph ?? app.graph;
        const candidates = seedCandidates(graph, prompt.output ?? {}, args[0]?.partialExecutionTargets);
        if (!candidates.length) return queuePrompt.call(this, number, prompt, ...args);

        // Serialize submission acknowledgements, not job execution, so each batch item claims the next seed.
        let unlock;
        const previous = submissionTail;
        submissionTail = new Promise((resolve) => { unlock = resolve; });
        await previous;
        try {
            const nodes = new Set(candidates.map(({ node }) => node));
            for (const request of uncertain.values()) {
                const overlaps = request.submissions.some(({ node, seed, revision }) =>
                    seed !== undefined && nodes.has(node) && revision === editRevisions.get(node));
                if (overlaps && !(await reconcile(request))) {
                    throw new Error("Could not confirm the previous Configurable Seed submission. Check the queue or edit the pending seed before retrying.");
                }
            }

            const id = args[0]?.promptId ?? promptId();
            const request = { id, submissions: [] };
            const output = { ...prompt.output };
            for (const { id: nodeId, entry, node, mode } of candidates) {
                const token = id + ":" + nodeId;
                const seed = advancingModes.has(mode) && Number.isSafeInteger(entry.inputs.seed)
                    ? node.properties.next_seed
                    : undefined;
                const inputs = seed === undefined ? entry.inputs : { ...entry.inputs, seed };
                const submission = { node, mode, seed, revision: editRevisions.get(node), token, request };
                request.submissions.push(submission);
                submissions.set(token, submission);
                output[nodeId] = { ...entry, inputs, _meta: { ...entry._meta, vizzie_seed_execution: token } };
            }

            const firstToken = request.submissions[0].token;
            requests.set(firstToken, request);
            try {
                const result = await queuePrompt.call(this, number, { ...prompt, output }, { ...args[0], promptId: id }, ...args.slice(1));
                if (result.prompt_id) {
                    request.id = result.prompt_id;
                    accept(request);
                } else {
                    forget(request);
                }
                return result;
            } catch (error) {
                if (error.status >= 400 && error.status < 500) {
                    forget(request);
                    throw error;
                }
                if (await reconcile(request)) return { prompt_id: request.id };
                if (request.submissions.some(({ seed }) => seed !== undefined)) uncertain.set(request.id, request);
                throw error;
            } finally {
                requests.delete(firstToken);
            }
        } finally {
            unlock();
        }
    };
}
