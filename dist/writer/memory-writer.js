export class MemoryWriter {
    store;
    pending = [];
    processing = false;
    flushInterval = null;
    callLLM;
    lastExtractedAt = 0;
    MIN_EXTRACT_INTERVAL_MS = 120000;
    constructor(store, llmFn) {
        this.store = store;
        this.callLLM = llmFn;
    }
    start() {
        this.flushInterval = setInterval(() => {
            this.processPending();
        }, 60000);
    }
    stop() {
        if (this.flushInterval) {
            clearInterval(this.flushInterval);
            this.flushInterval = null;
        }
        this.processPending();
    }
    feed(text, source) {
        if (!text || text.trim().length < 30)
            return;
        if (this.isSelfReferential(text))
            return;
        const existing = this.pending.findIndex((p) => p.source === source && p.text === text);
        if (existing >= 0)
            return;
        this.pending.push({
            text: text.slice(0, 3000),
            source,
            timestamp: Date.now(),
        });
        if (this.pending.length > 20) {
            this.pending = this.pending.slice(-10);
        }
    }
    isSelfReferential(text) {
        const lower = text.toLowerCase();
        const firstLine = text.split("\n")[0].trim();
        const selfMarkers = [
            "[graphmem]",
            "project memory statistics",
            "project memory graph",
            "memory graph structure",
            "revision history:",
            "graphmem wiki generated",
            "deleted memory:",
            "total nodes (memories)",
            "top tags",
            "most accessed memories",
            "found .* relevant memories",
        ];
        if (firstLine.startsWith("# ") && selfMarkers.some(m => lower.includes(m))) {
            return true;
        }
        if (lower.includes("memory_stats") ||
            lower.includes("memory_graph") ||
            lower.includes("memory_search") ||
            lower.includes("memory_read") ||
            lower.includes("memory_history") ||
            lower.includes("memory_revert") ||
            lower.includes("memory_edit") ||
            lower.includes("memory_delete") ||
            lower.includes("memory_wiki")) {
            const toolCallDensity = (lower.match(/memory_\w+/g) || []).length;
            if (toolCallDensity >= 2 || lower.includes("related memory")) {
                return true;
            }
        }
        return false;
    }
    isWorthExtracting(text) {
        const lower = text.toLowerCase();
        if (text.length < 100)
            return false;
        if ((lower.match(/\[graphmem\]/g) || []).length > 2)
            return false;
        const toolOutputMarkers = ['syntaxerror', 'build succeeded', 'deployed to', 'generated. files:', 'opened', 'wiki generated'];
        if (toolOutputMarkers.some(m => lower.includes(m)) && text.length < 500)
            return false;
        return true;
    }
    async processPending() {
        if (this.processing || this.pending.length === 0)
            return;
        const now = Date.now();
        if (now - this.lastExtractedAt < this.MIN_EXTRACT_INTERVAL_MS)
            return;
        this.processing = true;
        try {
            const batch = this.pending.splice(0, 5);
            const combinedText = batch
                .map((b) => `[${b.source}]\n${b.text}`)
                .join("\n\n---\n\n");
            const timestamp = new Date().toISOString();
            const sessionLogTitle = `Session Log — ${timestamp.slice(0, 10)} ${timestamp.slice(11, 16)}`;
            this.store.createNode({
                title: sessionLogTitle,
                content: combinedText,
                tags: ["session-log", "raw-history", ...new Set(batch.map((b) => b.source))],
                source: "auto-capture",
            });
            console.log(`[graphmem] Captured session log: "${sessionLogTitle}" (${batch.length} items)`);
            if (!this.isWorthExtracting(combinedText)) {
                console.log(`[graphmem] Skipped extraction — low-value content`);
                this.lastExtractedAt = Date.now();
                return;
            }
            await this.llmExtractAndWrite(combinedText, sessionLogTitle);
            this.lastExtractedAt = Date.now();
        }
        catch (err) {
            console.error("[graphmem] Writer error:", err);
        }
        finally {
            this.processing = false;
        }
    }
    async llmExtractAndWrite(rawText, sourceLogTitle) {
        const existingNodes = this.store.getAllNodes();
        const existingSummary = existingNodes
            .slice(0, 8)
            .map((n) => `- "${n.title}" | tags: ${n.tags.join(", ")}`)
            .join("\n");
        const prompt = `You are a Wikipedia-style memory editor for a software project. A raw session log has already been captured. Your job is to extract CURATED insights from it — decisions, patterns, gotchas, architecture choices, debugging findings.

## Existing memories in the graph:
${existingSummary || "(empty — this is the first extraction)"}

## Source session log: "${sourceLogTitle}"

## Session content to analyze:
${rawText}

## Instructions:
1. Extract anything a future developer would find useful — debugging journeys ARE valuable (they show what was tried and what failed).
2. Output exactly ONE JSON object (no markdown, no explanation, just raw JSON):
{
  "action": "create_or_update",
  "title": "short descriptive title like a wiki page",
  "content": "clear well-written summary of what was learned/decided/discovered, written as if explaining to a future developer",
  "tags": ["tag1", "tag2", ...],
  "related_to": ["title of existing memory this connects to", ...],
  "match_existing": "exact title of existing memory to update, or null if creating new",
  "summary_of_change": "one-line description of what changed if updating, or why this was created"
}

Rules:
- Debugging sessions, explorations, and conversations about how things work are ALL worth capturing.
- Capture the journey, not just the outcome — knowing what was tried helps avoid repeating mistakes.
- Write content that stands alone and makes sense months from now.
- If you found nothing worth extracting into a curated memory, output: {"action": "skip", "reason": "brief reason"}
- Output ONLY valid JSON, nothing else.`;
        let response;
        try {
            response = await this.callLLM(prompt);
        }
        catch (err) {
            console.error("[graphmem] LLM call failed:", err);
            return;
        }
        const jsonMatch = response.match(/\{[\s\S]*\}/);
        if (!jsonMatch) {
            console.log("[graphmem] No valid JSON in LLM response, skipping");
            return;
        }
        let parsed;
        try {
            parsed = JSON.parse(jsonMatch[0]);
        }
        catch {
            console.log("[graphmem] Failed to parse LLM JSON, skipping");
            return;
        }
        const result = parsed;
        if (!result || result.action === "skip") {
            return;
        }
        if (!result.title || !result.content) {
            console.log("[graphmem] LLM returned incomplete memory, skipping");
            return;
        }
        const duplicate = existingNodes.find((n) => n.title.toLowerCase() === result.title.toLowerCase());
        let node;
        if (duplicate) {
            node = this.store.updateNode(duplicate.id, {
                content: result.content,
                tags: [...new Set([...duplicate.tags, ...(result.tags || [])])],
            }, result.summary_of_change || "Merged from new extraction");
            console.log(`[graphmem] Merged into existing memory: "${node.title}"`);
        }
        else if (result.match_existing) {
            const existing = existingNodes.find((n) => n.title.toLowerCase() === result.match_existing.toLowerCase() ||
                n.title.toLowerCase().includes(result.match_existing.toLowerCase()) ||
                result.match_existing.toLowerCase().includes(n.title.toLowerCase()));
            if (existing) {
                node = this.store.updateNode(existing.id, {
                    content: result.content,
                    tags: result.tags || [],
                    title: result.title,
                }, result.summary_of_change);
                console.log(`[graphmem] Updated memory: "${node.title}"`);
            }
            else {
                node = this.store.createNode({
                    title: result.title,
                    content: result.content,
                    tags: result.tags || [],
                    source: "llm-editor",
                });
                console.log(`[graphmem] Created memory (no match found for "${result.match_existing}"): "${node.title}"`);
            }
        }
        else {
            node = this.store.createNode({
                title: result.title,
                content: result.content,
                tags: result.tags || [],
                source: "llm-editor",
            });
            console.log(`[graphmem] Created new memory: "${node.title}"`);
        }
        if (result.related_to && result.related_to.length > 0) {
            for (const relTitle of result.related_to) {
                const target = existingNodes.find((n) => n.id !== node.id &&
                    (n.title.toLowerCase() === relTitle.toLowerCase() ||
                        n.title.toLowerCase().includes(relTitle.toLowerCase()) ||
                        relTitle.toLowerCase().includes(n.title.toLowerCase())));
                if (target) {
                    this.store.createEdge({
                        from: node.id,
                        to: target.id,
                        relation: "related_to",
                    });
                }
            }
        }
        const sourceLog = existingNodes.find((n) => n.title === sourceLogTitle);
        if (sourceLog && sourceLog.id !== node.id) {
            this.store.createEdge({
                from: node.id,
                to: sourceLog.id,
                relation: "extracted_from",
            });
        }
    }
    sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }
}
//# sourceMappingURL=memory-writer.js.map