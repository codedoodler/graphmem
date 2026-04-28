import type { SearchResult } from "../types.js"
import type { MemoryRetriever } from "../retriever/memory-retriever.js"

export class ContextInjector {
  private retriever: MemoryRetriever
  private lastInjected: string[] = []
  private readonly MAX_INJECTION_LENGTH = 800
  private readonly INJECTION_COOLDOWN_MS = 20000
  private lastInjectTime: number = 0
  private enabled: boolean = true

  constructor(retriever: MemoryRetriever) {
    this.retriever = retriever
  }

  enable(): void { this.enabled = true }
  disable(): void { this.enabled = false }

  inject(currentToolInput: { tool: string; args?: Record<string, unknown> }): string | null {
    if (!this.enabled) return null
    
    const now = Date.now()
    if (now - this.lastInjectTime < this.INJECTION_COOLDOWN_MS) return null
    
    const cache = this.retriever.getCache()
    if (!cache || cache.length === 0) return null
    
    const freshResults = cache.filter(
      (r) => !this.lastInjected.includes(r.node.id)
    )
    
    if (freshResults.length === 0) return null
    
    const topResult = freshResults[0]
    
    let injection = `[graphmem] Related memory: "${topResult.node.title}"\n`
    injection += `${topResult.node.content.slice(0, this.MAX_INJECTION_LENGTH)}`
    
    if (topResult.node.content.length > this.MAX_INJECTION_LENGTH) {
      injection += "..."
    }
    
    if (topResult.matched_via.length > 0) {
      injection += `\n(matched via: ${topResult.matched_via.slice(0, 3).join(", ")})`
    }
    
    this.lastInjected.push(topResult.node.id)
    if (this.lastInjected.length > 10) {
      this.lastInjected = this.lastInjected.slice(-5)
    }
    
    this.lastInjectTime = now
    
    console.log(`[graphmem] Injected memory: ${topResult.node.title} (score: ${topResult.score.toFixed(2)})`)
    
    return injection
  }

  formatForContext(results: SearchResult[]): string {
    if (results.length === 0) return ""
    
    let output = "\n## Project Memory (graphmem)\n\n"
    output += "The following relevant memories from previous sessions are available:\n\n"
    
    for (const r of results.slice(0, 5)) {
      output += `### ${r.node.title}\n`
      output += `${r.node.content.slice(0, 300)}`
      if (r.node.content.length > 300) output += "..."
      output += `\n*(tags: ${r.node.tags.join(", ")}, relevance: ${r.score.toFixed(2)})*\n\n`
    }
    
    return output
  }

  reset(): void {
    this.lastInjected = []
    this.lastInjectTime = 0
  }
}
