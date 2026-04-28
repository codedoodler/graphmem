import type { MemoryNode, MemoryEdge, SearchResult, Revision, NodeType } from "../types.js";
export declare class GraphStore {
    private data;
    private filePath;
    private dirty;
    private saveTimeout;
    constructor(projectDir: string);
    private hashProjectPath;
    private load;
    private scheduleSave;
    flush(): void;
    createNode(params: {
        title: string;
        content: string;
        tags?: string[];
        source?: string;
        node_type?: NodeType;
        metadata?: Record<string, unknown>;
    }): MemoryNode;
    createFileChange(params: {
        filePath: string;
        changeType: "create" | "edit" | "delete";
        content?: string;
        intent?: string;
        sessionId?: string;
        relatedMemoryId?: string;
        diffSummary?: string;
        linesAdded?: number;
        linesRemoved?: number;
    }): MemoryNode | null;
    getFileNode(filePath: string): MemoryNode | undefined;
    getFileChanges(filePath: string): MemoryNode[];
    getFileChangeCount(filePath: string): number;
    getAllChangedFiles(): Array<{
        path: string;
        changeCount: number;
        lastChanged: string;
    }>;
    getRecentChanges(limit?: number): MemoryNode[];
    buildThoughtChain(): void;
    getThoughtChain(): MemoryNode[];
    getNode(id: string): MemoryNode | undefined;
    updateNode(id: string, updates: Partial<Pick<MemoryNode, "content" | "tags" | "title">>, summary?: string): MemoryNode | undefined;
    deleteNode(id: string): boolean;
    createEdge(params: {
        from: string;
        to: string;
        relation?: string;
        weight?: number;
    }): MemoryEdge | null;
    getAllNodes(): MemoryNode[];
    getAllEdges(): MemoryEdge[];
    search(query: string, limit?: number): SearchResult[];
    getRelatedNodes(nodeId: string, depth?: number): MemoryNode[];
    getRevisions(nodeId: string): Revision[] | undefined;
    revertToVersion(nodeId: string, version: number): MemoryNode | undefined;
    getStats(): {
        nodeCount: number;
        edgeCount: number;
        totalAccesses: number;
    };
    getFilePath(): string;
    getProjectHash(): string;
    shutdown(): void;
    private extractFileTags;
}
//# sourceMappingURL=graph-store.d.ts.map