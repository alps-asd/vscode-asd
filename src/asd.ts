import type { LabelMode } from '@alps-asd/app-state-diagram/generator/dot-generator.js';

export type { LabelMode };
export type ExportFormat = 'html' | 'svg' | 'mermaid' | 'dot';

export const EXPORT_EXTENSIONS: Record<ExportFormat, string> = { html: 'html', svg: 'svg', mermaid: 'mmd', dot: 'dot' };

// The generators are loaded on first use: activation should not wait for them.

/** The page `asd <profile>` writes. Relative references are read from `basePath`. */
export async function generateHtml(content: string, basePath: string, label: LabelMode = 'id'): Promise<string> {
    const { generateHtmlDocument } = await import('@alps-asd/app-state-diagram/generator/html-document.js');
    return generateHtmlDocument(content, basePath, { label, enable3d: true });
}

/** What `asd -f <format> <profile>` writes. */
export async function generate(
    content: string, basePath: string, format: ExportFormat, label: LabelMode = 'id'
): Promise<string> {
    if (format === 'html') {
        return generateHtml(content, basePath, label);
    }
    const { parseAlpsAuto } = await import('@alps-asd/app-state-diagram/parser/alps-parser.js');
    const { FileResolver } = await import('@alps-asd/app-state-diagram/resolver/file-resolver.js');
    const profile = await new FileResolver(basePath).resolve(parseAlpsAuto(content));
    if (format === 'mermaid') {
        const { generateMermaid } = await import('@alps-asd/app-state-diagram/generator/mermaid-generator.js');
        return generateMermaid(profile);
    }
    const { generateDot } = await import('@alps-asd/app-state-diagram/generator/dot-generator.js');
    const dot = generateDot(profile, label);
    if (format === 'dot') {
        return dot;
    }
    const { dotToSvgHighQuality } = await import('@alps-asd/app-state-diagram/generator/svg-generator.js');
    return dotToSvgHighQuality(dot);
}
