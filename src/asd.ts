import type { LabelMode } from '@alps-asd/app-state-diagram/generator/dot-generator.js';
import type { AlpsDocument } from '@alps-asd/app-state-diagram/parser/alps-parser.js';

export type { LabelMode };
export type ExportFormat = 'html' | 'svg' | 'mermaid' | 'dot';

export const EXPORT_EXTENSIONS: Record<ExportFormat, string> = { html: 'html', svg: 'svg', mermaid: 'mmd', dot: 'dot' };

// The generators are loaded on first use: activation should not wait for them.

/** The page `asd <profile>` writes. Relative references are read from `basePath`. */
export async function generateHtml(content: string, basePath: string, label: LabelMode = 'id'): Promise<string> {
    // The steps of asd's generateHtmlDocument(), but on a profile made safe by resolve()
    const { inlineExternalDocs } = await import('@alps-asd/app-state-diagram/resolver/doc-inliner.js');
    const { generateDot } = await import('@alps-asd/app-state-diagram/generator/dot-generator.js');
    const { dotToSvg } = await import('@alps-asd/app-state-diagram/generator/svg-generator.js');
    const { loadFlowDocs } = await import('@alps-asd/app-state-diagram/generator/flow-vocabulary.js');
    const { generateHtml: generatePage } = await import('@alps-asd/app-state-diagram/generator/html-generator.js');
    const source = inlineExternalDocs(content, basePath).content;
    const profile = await resolve(source, basePath);
    const svg = await dotToSvg(generateDot(profile, label));
    return generatePage(profile, svg, source, undefined, true, loadFlowDocs(profile, basePath));
}

/** Parses a profile and loads the descriptors it refers to in other files. */
async function resolve(content: string, basePath: string): Promise<AlpsDocument> {
    const { parseAlpsAuto, walkDescriptors } = await import('@alps-asd/app-state-diagram/parser/alps-parser.js');
    const { FileResolver } = await import('@alps-asd/app-state-diagram/resolver/file-resolver.js');
    const resolved = await new FileResolver(basePath).resolve(parseAlpsAuto(content));
    // A "__proto__" key would let values in as inherited properties, unseen by the check below
    const profile: AlpsDocument = JSON.parse(JSON.stringify(resolved), (key, value) => key === '__proto__' ? undefined : value);
    // asd 2.6 writes the type into its page unescaped: without this, a profile could run scripts there
    walkDescriptors(profile.alps?.descriptor ?? [], descriptor => {
        if (descriptor.type !== undefined && !/^\w+$/.test(String(descriptor.type))) {
            delete descriptor.type;
        }
    });
    return profile;
}

/** What `asd -f <format> <profile>` writes. */
export async function generate(
    content: string, basePath: string, format: ExportFormat, label: LabelMode = 'id'
): Promise<string> {
    if (format === 'html') {
        return generateHtml(content, basePath, label);
    }
    const profile = await resolve(content, basePath);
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
