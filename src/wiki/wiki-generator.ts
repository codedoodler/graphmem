import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs"
import { join } from "node:path"
import type { GraphData, MemoryNode, MemoryEdge, FileChangeMetadata } from "../types.js"

export class WikiGenerator {
  private data: GraphData
  private outputDir: string
  private staticDir: string
  private allSlugs: Map<string, string> = new Map()

  constructor(graphJsonPath: string, outputDir: string, staticDir?: string) {
    const raw = readFileSync(graphJsonPath, "utf-8")
    this.data = JSON.parse(raw)
    this.outputDir = outputDir
    this.staticDir = staticDir || join(process.cwd(), "static")

    for (const node of Object.values(this.data.nodes)) {
      this.allSlugs.set(node.id, this.slug(node.title))
      this.allSlugs.set(node.title.toLowerCase(), this.slug(node.title))
    }
  }

  generate(): void {
    if (!existsSync(this.outputDir)) {
      mkdirSync(this.outputDir, { recursive: true })
    }

    this.writeIndex()
    this.writeTagIndex()
    this.writeGraphPage()
    this.writeFileHistoryIndex()
    this.writeChainPage()

    for (const node of Object.values(this.data.nodes)) {
      this.writeNodePage(node)
    }
  }

  private getAllTags(): Map<string, MemoryNode[]> {
    const tagMap = new Map<string, MemoryNode[]>()
    for (const node of Object.values(this.data.nodes)) {
      for (const tag of node.tags) {
        const list = tagMap.get(tag) || []
        list.push(node)
        tagMap.set(tag, list)
      }
    }
    return tagMap
  }

  private writeTagIndex(): void {
    const tagMap = this.getAllTags()
    const sortedTags = [...tagMap.entries()].sort((a, b) => b[1].length - a[1].length)

    const html = this.wrapHtml(`
<nav class="breadcrumb"><a href="index.html">🏠 Home</a> / <span>🏷️ Tags</span></nav>
<h1>🏷️ Tag Index</h1>
<p class="subtitle">${sortedTags.length} tags across ${Object.keys(this.data.nodes).length} memories</p>

<div class="tag-cloud">
  ${sortedTags.map(([tag, nodes]) => `
    <a href="index.html#tag-${this.tagSlug(tag)}" class="tag-pill" style="font-size: ${Math.max(0.75, Math.min(1.5, 0.7 + nodes.length * 0.08))}em">
      ${this.escapeHtml(tag)} <span class="tag-count">${nodes.length}</span>
    </a>
  `).join("\n")}
</div>

<section>
  <h2>All Tags</h2>
  <table class="edge-table">
    <thead><tr><th>Tag</th><th>Memories</th></tr></thead>
    <tbody>
      ${sortedTags.map(([tag, nodes]) => `
        <tr><td><span class="tag">${this.escapeHtml(tag)}</span></td>
        <td>${nodes.map((n) => `<a href="${this.slug(n.title)}.html">${this.escapeHtml(n.title)}</a>`).join(", ")}</td></tr>
      `).join("\n")}
    </tbody>
  </table>
</section>
`, true)
    writeFileSync(join(this.outputDir, "tags.html"), html)
  }

