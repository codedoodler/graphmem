export declare class WikiGenerator {
    private data;
    private outputDir;
    private staticDir;
    private allSlugs;
    constructor(graphJsonPath: string, outputDir: string, staticDir?: string);
    generate(): void;
    private getAllTags;
    private writeTagIndex;
    private writeFileHistoryIndex;
    private writeChainPage;
    private groupFilesByPath;
    private writeIndex;
    private writeNodePage;
    private writeGraphPage;
    private copyStaticFile;
    private nodeTypeLabel;
    private nodeCard;
    private formatContent;
    private cleanContent;
    private tagSlug;
    private slug;
    private escapeHtml;
    private wrapHtml;
}
//# sourceMappingURL=wiki-generator.d.ts.map