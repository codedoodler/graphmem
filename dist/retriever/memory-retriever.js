export class MemoryRetriever {
    store;
    cache = null;
    currentQuery = "";
    queryBuffer = [];
    running = false;
    loopHandle = null;
    CACHE_TTL_MS = 30000;
    SCAN_INTERVAL_MS = 5000;
    onResult = null;
    constructor(store) {
        this.store = store;
    }
    onResults(callback) {
        this.onResult = callback;
    }
    start() {
        if (this.running)
            return;
        this.running = true;
        this.runLoop();
    }
    stop() {
        this.running = false;
        if (this.loopHandle) {
            clearTimeout(this.loopHandle);
            this.loopHandle = null;
        }
    }
    feedContext(text) {
        if (!text || text.trim().length < 5)
            return;
        const cleaned = text
            .replace(/```[\s\S]*?```/g, "")
            .replace(/`[^`]+`/g, "")
            .trim();
        if (cleaned.length < 10)
            return;
        this.queryBuffer.push(cleaned.slice(0, 500));
        if (this.queryBuffer.length > 20) {
            this.queryBuffer = this.queryBuffer.slice(-10);
        }
        this.currentQuery = this.queryBuffer.join(" ").slice(0, 1000);
    }
    getCache() {
        if (!this.cache)
            return null;
        const age = Date.now() - this.cache.timestamp;
        if (age > this.CACHE_TTL_MS)
            return null;
        return this.cache.results;
    }
    forceSearch(query) {
        const directResults = this.store.search(query, 5);
        const expanded = [];
        for (const r of directResults) {
            expanded.push(r);
            const related = this.store.getRelatedNodes(r.node.id, 1);
            for (const rn of related) {
                if (!expanded.find((e) => e.node.id === rn.id)) {
                    expanded.push({
                        node: rn,
                        score: r.score * 0.4,
                        matched_via: [`related_to:${r.node.title}`],
                    });
                }
            }
        }
        expanded.sort((a, b) => b.score - a.score);
        this.cache = {
            query,
            results: expanded.slice(0, 8),
            timestamp: Date.now(),
        };
        if (this.onResult && this.cache.results.length > 0) {
            try {
                this.onResult(this.cache.results);
            }
            catch { }
        }
        return this.cache.results;
    }
    clearCache() {
        this.cache = null;
    }
    async runLoop() {
        while (this.running) {
            await this.sleep(this.SCAN_INTERVAL_MS);
            if (!this.running)
                break;
            if (this.currentQuery.length < 10)
                continue;
            const lastCacheAge = this.cache ? Date.now() - this.cache.timestamp : Infinity;
            if (lastCacheAge > this.CACHE_TTL_MS || !this.cache || this.isQueryDifferent()) {
                try {
                    this.forceSearch(this.currentQuery);
                }
                catch (err) {
                    console.error("[graphmem] Retriever loop error:", err);
                }
            }
        }
    }
    isQueryDifferent() {
        if (!this.cache)
            return true;
        const prevTerms = new Set(this.cache.query.toLowerCase().split(/\s+/));
        const currTerms = new Set(this.currentQuery.toLowerCase().split(/\s+/));
        let overlap = 0;
        for (const t of currTerms) {
            if (prevTerms.has(t))
                overlap++;
        }
        const similarity = overlap / Math.max(prevTerms.size, 1);
        return similarity < 0.6;
    }
    sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }
}
//# sourceMappingURL=memory-retriever.js.map