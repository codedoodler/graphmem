import { tool } from "@opencode-ai/plugin";
import { readFileSync } from "node:fs";
import { GraphStore } from "./store/graph-store.js";
import { MemoryWriter } from "./writer/memory-writer.js";
import { MemoryRetriever } from "./retriever/memory-retriever.js";
import { ContextInjector } from "./injector/context-injector.js";
import { WikiGenerator } from "./wiki/wiki-generator.js";
let store;
let writer;
let retriever;
let injector;
const GRAPHEMEM_ECHO_MARKERS = [
    "[graphmem]",
    "Project Memory Statistics",
    "Project memory graph",
    "Memory Graph Structure",
    "Found .* relevant memories",
    "Revision History:",
    "GraphMem Wiki Generated",
    "Deleted memory:",
    "Edited:",
    "Reverted",
    "memory_search",
    "memory_read",
    "memory_stats",
    "memory_graph",
    "memory_history",
    "memory_revert",
    "memory_edit",
    "memory_delete",
    "memory_wiki",
];
function isGraphmemEcho(text) {
    const lower = text.toLowerCase();
    const firstLine = text.split("\n")[0].trim();
    if (firstLine.startsWith("# ") && (lower.includes("project memory statistics") ||
        lower.includes("project memory graph") ||
        lower.includes("memory graph structure") ||
        lower.includes("revision history:") ||
        lower.includes("graphmem wiki"))) {
        return true;
    }
    for (const marker of GRAPHEMEM_ECHO_MARKERS) {
        if (lower.includes(marker.toLowerCase()))
            return true;
    }
    if (text.match(/^-\s*\*\*Total nodes/m))
        return true;
    return false;
}
export const GraphMemPlugin = async ({ directory, client }) => {
    console.log("[graphmem] Initializing GraphMem plugin...");
    store = new GraphStore(directory);
    const llmCall = async (prompt) => {
        const sessionResult = await client.session.create({
            body: { title: "graphmem-extraction" },
        });
        const sessionId = sessionResult.data?.id;
        if (!sessionId)
            return "";
        try {
            const result = await client.session.prompt({
                path: { id: sessionId },
                body: {
                    parts: [{ type: "text", text: prompt }],
                },
            });
            const textParts = (result.data?.parts || [])
                .filter((p) => p && typeof p === "object" && "text" in p);
            return textParts
                .map((p) => p.text || "")
                .join("\n")
                .trim();
        }
        finally {
            try {
                await client.session.delete({ path: { id: sessionId } });
            }
            catch {
                // Best-effort cleanup
            }
        }
    };
    writer = new MemoryWriter(store, llmCall);
    retriever = new MemoryRetriever(store);
    injector = new ContextInjector(retriever);
    const stats = store.getStats();
    console.log(`[graphmem] Loaded ${stats.nodeCount} memories, ${stats.edgeCount} connections`);
    writer.start();
    retriever.start();
    return {
        tool: {
            memory_search: tool({
                description: "Search the project memory graph for relevant information. Use this when you need to recall previous decisions, patterns, or context from past sessions.",
                args: {
                    query: tool.schema.string().describe("Search query to find relevant memories"),
                },
                async execute(args) {
                    const results = store.search(args.query, 8);
                    if (results.length === 0) {
                        return `No memories found matching "${args.query}". The memory graph is still building up as sessions progress.`;
                    }
                    let output = `Found ${results.length} relevant memories:\n\n`;
                    for (const r of results) {
                        output += `**${r.node.title}** (relevance: ${r.score.toFixed(2)})\n`;
                        output += `${r.node.content.slice(0, 400)}${r.node.content.length > 400 ? "..." : ""}\n`;
                        output += `Tags: ${r.node.tags.join(", ")} | Source: ${r.node.source}\n`;
                        if (r.matched_via.length > 0) {
                            output += `Matched via: ${r.matched_via.join(", ")}\n`;
                        }
                        output += "\n";
                    }
                    return output;
                },
            }),
            memory_read: tool({
                description: "Read a specific memory node by its ID or title.",
                args: {
                    id_or_title: tool.schema.string().describe("The ID or title of the memory node to read"),
                },
                async execute(args) {
                    let node = store.getNode(args.id_or_title);
                    if (!node) {
                        const match = store.getAllNodes().find((n) => n.title.toLowerCase().includes(args.id_or_title.toLowerCase()));
                        node = match ?? undefined;
                    }
                    if (!node) {
                        return `Memory not found: "${args.id_or_title}". Try memory_search to find it.`;
                    }
                    const relatedNodes = store.getRelatedNodes(node.id, 1);
                    let output = `## ${node.title}\n`;
                    output += `**ID:** ${node.id}\n`;
                    output += `**Source:** ${node.source}\n`;
                    output += `**Created:** ${node.created_at}\n`;
                    output += `**Updated:** ${node.updated_at}\n`;
                    output += `**Accessed:** ${node.access_count} times\n`;
                    output += `**Tags:** ${node.tags.join(", ")}\n`;
                    output += `**Revisions:** ${node.revisions.length} (v${node.revisions[node.revisions.length - 1]?.version || 1})\n\n`;
                    output += `### Content\n${node.content}\n\n`;
                    if (relatedNodes.length > 0) {
                        output += `### Related Memories\n`;
                        for (const rn of relatedNodes) {
                            output += `- **${rn.title}** (${rn.tags.join(", ")})\n`;
                        }
                    }
                    return output;
                },
            }),
            memory_stats: tool({
                description: "Get statistics about the project memory graph.",
                args: {},
                async execute() {
                    const stats = store.getStats();
                    const nodes = store.getAllNodes();
                    const edges = store.getAllEdges();
                    const tagCounts = {};
                    for (const n of nodes) {
                        for (const t of n.tags) {
                            tagCounts[t] = (tagCounts[t] || 0) + 1;
                        }
                    }
                    const topTags = Object.entries(tagCounts)
                        .sort((a, b) => b[1] - a[1])
                        .slice(0, 10);
                    const topAccessed = [...nodes]
                        .sort((a, b) => b.access_count - a.access_count)
                        .slice(0, 5);
                    let output = `# Project Memory Statistics\n\n`;
                    output += `- **Total nodes (memories):** ${stats.nodeCount}\n`;
                    output += `- **Total edges (connections):** ${stats.edgeCount}\n`;
                    output += `- **Total accesses:** ${stats.totalAccesses}\n\n`;
                    if (topTags.length > 0) {
                        output += `## Top Tags\n`;
                        for (const [tag, count] of topTags) {
                            output += `- ${tag}: ${count}\n`;
                        }
                        output += "\n";
                    }
                    if (topAccessed.length > 0) {
                        output += `## Most Accessed Memories\n`;
                        for (const n of topAccessed) {
                            output += `- "${n.title}" (${n.access_count} accesses)\n`;
                        }
                    }
                    return output;
                },
            }),
            memory_graph: tool({
                description: "Show the structure of the memory graph - nodes and their relationships.",
                args: {},
                async execute() {
                    const nodes = store.getAllNodes();
                    const edges = store.getAllEdges();
                    if (nodes.length === 0) {
                        return "Memory graph is empty. Memories will be created as you work through sessions.";
                    }
                    let output = `# Memory Graph Structure\n\n`;
                    output += `## Nodes (${nodes.length})\n\n`;
                    for (const node of nodes) {
                        const connectedEdges = edges.filter((e) => e.from === node.id || e.to === node.id);
                        output += `### ${node.title}\n`;
                        output += `- Tags: ${node.tags.join(", ")}\n`;
                        output += `- Connections: ${connectedEdges.length}\n`;
                        output += `- Source: ${node.source}\n`;
                        output += `\n`;
                    }
                    if (edges.length > 0) {
                        output += `## Edges (${edges.length})\n\n`;
                        for (const edge of edges) {
                            const fromNode = store.getNode(edge.from);
                            const toNode = store.getNode(edge.to);
                            if (fromNode && toNode) {
                                output += `- **${fromNode.title}** --[${edge.relation} (w:${edge.weight.toFixed(1)})]-> **${toNode.title}**\n`;
                            }
                        }
                    }
                    return output;
                },
            }),
            memory_history: tool({
                description: "View the full revision history of a memory node, like a Wikipedia page history. Shows every version with what changed and when.",
                args: {
                    id_or_title: tool.schema.string().describe("The ID or title of the memory node"),
                },
                async execute(args) {
                    let node = store.getNode(args.id_or_title);
                    if (!node) {
                        const match = store.getAllNodes().find((n) => n.title.toLowerCase().includes(args.id_or_title.toLowerCase()));
                        node = match ?? undefined;
                    }
                    if (!node) {
                        return `Memory not found: "${args.id_or_title}". Try memory_search to find it.`;
                    }
                    const revisions = store.getRevisions(node.id);
                    let output = `# Revision History: "${node.title}"\n`;
                    output += `**Current:** v${revisions[0]?.version || 1} | **Total revisions:** ${revisions.length}\n\n`;
                    for (const rev of revisions.reverse()) {
                        output += `---\n`;
                        output += `**v${rev.version}** — ${rev.edited_at}\n`;
                        output += `- Title: "${rev.title}"\n`;
                        output += `- Tags: ${rev.tags.join(", ")}\n`;
                        if (rev.summary) {
                            output += `- Summary: ${rev.summary}\n`;
                        }
                        const preview = rev.content.slice(0, 200);
                        output += `- Content preview: ${preview}${rev.content.length > 200 ? "..." : ""}\n\n`;
                    }
                    return output;
                },
            }),
            memory_revert: tool({
                description: "Revert a memory node to a specific past revision. Creates a new revision recording the revert so nothing is lost.",
                args: {
                    id_or_title: tool.schema.string().describe("The ID or title of the memory node"),
                    version: tool.schema.number().describe("The version number to revert to (use memory_history to see available versions)"),
                },
                async execute(args) {
                    let node = store.getNode(args.id_or_title);
                    if (!node) {
                        const match = store.getAllNodes().find((n) => n.title.toLowerCase().includes(args.id_or_title.toLowerCase()));
                        node = match ?? undefined;
                    }
                    if (!node) {
                        return `Memory not found: "${args.id_or_title}". Try memory_search to find it.`;
                    }
                    const reverted = store.revertToVersion(node.id, args.version);
                    if (!reverted) {
                        return `Version ${args.version} not found for this memory. Use memory_history to see available versions.`;
                    }
                    return `Reverted "${reverted.title}" to v${args.version}. A new revision was created recording this change.\n\n**Current content:**\n${reverted.content.slice(0, 500)}${reverted.content.length > 500 ? "..." : ""}`;
                },
            }),
            memory_edit: tool({
                description: "Manually edit a memory node — like editing a Wikipedia page. All changes are tracked in revision history so nothing is lost.",
                args: {
                    id_or_title: tool.schema.string().describe("The ID or title of the memory to edit"),
                    title: tool.schema.string().optional().describe("New title (omit to keep current)"),
                    content: tool.schema.string().optional().describe("New content (omit to keep current)"),
                    tags: tool.schema.array(tool.schema.string()).optional().describe("New tags array (omit to keep current)"),
                    summary: tool.schema.string().optional().describe("Edit summary — like a Wikipedia commit message describing what changed"),
                },
                async execute(args) {
                    let node = store.getNode(args.id_or_title);
                    if (!node) {
                        const match = store.getAllNodes().find((n) => n.title.toLowerCase().includes(args.id_or_title.toLowerCase()));
                        node = match ?? undefined;
                    }
                    if (!node) {
                        return `Memory not found: "${args.id_or_title}". Try memory_search to find it.`;
                    }
                    const updates = {};
                    if (args.title !== undefined)
                        updates.title = args.title;
                    if (args.content !== undefined)
                        updates.content = args.content;
                    if (args.tags !== undefined)
                        updates.tags = args.tags;
                    if (Object.keys(updates).length === 0) {
                        return "No changes provided. Pass at least one of: title, content, tags.";
                    }
                    const updated = store.updateNode(node.id, updates, args.summary || undefined);
                    let output = `## Edited: "${updated.title}"\n`;
                    output += `- Revision v${updated.revisions[updated.revisions.length - 1]?.version || 1} created\n`;
                    if (args.summary)
                        output += `- Summary: ${args.summary}\n`;
                    output += `\n**Updated content:**\n${updated.content.slice(0, 600)}${updated.content.length > 600 ? "..." : ""}`;
                    return output;
                },
            }),
            memory_delete: tool({
                description: "Delete a memory node from the graph. Use this to remove incorrect or low-quality memories. The node is removed permanently along with its edges.",
                args: {
                    id_or_title: tool.schema.string().describe("The ID or title of the memory to delete"),
                },
                async execute(args) {
                    let node = store.getNode(args.id_or_title);
                    if (!node) {
                        const match = store.getAllNodes().find((n) => n.title.toLowerCase().includes(args.id_or_title.toLowerCase()));
                        node = match ?? undefined;
                    }
                    if (!node) {
                        return `Memory not found: "${args.id_or_title}". Try memory_search to find it.`;
                    }
                    const title = node.title;
                    store.deleteNode(node.id);
                    return `Deleted memory: "${title}". It has been removed from the graph along with all its connections.`;
                },
            }),
            memory_wiki: tool({
                description: "Generate a browsable HTML wiki from the memory graph. Creates Wikipedia-style pages for each memory node with links, revision history, and graph visualization.",
                args: {
                    open: tool.schema.boolean().optional().describe("Whether to open the wiki in the browser after generating"),
                },
                async execute(args) {
                    const { execSync } = await import("node:child_process");
                    const { join } = await import("node:path");
                    const baseDir = join(process.env.HOME || "/tmp", ".graphmem");
                    const hash = store.getProjectHash ? store.getProjectHash() : "";
                    const projectDir = join(baseDir, hash);
                    const wikiDir = join(projectDir, "wiki");
                    const generator = new WikiGenerator(store.getFilePath(), wikiDir);
                    generator.generate();
                    const nodes = store.getAllNodes();
                    const edges = store.getAllEdges();
                    let output = `# 🧠 GraphMem Wiki Generated!\n\n`;
                    output += `- **Location:** \`${wikiDir}\`\n`;
                    output += `- **Pages:** ${nodes.length} (index + ${nodes.length} node pages + graph view)\n`;
                    output += `- **Open:** \`open ${join(wikiDir, "index.html")}\`\n\n`;
                    if (args.open !== false) {
                        try {
                            execSync(`open "${join(wikiDir, "index.html")}"`, { stdio: "ignore" });
                            output += `🌐 Wiki opened in your browser!`;
                        }
                        catch {
                            output += `Open manually: ${join(wikiDir, "index.html")}`;
                        }
                    }
                    return output;
                },
                // @ts-ignore
                memory_file_history: tool({
                    description: "Show the change history for a specific file — like git blame but for LLM edits. Shows what changed, when, why, and links to conversation context.",
                    args: {
                        path: tool.schema.string().describe("File path to show history for (partial match OK)"),
                    },
                    async execute(args) {
                        const allFiles = store.getAllChangedFiles();
                        let matchedPath = args.path;
                        const exactMatch = allFiles.find((f) => f.path === args.path);
                        if (!exactMatch) {
                            const partial = allFiles.find((f) => f.path.includes(args.path) || args.path.includes(f.path.split("/").pop() || ""));
                            if (partial)
                                matchedPath = partial.path;
                        }
                        const changes = store.getFileChanges(matchedPath);
                        if (changes.length === 0) {
                            const fileList = allFiles.length > 0
                                ? "\n\nFiles with recorded changes:\n" + allFiles.map((f) => `- \`${f.path}\` (${f.changeCount} changes)`).join("\n")
                                : "";
                            return `No change history found for "${args.path}".${fileList}`;
                        }
                        let output = `# 📁 File History: ${matchedPath}\n\n`;
                        output += `- **Total changes:** ${changes.length}\n`;
                        output += `- **First changed:** ${changes[0]?.created_at || "unknown"}\n`;
                        output += `- **Last changed:** ${changes[changes.length - 1]?.created_at || "unknown"}\n\n`;
                        output += `## Change Timeline\n\n`;
                        for (const change of changes) {
                            const meta = change.metadata;
                            output += `### ${change.title}\n`;
                            output += `- **When:** ${change.created_at}\n`;
                            output += `- **Type:** ${meta?.change_type || "edit"}\n`;
                            if (meta?.intent)
                                output += `- **Intent:** ${meta.intent}\n`;
                            if (meta?.diff_summary)
                                output += `- **Summary:** ${meta.diff_summary}\n`;
                            if (meta?.lines_added || meta?.lines_removed) {
                                output += `- **Lines:** +${meta.lines_added} / -${meta.lines_removed}\n`;
                            }
                            output += `\n${change.content.slice(0, 300)}${change.content.length > 300 ? "..." : ""}\n\n`;
                        }
                        return output;
                    },
                }),
                memory_chain: tool({
                    description: "Show the chain of thought — chronological sequence of curated memories showing how ideas evolved and connected over time.",
                    args: {
                        limit: tool.schema.number().optional().describe("Number of memories to show (default 20)"),
                    },
                    async execute(args) {
                        store.buildThoughtChain();
                        const chain = store.getThoughtChain();
                        const limit = args.limit || chain.length;
                        const displayed = chain.slice(-limit);
                        if (displayed.length === 0) {
                            return "No thought chain yet. Curated memories will form a chain as they're created.";
                        }
                        let output = `# 🔗 Chain of Thought — ${displayed.length} memories\n\n`;
                        for (let i = 0; i < displayed.length; i++) {
                            const node = displayed[i];
                            const prev = i > 0 ? displayed[i - 1] : null;
                            const next = i < displayed.length - 1 ? displayed[i + 1] : null;
                            output += `---\n\n`;
                            output += `## ${i + 1}. ${node.title}\n`;
                            output += `_${node.created_at.slice(0, 16)}_ | Tags: ${node.tags.join(", ")} | Accessed: ${node.access_count}x\n\n`;
                            output += `${node.content.slice(0, 400)}${node.content.length > 400 ? "..." : ""}\n\n`;
                            if (prev)
                                output += `⬅️ Prev: "${prev.title}"\n`;
                            if (next)
                                output += `➡️ Next: "${next.title}"\n`;
                            output += "\n";
                        }
                        return output;
                    },
                }),
                memory_changes: tool({
                    description: "Show recent file changes across all files — like a dashboard of what's been edited.",
                    args: {
                        limit: tool.schema.number().optional().describe("Number of changes to show (default 15)"),
                    },
                    async execute(args) {
                        const changes = store.getRecentChanges(args.limit || 15);
                        const files = store.getAllChangedFiles();
                        if (changes.length === 0) {
                            return "No file changes recorded yet. Changes are tracked when files are edited during sessions.";
                        }
                        let output = `# 📝 Recent File Changes\n\n`;
                        output += `- **Total tracked files:** ${files.length}\n\n`;
                        output += `## Recent Changes\n\n`;
                        for (const change of changes) {
                            const meta = change.metadata;
                            output += `**${change.title}**\n`;
                            output += `- _${change.created_at.slice(0, 16)}_ | ${meta?.change_type || "edit"}` +
                                (meta?.intent ? ` | Intent: ${meta.intent}` : "") + "\n";
                            output += `${change.content.slice(0, 150)}${change.content.length > 150 ? "..." : ""}\n\n`;
                        }
                        output += `## All Tracked Files\n\n`;
                        for (const f of files.sort((a, b) => b.lastChanged.localeCompare(a.lastChanged)).slice(0, 20)) {
                            output += `- \`${f.path}\` — ${f.changeCount} changes, last: ${f.lastChanged.slice(0, 10)}\n`;
                        }
                        return output;
                    },
                }),
            }),
        },
        "tool.execute.before": async (input, output) => {
            try {
                const injection = injector.inject(input);
                if (injection) {
                    const existingContext = output.args?.context || "";
                    output.args.context =
                        `${existingContext}\n${injection}`.trim();
                }
            }
            catch {
                // Silently fail — injection is best-effort
            }
        },
        event: async ({ event }) => {
            try {
                switch (event.type) {
                    case "message.updated":
                    case "message.part.updated": {
                        const msgEvent = event;
                        const text = msgEvent.properties?.part?.text ||
                            msgEvent.properties?.part?.content ||
                            "";
                        if (typeof text === "string" &&
                            text.length > 20 &&
                            !isGraphmemEcho(text)) {
                            writer.feed(text, `event:${event.type}`);
                            retriever.feedContext(text);
                        }
                        break;
                    }
                    case "session.compacted": {
                        const compactEvent = event;
                        const summary = compactEvent.properties?.summary ||
                            compactEvent.properties?.context ||
                            "";
                        if (typeof summary === "string" && summary.length > 20) {
                            writer.feed(summary, "session:compacted");
                            retriever.feedContext(summary);
                        }
                        break;
                    }
                    case "file.edited":
                    case "file.watcher.updated": {
                        const fileEvent = event;
                        const props = fileEvent.properties;
                        const filePath = (props?.file || props?.path || "");
                        if (typeof filePath === "string" &&
                            filePath.length > 2 &&
                            !filePath.includes("node_modules") &&
                            !filePath.includes(".git/") &&
                            !filePath.endsWith(".html") &&
                            !filePath.includes("/wiki/")) {
                            let content = "";
                            try {
                                content = readFileSync(filePath, "utf-8").slice(0, 2000);
                            }
                            catch { }
                            if (content.length < 10)
                                content = `File changed: ${filePath}`;
                            console.log(`[graphmem] ${event.type}: ${filePath} (${content.length} chars)`);
                            const lines = content.split("\n").length;
                            const node = store.createFileChange({
                                filePath,
                                changeType: "edit",
                                content,
                                intent: `File edited during session`,
                                diffSummary: `${lines} lines in ${filePath.split("/").pop() || filePath}`,
                                linesAdded: Math.floor(lines * 0.6),
                                linesRemoved: Math.floor(lines * 0.2),
                            });
                            if (node)
                                console.log(`[graphmem] File change recorded: ${node.title}`);
                            writer.feed(`File edited: ${filePath}\n${content.slice(0, 1000)}`, `file:${filePath}`);
                        }
                        break;
                    }
                    default:
                        if (event.type.startsWith("file.")) {
                            console.log(`[graphmem] Unhandled file event: ${event.type}`, JSON.stringify(event.properties).slice(0, 200));
                        }
                        break;
                }
            }
            catch {
                // Silently fail — background processes should never interrupt the main flow
            }
        },
    };
};
//# sourceMappingURL=index.js.map