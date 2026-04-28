import type { GraphStore } from "../store/graph-store.js";
import type { SearchResult } from "../types.js";
export declare class MemoryRetriever {
    private store;
    private cache;
    private currentQuery;
    private queryBuffer;
    private running;
    private loopHandle;
    private readonly CACHE_TTL_MS;
    private readonly SCAN_INTERVAL_MS;
    private onResult;
    constructor(store: GraphStore);
    onResults(callback: (results: SearchResult[]) => void): void;
    start(): void;
    stop(): void;
    feedContext(text: string): void;
    getCache(): SearchResult[] | null;
    forceSearch(query: string): SearchResult[];
    clearCache(): void;
    private runLoop;
    private isQueryDifferent;
    private sleep;
}
//# sourceMappingURL=memory-retriever.d.ts.map