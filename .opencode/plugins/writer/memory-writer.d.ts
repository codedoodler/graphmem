import type { GraphStore } from "../store/graph-store.js";
export declare class MemoryWriter {
    private store;
    private pending;
    private processing;
    private flushInterval;
    private callLLM;
    private lastExtractedAt;
    private readonly MIN_EXTRACT_INTERVAL_MS;
    constructor(store: GraphStore, llmFn: (prompt: string) => Promise<string>);
    start(): void;
    stop(): void;
    feed(text: string, source: string): void;
    private isSelfReferential;
    private isWorthExtracting;
    private processPending;
    private llmExtractAndWrite;
    private sleep;
}
//# sourceMappingURL=memory-writer.d.ts.map