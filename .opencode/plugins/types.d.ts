export interface Revision {
    version: number;
    title: string;
    content: string;
    tags: string[];
    source: string;
    edited_at: string;
    summary?: string;
}
export type NodeType = "memory" | "session_log" | "file_change" | "decision" | "fact";
export interface MemoryNode {
    id: string;
    title: string;
    content: string;
    tags: string[];
    edges: string[];
    source: string;
    node_type: NodeType;
    created_at: string;
    updated_at: string;
    access_count: number;
    revisions: Revision[];
    metadata?: Record<string, unknown>;
}
export interface FileChangeMetadata {
    file_path: string;
    change_type: "create" | "edit" | "delete";
    diff_summary?: string;
    intent?: string;
    session_id?: string;
    related_memory_id?: string;
    lines_added?: number;
    lines_removed?: number;
}
export interface MemoryEdge {
    id: string;
    from: string;
    to: string;
    relation: string;
    weight: number;
    created_at: string;
}
export type EdgeRelation = "related_to" | "extracted_from" | "preceded_by" | "followed_by" | "caused" | "evidence_for" | "challenged_by" | "alternative_to" | "part_of" | "modifies" | "edited_in" | "decided_in" | "observed_in";
export interface GraphData {
    nodes: Record<string, MemoryNode>;
    edges: Record<string, MemoryEdge>;
}
export interface SearchResult {
    node: MemoryNode;
    score: number;
    matched_via: string[];
}
export interface RetrievalCache {
    query: string;
    results: SearchResult[];
    timestamp: number;
}
//# sourceMappingURL=types.d.ts.map