import type { SearchResult } from "../types.js";
import type { MemoryRetriever } from "../retriever/memory-retriever.js";
export declare class ContextInjector {
    private retriever;
    private lastInjected;
    private readonly MAX_INJECTION_LENGTH;
    private readonly INJECTION_COOLDOWN_MS;
    private lastInjectTime;
    private enabled;
    constructor(retriever: MemoryRetriever);
    enable(): void;
    disable(): void;
    inject(currentToolInput: {
        tool: string;
        args?: Record<string, unknown>;
    }): string | null;
    formatForContext(results: SearchResult[]): string;
    reset(): void;
}
//# sourceMappingURL=context-injector.d.ts.map