  private writeFileHistoryIndex(): void {
    const fileChanges = Object.values(this.data.nodes).filter(
      (n) => n.node_type === "file_change"
    )
    const files = this.groupFilesByPath(fileChanges)

    const html = this.wrapHtml(`
<nav class="breadcrumb"><a href="index.html">🏠 Home</a> / <span>📁 File History</span></nav>
<h1>📁 File Change History</h1>
<p class="subtitle">${files.size} files tracked, ${fileChanges.length} total changes</p>

<div class="stats-bar">
  <div class="stat"><strong>${files.size}</strong><span>Files</span></div>
  <div class="stat"><strong>${fileChanges.length}</strong><span>Total Changes</span></div>
</div>

<section><h2>📂 Files</h2><div class="card-grid">
  ${[...files.entries()].sort((a, b) => b[1].length - a[1].length).map(([path, changes]) => `
    <a href="#${this.slug(path)}" class="card file-card">
      <h3><code>${this.escapeHtml(path.split("/").pop() || path)}</code></h3>
      <p class="card-preview">${changes.length} changes — last: ${changes[changes.length - 1]?.created_at.slice(0, 10) || "?"}</p>
      <div class="card-footer">
        <span class="tags-mini">${changes[0]?.tags.filter(t => t !== "file-change").slice(0, 3).map(t => `<span>${this.escapeHtml(t)}</span>`).join(" ") || ""}</span>
        <span class="access-count">${changes.length} edits</span>
      </div>
    </a>
  `).join("\n")}
</div></section>

${[...files.entries()].sort((a, b) => b[1].length - a[1].length).map(([path, changes]) => `
<section id="${this.slug(path)}"><h2><code>${this.escapeHtml(path)}</code></h2>
<div class="timeline">
${changes.map(c => { const meta = c.metadata as unknown as FileChangeMetadata | undefined; return `
<div class="timeline-item ${(meta?.change_type || "edit")}">
  <div class="timeline-marker"></div>
  <div class="timeline-content">
    <h4>${this.escapeHtml(c.title)}</h4>
    <div class="timeline-meta">
      <span>${c.created_at.slice(0, 16)}</span>
      <span class="tag">${(meta?.change_type || "edit").toUpperCase()}</span>
      ${meta?.intent ? `<span class="intent">${this.escapeHtml(meta.intent)}</span>` : ""}
      ${meta?.lines_added ? `<span>+${meta.lines_added} / -${meta.lines_removed}</span>` : ""}
    </div>
    <p>${this.escapeHtml(c.content.slice(0, 250))}${c.content.length > 250 ? "..." : ""}</p>
    <a href="${this.slug(c.title)}.html" class="tiny-link">View full →</a>
  </div>
</div>`}).join("\n")}
</div></section>
`).join("\n")}
`, true)

    writeFileSync(join(this.outputDir, "files.html"), html)
  }

  private writeChainPage(): void {
    const chain = Object.values(this.data.nodes)
      .filter((n) => n.node_type === "memory")
      .sort((a, b) => a.created_at.localeCompare(b.created_at))

    if (chain.length === 0) return

    const html = this.wrapHtml(`
<nav class="breadcrumb"><a href="index.html">🏠 Home</a> / <span>🔗 Chain of Thought</span></nav>
<h1>🔗 Chain of Thought</h1>
<p class="subtitle">${chain.length} memories in chronological order — how ideas evolved</p>

<div class="thought-chain">
  ${chain.map((node, i) => `
  <div class="chain-node">
    <div class="chain-number">${i + 1}</div>
    <div class="chain-content">
      <h3><a href="${this.slug(node.title)}.html">${this.escapeHtml(node.title)}</a></h3>
      <div class="chain-meta">
        <time>${node.created_at.slice(0, 16)}</time>
        <span class="tags-mini">${node.tags.slice(0, 4).map(t => `<span>${this.escapeHtml(t)}</span>`).join(" ")}</span>
        <span class="access-count">${node.access_count} views</span>
      </div>
      <p>${this.escapeHtml(node.content.slice(0, 200))}${node.content.length > 200 ? "..." : ""}</p>
    </div>
    ${i < chain.length - 1 ? '<div class="chain-arrow">↓</div>' : ""}
  </div>`).join("\n")}
</div>
`, true)

    writeFileSync(join(this.outputDir, "chain.html"), html)
  }

  private groupFilesByPath(changes: MemoryNode[]): Map<string, MemoryNode[]> {
    const map = new Map<string, MemoryNode[]>()
    for (const c of changes) {
      if (c.metadata) {
        const fp = (c.metadata as unknown as FileChangeMetadata).file_path
        if (fp) { const list = map.get(fp) || []; list.push(c); map.set(fp, list) }
      }
    }
    return map
  }

