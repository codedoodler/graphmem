import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { randomUUID } from "node:crypto";
export class GraphStore {
    data;
    filePath;
    dirty = false;
    saveTimeout = null;
    constructor(projectDir) {
        const baseDir = join(process.env.HOME || "/tmp", ".graphmem");
        const hash = this.hashProjectPath(projectDir);
        const projectDir_ = join(baseDir, hash);
        if (!existsSync(projectDir_)) {
            mkdirSync(projectDir_, { recursive: true });
        }
        this.filePath = join(projectDir_, "graph.json");
        this.data = this.load();
    }
    hashProjectPath(path) {
        let hash = 0;
        for (let i = 0; i < path.length; i++) {
            const char = path.charCodeAt(i);
            hash = ((hash << 5) - hash) + char;
            hash |= 0;
        }
        return Math.abs(hash).toString(16).padStart(8, "0");
    }
    load() {
        try {
            if (existsSync(this.filePath)) {
                const raw = readFileSync(this.filePath, "utf-8");
                const parsed = JSON.parse(raw);
                for (const node of Object.values(parsed.nodes)) {
                    if (!Array.isArray(node.revisions)) {
                        node.revisions = [];
                    }
                    if (!node.node_type) {
                        node.node_type = node.source === "auto-capture" ? "session_log" : "memory";
                    }
                    if (!node.metadata) {
                        node.metadata = {};
                    }
                }
                return parsed;
            }
        }
        catch { }
        return { nodes: {}, edges: {} };
    }
    scheduleSave() {
        this.dirty = true;
        if (this.saveTimeout)
            return;
        this.saveTimeout = setTimeout(() => {
            this.flush();
            this.saveTimeout = null;
        }, 1000);
    }
    flush() {
        if (!this.dirty)
            return;
        try {
            const dir = dirname(this.filePath);
            if (!existsSync(dir))
                mkdirSync(dir, { recursive: true });
            writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), "utf-8");
            this.dirty = false;
        }
        catch (err) {
            console.error("[graphmem] Failed to save graph:", err);
        }
    }
    createNode(params) {
        const now = new Date().toISOString();
        const id = randomUUID();
        const node = {
            id,
            title: params.title,
            content: params.content,
            tags: params.tags || [],
            edges: [],
            source: params.source || "manual",
            node_type: params.node_type || "memory",
            created_at: now,
            updated_at: now,
            access_count: 0,
            revisions: [{
                    version: 1,
                    title: params.title,
                    content: params.content,
                    tags: params.tags || [],
                    source: params.source || "manual",
                    edited_at: now,
                    summary: "Initial creation",
                }],
            metadata: params.metadata || {},
        };
        this.data.nodes[id] = node;
        this.scheduleSave();
        return node;
    }
    createFileChange(params) {
        const changeNum = this.getFileChangeCount(params.filePath) + 1;
        const meta = {
            file_path: params.filePath,
            change_type: params.changeType,
            intent: params.intent,
            session_id: params.sessionId,
            related_memory_id: params.relatedMemoryId,
            diff_summary: params.diffSummary,
            lines_added: params.linesAdded,
            lines_removed: params.linesRemoved,
        };
        const content = params.content ||
            params.intent ||
            `Changed ${params.filePath} (${params.changeType})` +
                (params.diffSummary ? `\n\nDiff: ${params.diffSummary}` : "");
        const node = this.createNode({
            title: `${params.filePath.split("/").pop() || params.filePath} — ${params.changeType} #${changeNum}`,
            content,
            tags: ["file-change", params.changeType, ...this.extractFileTags(params.filePath)],
            source: "file-tracker",
            node_type: "file_change",
            metadata: meta,
        });
        const fileChanges = this.getFileChanges(params.filePath);
        if (fileChanges.length > 1) {
            const prevChange = fileChanges[fileChanges.length - 2];
            this.createEdge({ from: node.id, to: prevChange.id, relation: "modifies", weight: 0.8 });
        }
        if (params.relatedMemoryId && this.data.nodes[params.relatedMemoryId]) {
            this.createEdge({ from: node.id, to: params.relatedMemoryId, relation: "decided_in", weight: 0.7 });
        }
        return node;
    }
    getFileNode(filePath) {
        const changes = this.getFileChanges(filePath);
        return changes[0];
    }
    getFileChanges(filePath) {
        return Object.values(this.data.nodes)
            .filter((n) => n.node_type === "file_change" &&
            n.metadata && n.metadata.file_path === filePath)
            .sort((a, b) => a.created_at.localeCompare(b.created_at));
    }
    getFileChangeCount(filePath) {
        return this.getFileChanges(filePath).length;
    }
    getAllChangedFiles() {
        const fileMap = new Map();
        for (const node of Object.values(this.data.nodes)) {
            if (node.node_type === "file_change" && node.metadata) {
                const fp = node.metadata.file_path;
                if (fp) {
                    const existing = fileMap.get(fp) || { count: 0, last: node.created_at };
                    fileMap.set(fp, { count: existing.count + 1, last: node.created_at > existing.last ? node.created_at : existing.last });
                }
            }
        }
        return [...fileMap.entries()].map(([path, v]) => ({ path, changeCount: v.count, lastChanged: v.last }));
    }
    getRecentChanges(limit = 20) {
        return Object.values(this.data.nodes)
            .filter((n) => n.node_type === "file_change")
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .slice(0, limit);
    }
    buildThoughtChain() {
        const curated = Object.values(this.data.nodes)
            .filter((n) => n.node_type === "memory")
            .sort((a, b) => a.created_at.localeCompare(b.created_at));
        for (let i = 1; i < curated.length; i++) {
            const prev = curated[i - 1];
            const curr = curated[i];
            const exists = Object.values(this.data.edges).some((e) => e.from === curr.id && e.to === prev.id && e.relation === "preceded_by");
            if (!exists) {
                this.createEdge({
                    from: curr.id,
                    to: prev.id,
                    relation: "preceded_by",
                    weight: 0.6,
                });
            }
        }
    }
    getThoughtChain() {
        return Object.values(this.data.nodes)
            .filter((n) => n.node_type === "memory")
            .sort((a, b) => a.created_at.localeCompare(b.created_at));
    }
    getNode(id) {
        return this.data.nodes[id];
    }
    updateNode(id, updates, summary) {
        const node = this.data.nodes[id];
        if (!node)
            return undefined;
        const hasContentChange = updates.content !== undefined && updates.content !== node.content;
        const hasTitleChange = updates.title !== undefined && updates.title !== node.title;
        const hasTagsChange = updates.tags !== undefined && JSON.stringify(updates.tags) !== JSON.stringify(node.tags);
        if (hasContentChange || hasTitleChange || hasTagsChange) {
            const nextVersion = (node.revisions[node.revisions.length - 1]?.version || 0) + 1;
            const now = new Date().toISOString();
            node.revisions.push({
                version: nextVersion,
                title: node.title,
                content: node.content,
                tags: [...node.tags],
                source: node.source,
                edited_at: now,
                summary: summary || `Updated ${Object.keys(updates).join(", ")}`,
            });
        }
        Object.assign(node, updates, { updated_at: new Date().toISOString() });
        this.scheduleSave();
        return node;
    }
    deleteNode(id) {
        const edgesToRemove = Object.values(this.data.edges)
            .filter((e) => e.from === id || e.to === id)
            .map((e) => e.id);
        for (const eid of edgesToRemove) {
            delete this.data.edges[eid];
        }
        if (!this.data.nodes[id])
            return false;
        delete this.data.nodes[id];
        this.scheduleSave();
        return true;
    }
    createEdge(params) {
        if (!this.data.nodes[params.from] || !this.data.nodes[params.to])
            return null;
        const existingEdge = Object.values(this.data.edges).find((e) => e.from === params.from && e.to === params.to && e.relation === (params.relation || "related_to"));
        if (existingEdge) {
            existingEdge.weight = Math.min(1, existingEdge.weight + 0.1);
            this.scheduleSave();
            return existingEdge;
        }
        const edge = {
            id: randomUUID(),
            from: params.from,
            to: params.to,
            relation: params.relation || "related_to",
            weight: params.weight || 0.5,
            created_at: new Date().toISOString(),
        };
        this.data.edges[edge.id] = edge;
        this.data.nodes[params.from].edges.push(edge.id);
        this.data.nodes[params.to].edges.push(edge.id);
        this.scheduleSave();
        return edge;
    }
    getAllNodes() {
        return Object.values(this.data.nodes);
    }
    getAllEdges() {
        return Object.values(this.data.edges);
    }
    search(query, limit = 5) {
        const queryTerms = query.toLowerCase().split(/\s+/).filter(Boolean);
        if (queryTerms.length === 0)
            return [];
        const results = [];
        for (const node of Object.values(this.data.nodes)) {
            const searchText = `${node.title} ${node.content} ${node.tags.join(" ")}`.toLowerCase();
            let score = 0;
            const matchedVia = [];
            for (const term of queryTerms) {
                const titleMatches = (node.title.toLowerCase().match(new RegExp(term, "g")) || []).length;
                const tagMatches = node.tags.filter((t) => t.includes(term)).length;
                const contentMatches = (searchText.match(new RegExp(term, "g")) || []).length;
                if (titleMatches > 0) {
                    score += titleMatches * 3.0;
                    matchedVia.push(`title:${term}`);
                }
                if (tagMatches > 0) {
                    score += tagMatches * 2.0;
                    matchedVia.push(`tag:${term}`);
                }
                if (contentMatches > 0) {
                    score += contentMatches * 0.5;
                    matchedVia.push(`content:${term}`);
                }
            }
            score += node.access_count * 0.01;
            if (score > 0) {
                results.push({ node, score, matched_via: [...new Set(matchedVia)] });
            }
        }
        results.sort((a, b) => b.score - a.score);
        const top = results.slice(0, limit);
        for (const r of top) {
            r.node.access_count++;
        }
        this.scheduleSave();
        return results;
    }
    getRelatedNodes(nodeId, depth = 2) {
        const visited = new Set([nodeId]);
        const related = [];
        const queue = [{ id: nodeId, d: 0 }];
        while (queue.length > 0) {
            const current = queue.shift();
            if (current.d >= depth)
                continue;
            const connectedEdges = Object.values(this.data.edges).filter((e) => e.from === current.id || e.to === current.id);
            for (const edge of connectedEdges) {
                const neighborId = edge.from === current.id ? edge.to : edge.from;
                if (!visited.has(neighborId)) {
                    visited.add(neighborId);
                    const neighbor = this.data.nodes[neighborId];
                    if (neighbor) {
                        related.push(neighbor);
                        queue.push({ id: neighborId, d: current.d + 1 });
                    }
                }
            }
        }
        return related;
    }
    getRevisions(nodeId) {
        const node = this.data.nodes[nodeId];
        if (!node)
            return undefined;
        return [...node.revisions].reverse();
    }
    revertToVersion(nodeId, version) {
        const node = this.data.nodes[nodeId];
        if (!node)
            return undefined;
        const target = node.revisions.find((r) => r.version === version);
        if (!target)
            return undefined;
        const now = new Date().toISOString();
        node.revisions.push({
            version: (node.revisions[node.revisions.length - 1]?.version || 0) + 1,
            title: node.title,
            content: node.content,
            tags: [...node.tags],
            source: "revert",
            edited_at: now,
            summary: `Reverted to v${version}`,
        });
        node.title = target.title;
        node.content = target.content;
        node.tags = [...target.tags];
        node.updated_at = now;
        this.scheduleSave();
        return node;
    }
    getStats() {
        const nodes = Object.values(this.data.nodes);
        return {
            nodeCount: nodes.length,
            edgeCount: Object.keys(this.data.edges).length,
            totalAccesses: nodes.reduce((sum, n) => sum + n.access_count, 0),
        };
    }
    getFilePath() {
        return this.filePath;
    }
    getProjectHash() {
        const parts = this.filePath.split("/");
        return parts[parts.length - 2] || "";
    }
    shutdown() {
        if (this.saveTimeout) {
            clearTimeout(this.saveTimeout);
            this.saveTimeout = null;
        }
        this.flush();
    }
    extractFileTags(filePath) {
        const ext = filePath.split(".").pop()?.toLowerCase() || "";
        const fileTags = [];
        const extMap = {
            ts: "typescript", js: "javascript", jsx: "react", tsx: "react",
            py: "python", rs: "rust", go: "golang", java: "java",
            css: "css", html: "html", json: "json", md: "markdown",
            yaml: "config", yml: "config", toml: "config",
            sql: "database", sh: "shell",
        };
        if (extMap[ext])
            fileTags.push(extMap[ext]);
        if (filePath.includes("test") || filePath.includes("spec") || filePath.includes("__tests__"))
            fileTags.push("test");
        if (filePath.includes("src/"))
            fileTags.push("source");
        if (filePath.includes("lib/") || filePath.includes("dist/"))
            fileTags.push("library");
        if (filePath.includes("config"))
            fileTags.push("config");
        return fileTags;
    }
}
//# sourceMappingURL=graph-store.js.map