  private writeIndex(): void {
    const nodes = Object.values(this.data.nodes)
    const curated = nodes.filter((n) => n.node_type === "memory")
    const sessionLogs = nodes.filter((n) => n.node_type === "session_log")
    const fileChanges = nodes.filter((n) => n.node_type === "file_change")
    const tagMap = this.getAllTags()
    const sortedTags = [...tagMap.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 15)

    const html = this.wrapHtml(`
<div class="hero"><h1>🧠 GraphMem Wiki</h1>
<p class="subtitle">Project memory graph — ${curated.length} memories, ${sessionLogs.length} sessions, ${fileChanges.length} file changes</p></div>

<div class="stats-bar">
  <div class="stat"><strong>${curated.length}</strong><span>Memories</span></div>
  <div class="stat"><strong>${sessionLogs.length}</strong><span>Sessions</span></div>
  <div class="stat"><strong>${fileChanges.length}</strong><span>File Changes</span></div>
  <div class="stat"><strong>${Object.keys(this.data.edges).length}</strong><span>Connections</span></div>
</div>

<nav class="sub-nav">
  <a href="tags.html">🏷️ Tags</a>
  <a href="graph.html">🕸️ Graph</a>
  <a href="files.html">📁 Files</a>
  <a href="chain.html">🔗 Thought Chain</a>
</nav>

${sortedTags.length > 0 ? `<section><h2>🏷️ Top Tags</h2><div class="tag-cloud">
  ${sortedTags.map(([tag, nodes]) => `<a href="#tag-${this.tagSlug(tag)}" class="tag-pill">${this.escapeHtml(tag)} <span class="tag-count">${nodes.length}</span></a>`).join("\n")}
</div></section>` : ""}

${curated.length > 0 ? `<section id="wiki-pages"><h2>📝 Memories</h2><div class="card-grid">${curated.map((n) => this.nodeCard(n)).join("\n")}</div></section>` : ""}

${fileChanges.length > 0 ? `<section id="file-changes"><h2>📁 Recent File Changes</h2><div class="card-grid logs">${fileChanges.slice(-12).reverse().map((n) => this.nodeCard(n)).join("\n")}</div></section>` : ""}
`)
    writeFileSync(join(this.outputDir, "index.html"), html)
  }

  private writeNodePage(node: MemoryNode): void {
    const edges = Object.values(this.data.edges).filter((e) => e.from === node.id || e.to === node.id)
    const relatedNodes: Array<{ node: MemoryNode; edge: MemoryEdge; direction: "out" | "in" }> = []
    for (const edge of edges) {
      const otherId = edge.from === node.id ? edge.to : edge.from
      const otherNode = this.data.nodes[otherId]
      if (otherNode) relatedNodes.push({ node: otherNode, edge, direction: edge.from === node.id ? "out" : "in" })
    }
    const revisions = [...node.revisions].reverse()
    const isFileChange = node.node_type === "file_change"
    const meta = isFileChange ? (node.metadata as unknown as FileChangeMetadata | undefined) : undefined

    const html = this.wrapHtml(`
<nav class="breadcrumb">
  <a href="index.html">🏠 Home</a> / <a href="tags.html">🏷️ Tags</a> / <a href="graph.html">🕸️ Graph</a>
  ${isFileChange ? '<a href="files.html">📁 Files</a> /' : ''}
  <a href="chain.html">🔗 Chain</a> / <span>${this.escapeHtml(node.title)}</span>
</nav>

<article class="node-page ${isFileChange ? "file-change-page" : ""}">
  <header class="node-header">
    <div class="node-type-badge ${node.node_type}">${this.nodeTypeLabel(node.node_type)}</div>
    <h1>${this.escapeHtml(node.title)}</h1>
    <div class="meta-tags">${node.tags.map((t) => `<a href="tags.html#tag-${this.tagSlug(t)}" class="tag">${this.escapeHtml(t)}</a>`).join("")}</div>
  </header>

  <div class="node-meta">
    <div class="meta-row">
      <span><strong>Source:</strong> ${this.escapeHtml(node.source)}</span>
      <span><strong>Created:</strong> ${node.created_at.slice(0, 10)}</span>
      <span><strong>Accessed:</strong> ${node.access_count} times</span>
      <span><strong>Revisions:</strong> ${node.revisions.length}</span>
    </div>
    ${isFileChange && meta ? `<div class="meta-row file-meta">
      ${meta.file_path ? `<span><strong>File:</strong> <code>${this.escapeHtml(meta.file_path)}</code></span>` : ""}
      ${meta.change_type ? `<span><strong>Type:</strong> ${meta.change_type}</span>` : ""}
      ${meta.intent ? `<span><strong>Intent:</strong> ${this.escapeHtml(meta.intent)}</span>` : ""}
      ${meta.lines_added ? `<span><strong>Lines:</strong> +${meta.lines_added} / -${meta.lines_removed}</span>` : ""}
    </div>` : ""}
  </div>

  <div class="node-content">${this.formatContent(node.content)}</div>

  ${relatedNodes.length > 0 ? `<section class="related"><h2>🔗 Related (${relatedNodes.length})</h2><div class="related-list">
    ${relatedNodes.map(({ node: rn, edge, direction }) => `<a href="${this.slug(rn.title)}.html" class="related-item">
      <span class="relation-dir">${direction === "out" ? "→" : "←"}</span>
      <span class="relation-label">${this.escapeHtml(edge.relation)}</span>
      <strong>${this.escapeHtml(rn.title)}</strong>
      <span class="type-badge mini ${rn.node_type}">${this.nodeTypeLabel(rn.node_type)}</span>
    </a>`).join("\n")}
  </div></section>` : ""}

  ${revisions.length > 1 ? `<section class="revisions"><h2>📜 History (${revisions.length})</h2><div class="revision-list">
    ${revisions.map((r, i) => `<details ${i === 0 ? "open" : ""}>
      <summary><span class="rev-version">v${r.version}</span> <span class="rev-date">${r.edited_at.slice(0, 10)}</span>
      ${r.summary ? `<span class="rev-summary">${this.escapeHtml(r.summary)}</span>` : ""}</summary>
      <div class="rev-text">${this.formatContent(r.content)}</div>
    </details>`).join("\n")}
  </div></section>` : ""}
</article>
`)

    writeFileSync(join(this.outputDir, `${this.slug(node.title)}.html`), html)
  }

  private writeGraphPage(): void {
    const allNodes = Object.values(this.data.nodes)
    const allEdges = Object.values(this.data.edges)
    const memories = allNodes.filter((n) => n.node_type === "memory").sort((a, b) => b.access_count - a.access_count)
    
    if (memories.length === 0) {
      writeFileSync(join(this.outputDir, "graph.html"), this.wrapHtml(`<nav class="breadcrumb"><a href="index.html">🏠 Home</a> / <span>🕸️ Graph</span></nav><h1>🕸️ Memory Graph</h1><p>No curated memories yet. The graph will populate as you work.</p>`, true))
      return
    }

    const startNode = memories[0]
    const allMemIds = new Set(memories.map((m) => m.id))
    const memEdges = allEdges.filter((e) => allMemIds.has(e.from) && allMemIds.has(e.to))

    const graphDataJson = JSON.stringify({
      nodes: memories.map(n => ({ id: n.id, title: n.title, tags: n.tags, access: n.access_count, slug: this.slug(n.title), created: n.created_at.slice(0, 10), content: this.cleanContent(n.content).slice(0, 300) })),
      edges: memEdges.map(e => ({ source: e.from, target: e.to, relation: e.relation })),
      startId: startNode.id
    }).replace(/<\/script/gi, "<\\/script")

    const html = this.wrapHtml(`
<nav class="breadcrumb"><a href="index.html">🏠 Home</a> / <a href="chain.html">🔗 Chain</a> / <span>🕸️ Explore</span></nav>

<div class="explore-header">
  <div>
    <h1>🕸️ Memory Explorer</h1>
    <p class="subtitle">${memories.length} concepts connected by ${memEdges.length} relationships</p>
  </div>
</div>

<div class="explore-layout">
  <div>
    <div style="display:flex;gap:8px;margin-bottom:12px">
      <input id="node-search" type="text" placeholder="🔍 Search memories..." style="flex:1;padding:8px 14px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);color:var(--text);font-size:.9em;outline:none">
      <div id="search-results" style="display:none;position:absolute;z-index:100;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius);max-width:400px;max-height:300px;overflow-y:auto;margin-top:40px"></div>
    </div>
    <div id="cy" class="cy-container"></div>
  </div>
  <aside id="detail-panel" class="detail-panel"><div id="panel-content"><div class="panel-placeholder">Loading...</div></div></aside>
</div>

<script id="graph-data" type="application/json">${graphDataJson}</script>
<script src="cytoscape.min.js"></script>
<script src="graph-impl.js"></script>
`, true)

    writeFileSync(join(this.outputDir, "graph.html"), html)
    this.copyStaticFile(this.staticDir, "cytoscape.min.js")
    this.copyStaticFile(this.staticDir, "graph-impl.js")
  }

  private copyStaticFile(dir: string, file: string): void {
    try {
      const src = join(dir, file)
      if (existsSync(src)) writeFileSync(join(this.outputDir, file), readFileSync(src))
    } catch {}
  }

  private nodeTypeLabel(type: string): string {
    return { memory: "💡 Memory", session_log: "📋 Session", file_change: "📁 Edit", decision: "⚖️ Decision", fact: "📌 Fact" }[type] || type
  }

  private nodeCard(n: MemoryNode): string {
    const dimClass = n.node_type === "session_log" ? "log-card" : n.node_type === "file_change" ? "file-card" : ""
    return `<a href="${this.slug(n.title)}.html" class="card ${dimClass}">
      <div class="card-type-badge ${n.node_type}">${this.nodeTypeLabel(n.node_type)}</div>
      <h3>${this.escapeHtml(n.title)}</h3>
      <p class="card-preview">${this.escapeHtml(this.cleanContent(n.content).slice(0, 150))}${n.content.length > 150 ? "..." : ""}</p>
      <div class="card-footer"><span class="tags-mini">${n.tags.slice(0, 4).map(t => `<span>${this.escapeHtml(t)}</span>`).join(" ")}</span>
      <span class="access-count">${n.access_count} views</span></div></a>`
  }

  private formatContent(content: string): string {
    let cleaned = this.cleanContent(content)
    let html = this.escapeHtml(cleaned)
    html = html.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    html = html.replace(/`(.*?)`/g, "<code>$1</code>")
    html = html.replace(/^### (.*$)/gm, "<h4>$1</h4>").replace(/^## (.*$)/gm, "<h3>$1</h3>")
    html = html.replace(/^\d+\. (.*$)/gm, "<li>$1</li>").replace(/^- (.*$)/gm, "<li>$1</li>")
    html = html.replace(/\n\n/g, "</p><p>"); html = "<p>" + html + "</p>"
    html = html.replace(/<p><(h[34]|li)/g, "<$1").replace(/<\/(h[34]|li)><\/p>/g, "</$1>")
    return html
  }

  private cleanContent(content: string): string {
    return content.replace(/\[graphmem\][^\n]*\n?/g, "").replace(/\(matched via:[^\)]*\)\s*$/gm, "")
      .replace(/^\s*related_to\s*→\s*.+$/gim, "").replace(/^\s*extracted_from\s*→\s*.+$/gim, "").replace(/\n{3,}/g, "\n\n").trim()
  }

  private tagSlug(tag: string): string { return tag.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") }
  private slug(title: string): string { return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) }
  private escapeHtml(str: string): string { return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;") }

  private wrapHtml(body: string, wide = false): string {
    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>GraphMem Wiki</title>
<style>:root{--bg:#0d1117;--surface:#161b22;--border:#30363d;--text:#c9d1d9;--text-muted:#8b949e;--accent:#58a6ff;--accent-dim:rgba(88,166,255,.15);--green:#3fb950;--orange:#d29922;--purple:#bc8cff;--radius:8px}*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;background:var(--bg);color:var(--text);line-height:1.6;max-width:${wide?"1100":"960"}px;margin:0 auto;padding:20px}
a{color:var(--accent);text-decoration:none;transition:color .15s}a:hover{text-decoration:underline;color:#79c0ff}
.hero{text-align:center;padding:40px 20px}.hero h1{font-size:2.5em;background:linear-gradient(135deg,var(--accent),var(--purple));-webkit-background-clip:text;-webkit-text-fill-color:transparent}.subtitle{color:var(--text-muted);margin-top:8px}
.stats-bar{display:flex;gap:1px;background:var(--border);border-radius:var(--radius);overflow:hidden;margin:30px 0}.stat{flex:1;background:var(--surface);padding:20px;text-align:center}.stat strong{display:block;font-size:1.8em;color:var(--accent)}.stat span{font-size:.85em;color:var(--text-muted)}
.sub-nav{display:flex;gap:10px;justify-content:center;margin:20px 0;flex-wrap:wrap}.sub-nav a{padding:8px 16px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);font-size:.9em;transition:all .15s}.sub-nav a:hover{border-color:var(--accent);text-decoration:none;transform:translateY(-1px)}
section{margin:30px 0}section h2{margin-bottom:15px;color:var(--text);font-size:1.3em}
.card-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}
.card{display:block;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:16px;transition:all .2s;position:relative}.card:hover{border-color:var(--accent);text-decoration:none;transform:translateY(-2px);box-shadow:0 4px 12px rgba(0,0,0,.3)}
.card h3{font-size:1em;margin-bottom:6px;color:var(--text);line-height:1.3;padding-right:80px}.card-preview{font-size:.85em;color:var(--text-muted);margin-bottom:10px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.card-footer{display:flex;justify-content:space-between;align-items:center}
.log-card{opacity:.65}.file-card{opacity:.8;border-left:3px solid var(--green)}
.card-type-badge{position:absolute;top:12px;right:12px;font-size:.7em;padding:2px 8px;border-radius:10px;background:var(--accent-dim);color:var(--accent)}
.tag{display:inline-block;background:var(--accent-dim);color:var(--accent);padding:2px 8px;border-radius:12px;font-size:.78em;margin:2px;transition:background .15s}.tag:hover{background:rgba(88,166,255,.28);text-decoration:none}
.tag-cloud{display:flex;flex-wrap:wrap;gap:8px;padding:15px 0}
.tag-pill{display:inline-flex;align-items:center;gap:4px;background:var(--surface);border:1px solid var(--border);padding:5px 14px;border-radius:20px;font-size:.85em;transition:all .15s}.tag-pill:hover{border-color:var(--accent);background:var(--accent-dim);text-decoration:none;transform:translateY(-1px)}
.tag-count{background:var(--accent);color:#000;font-size:.72em;padding:1px 7px;border-radius:10px;font-weight:bold}
.tags-mini{font-size:.75em;color:var(--text-muted)}.tags-mini span{background:var(--surface);padding:1px 5px;border-radius:4px;margin-right:3px;white-space:nowrap}.access-count{font-size:.78em;color:var(--text-muted)}
.breadcrumb{padding:15px 0;color:var(--text-muted);font-size:.9em}.breadcrumb a{color:var(--accent)}.breadcrumb span{color:var(--text-muted)}
.node-page{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:30px;position:relative}.file-change-page{border-left:3px solid var(--green)}
.node-type-badge{display:inline-block;font-size:.78em;padding:3px 10px;border-radius:12px;margin-bottom:8px;font-weight:500}
.node-type-badge.memory{background:rgba(49,130,206,.2);color:#58a6ff}.node-type-badge.session_log{background:rgba(113,128,150,.2);color:#8b949e}.node-type-badge.file_change{background:rgba(56,161,105,.2);color:#3fb950}
.type-badge.mini{font-size:.7em;padding:1px 6px;border-radius:8px}
.node-header h1{font-size:1.6em;margin-bottom:10px;line-height:1.3;padding-right:120px}.meta-tags{margin:10px 0;display:flex;flex-wrap:wrap;gap:4px}
.node-meta{background:rgba(0,0,0,.2);border-radius:var(--radius);padding:12px 16px;margin:15px 0}.meta-row{display:flex;gap:20px;flex-wrap:wrap;font-size:.88em;color:var(--text-muted)}.file-meta code{background:var(--accent-dim);color:var(--accent);padding:1px 5px;border-radius:4px}.file-meta .intent{color:var(--green);font-style:italic}
.node-content{margin:25px 0;font-size:.95em;line-height:1.8}.node-content h3{color:var(--accent);margin:20px 0 8px;font-size:1.15em}.node-content h4{color:var(--text);margin:15px 0 6px;font-size:1em}.node-content code{background:rgba(88,166,255,.12);color:var(--accent);padding:2px 6px;border-radius:4px;font-size:.9em}.node-content strong{color:#fff}.node-content li{margin-left:18px;margin-bottom:4px}.node-content p{margin-bottom:10px}
.related-list{display:flex;flex-direction:column;gap:6px}.related-item{display:flex;align-items:center;gap:10px;padding:10px 14px;background:rgba(0,0,0,.2);border-radius:6px;font-size:.9em}.related-item:hover{background:var(--accent-dim);text-decoration:none}.relation-dir{color:var(--green);font-weight:bold;width:24px;text-align:center;font-size:1.1em}.relation-label{color:var(--orange);font-size:.82em;min-width:100px;white-space:nowrap}
.revision-list{display:flex;flex-direction:column;gap:8px}.revision-list details{background:rgba(0,0,0,.2);border-radius:6px;overflow:hidden}.revision-list summary{padding:12px 16px;cursor:pointer;font-size:.9em;display:flex;gap:12px;align-items:center;list-style:none}.revision-list summary::-webkit-details-marker{display:none}.revision-list summary:hover{background:rgba(255,255,255,.03)}
.rev-version{background:var(--accent);color:#000;padding:1px 8px;border-radius:10px;font-weight:bold;font-size:.82em}.rev-date{color:var(--text-muted)}.rev-summary{color:var(--green);font-style:italic}.rev-text{padding:14px 16px;border-top:1px solid var(--border);font-size:.87em;color:var(--text-muted);max-height:350px;overflow-y:auto;white-space:pre-wrap;line-height:1.6}
.graph-controls{display:flex;gap:8px;justify-content:center;margin:20px 0;flex-wrap:wrap;align-items:center}.ctrl-btn{padding:8px 18px;background:var(--surface);border:1px solid var(--border);border-radius:20px;color:var(--text-muted);cursor:pointer;font-size:.88em;transition:all .15s}.ctrl-btn:hover{border-color:var(--accent);color:var(--accent)}.ctrl-btn.active{background:var(--accent);color:#000;border-color:var(--accent);font-weight:600}
.zoom-hint{font-size:.78em;color:var(--text-muted);margin-left:auto;padding-left:16px}
.cy-container{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);width:100%;height:650px;display:block}
.legend{display:flex;gap:20px;justify-content:center;margin:12px 0;flex-wrap:wrap;font-size:.82em;color:var(--text-muted)}.legend-item{display:flex;align-items:center;gap:6px}
.dot{width:12px;height:12px;border-radius:50%;display:inline-block}.line{width:24px;height:3px;border-radius:2px;display:inline-block}
.timeline{position:relative;padding-left:30px;margin-top:15px}.timeline::before{content:"";position:absolute;left:8px;top:0;bottom:0;width:2px;background:var(--border)}
.timeline-item{position:relative;margin-bottom:20px}.timeline-marker{position:absolute;left:-26px;top:4px;width:12px;height:12px;border-radius:50%;background:var(--accent);border:2px solid var(--bg)}.timeline-item.edit .timeline-marker{background:var(--green)}.timeline-item.create .timeline-marker{background:var(--accent)}.timeline-item.delete .timeline-marker{background:#f85149}
.timeline-content{background:rgba(0,0,0,.2);border-radius:6px;padding:14px 18px}.timeline-content h4{font-size:.95em;margin-bottom:6px;color:var(--text)}.timeline-meta{display:flex;gap:12px;font-size:.8em;color:var(--text-muted);margin-bottom:8px;flex-wrap:wrap}.timeline-meta .intent{color:var(--green);font-style:italic}.timeline-content p{font-size:.87em;color:var(--text-muted);margin:0}.tiny-link{font-size:.82em;color:var(--accent)}
.thought-chain{margin-top:25px}.chain-node{display:flex;gap:16px;margin-bottom:8px}.chain-number{width:36px;height:36px;background:var(--accent-dim);color:var(--accent);border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:bold;font-size:.9em;flex-shrink:0}
.chain-content{flex:1;background:rgba(0,0,0,.15);border-radius:6px;padding:14px 18px}.chain-content h3{font-size:1em;margin-bottom:4px}.chain-content h3 a{color:var(--text)}.chain-content h3 a:hover{color:var(--accent)}.chain-meta{display:flex;gap:12px;font-size:.8em;color:var(--text-muted);margin:6px 0}.chain-content p{font-size:.87em;color:var(--text-muted);margin:0}.chain-arrow{text-align:center;color:var(--accent);font-size:1.4em;line-height:1;padding:4px 0}
table{width:100%;border-collapse:collapse;font-size:.9em}th,td{padding:10px 14px;text-align:left;border-bottom:1px solid var(--border)}th{color:var(--text-muted);font-weight:normal;font-size:.85em;text-transform:uppercase;letter-spacing:.5px}tr:hover{background:rgba(255,255,255,.02)}td code{background:var(--accent-dim);padding:2px 6px;border-radius:4px}
.explore-header{margin-bottom:16px}.explore-layout{display:grid;grid-template-columns:1fr 320px;gap:16px;align-items:start}.explore-layout .cy-container{height:680px}.detail-panel{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:20px;position:sticky;top:20px;max-height:680px;overflow-y:auto}
.panel-node h3{font-size:1.05em;margin-bottom:8px}.panel-node h3 a{color:var(--text)}.panel-node h3 a:hover{color:var(--accent)}.panel-tags{margin-bottom:10px;display:flex;flex-wrap:wrap;gap:4px}.panel-preview{font-size:.85em;color:var(--text-muted);line-height:1.5;margin-bottom:12px;white-space:pre-wrap;word-break:break-word}.panel-meta{display:flex;gap:14px;font-size:.8em;color:var(--text-muted);margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)}
.panel-section{margin-top:12px}.panel-section h4{font-size:.82em;color:var(--text-muted);margin-bottom:6px;text-transform:uppercase;letter-spacing:.3px}.panel-section a{display:inline-block;padding:3px 8px;margin:2px 4px 2px 0;background:rgba(255,255,255,.04);border-radius:4px;font-size:.84em;color:var(--accent);transition:background .15s}.panel-section a:hover{background:var(--accent-dim);text-decoration:none}.panel-section small{color:var(--text-muted);font-size:.72em}
.search-result{display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid var(--border);color:var(--text);font-size:.88em}.search-result:hover{background:var(--accent-dim);text-decoration:none}.search-result span{color:var(--text-muted);font-size:.78em}
</style></head><body>${body}</body></html>`
  }
}
