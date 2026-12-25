import * as jsonc from 'jsonc-parser';
import { CompletionItem, CompletionItemKind, InsertTextFormat } from 'vscode-languageserver-types';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { flatten, Profile, ProfileFormat } from './profile';
import { semanticTerms } from './semanticTerms';

const VALUES: Record<string, string[]> = {
    type: ['semantic', 'safe', 'unsafe', 'idempotent'],
    format: ['text', 'html', 'asciidoc', 'markdown'],
    contentType: ['text/plain', 'text/html', 'text/asciidoc', 'text/markdown']
};
const DESCRIPTOR = ['id', 'href', 'type', 'rt', 'title', 'tag', 'rel', 'def', 'name'];
const XML_ATTRIBUTES: Record<string, string[]> = {
    alps: ['version'],
    descriptor: DESCRIPTOR,
    doc: ['href', 'format', 'contentType', 'tag'],
    link: ['rel', 'href', 'title', 'tag'],
    ext: ['id', 'href', 'value', 'tag']
};
const XML_CHILDREN: Record<string, string[]> = {
    alps: ['title', 'doc', 'descriptor', 'link', 'ext'],
    descriptor: ['doc', 'descriptor', 'link', 'ext']
};
const JSON_KEYS: Record<string, string[]> = {
    '': ['$schema', 'alps'],
    alps: ['title', 'version', 'doc', 'descriptor', 'link', 'ext'],
    descriptor: [...DESCRIPTOR, 'doc', 'descriptor', 'link', 'ext'],
    doc: ['value', 'href', 'format', 'contentType'],
    link: ['rel', 'href', 'title'],
    ext: ['id', 'href', 'value']
};
const JSON_VALUES: Record<string, string> = {
    alps: '{$0}', doc: '{"value": "$1"}', descriptor: '[\n  {$0}\n]', link: '[\n  {$0}\n]', ext: '[\n  {$0}\n]'
};
const SUGGEST = { title: 'Suggest', command: 'editor.action.triggerSuggest' };

export function complete(
    document: TextDocument, format: ProfileFormat, profile: Profile, offset: number
): CompletionItem[] {
    const text = document.getText();
    return format === 'json' ? completeJson(document, text, profile, offset) : completeXml(document, text, profile, offset);
}

interface Candidate {
    value: string;
    kind: CompletionItemKind;
    detail?: string;
}

/** What an attribute of an element or object can hold. */
function valuesOf(owner: string, attribute: string, profile: Profile): Candidate[] {
    if (owner === 'descriptor' && (attribute === 'href' || attribute === 'rt')) {
        const seen = new Set<string>();
        return flatten(profile.descriptors)
            // A transition leads to a state, never to another transition
            .filter(node => attribute === 'href' || node.type === 'semantic')
            .filter(node => node.id && !seen.has(node.id) && seen.add(node.id))
            .map(node => ({
                value: `#${node.id}`,
                kind: CompletionItemKind.Reference,
                detail: [node.type, node.title].filter(Boolean).join(' - ')
            }));
    }
    if (owner === 'descriptor' && attribute === 'id') {
        return semanticTerms.map(value => ({ value, kind: CompletionItemKind.Text, detail: 'schema.org' }));
    }
    const applies = attribute === 'type' ? owner === 'descriptor' : owner === 'doc';
    return applies ? (VALUES[attribute] ?? []).map(value => ({ value, kind: CompletionItemKind.EnumMember })) : [];
}

function item(
    document: TextDocument, start: number, end: number, label: string, newText: string,
    kind: CompletionItemKind, extra: Partial<CompletionItem> = {}
): CompletionItem {
    const range = { start: document.positionAt(start), end: document.positionAt(end) };
    return { label, kind, textEdit: { range, newText }, ...extra };
}

const snippet = { insertTextFormat: InsertTextFormat.Snippet };

function completeXml(document: TextDocument, text: string, profile: Profile, offset: number): CompletionItem[] {
    const before = text.slice(0, offset).replace(/<!--[\s\S]*?(-->|$)/g, comment => ' '.repeat(comment.length));
    const tag = /<(\/?)([\w:.-]*)((?:[^<>"']|"[^"]*"|'[^']*')*(?:"[^"]*|'[^']*)?)$/.exec(before);
    if (!tag) {
        return [];
    }
    const [, closing, name, attributes] = tag;

    if (!attributes) {
        const parents = openElements(before.slice(0, tag.index));
        const parent = parents[parents.length - 1];
        const start = offset - name.length;
        if (closing) {
            return parent
                ? [item(document, start, offset, parent, text[offset] === '>' ? parent : `${parent}>`, CompletionItemKind.Property)]
                : [];
        }
        const names = parent ? XML_CHILDREN[parent] ?? [] : ['alps'];
        return names.map(child => {
            const isLeaf = child === 'descriptor' || child === 'link' || child === 'ext';
            return item(document, start, offset, child, isLeaf ? `${child} ` : `${child}>$1</${child}>`,
                CompletionItemKind.Property, isLeaf ? { command: SUGGEST } : snippet);
        });
    }
    if (closing) {
        return [];
    }

    const value = /\s([\w:.-]+)\s*=\s*(?:"([^"]*)|'([^']*))$/.exec(attributes);
    if (value) {
        const typed = value[2] ?? value[3];
        // Replace the whole value, also the part after the cursor
        const rest = (value[2] !== undefined ? /^[^"<\r\n]*(?=")/ : /^[^'<\r\n]*(?=')/).exec(text.slice(offset))?.[0] ?? '';
        // After ` name=` the quote opens the next attribute: this value is not closed yet
        const end = /\s[\w:.-]+\s*=\s*$/.test(rest) ? offset : offset + rest.length;
        return valuesOf(name, value[1], profile).map(({ value: label, kind, detail }) =>
            item(document, offset - typed.length, end, label, escapeXml(label), kind, { detail, filterText: escapeXml(label) }));
    }
    const key = /\s([\w:.-]*)$/.exec(attributes);
    if (!key) {
        return [];
    }
    const used = new Set(Array.from(attributes.matchAll(/([\w:.-]+)\s*=/g), match => match[1]));
    return (XML_ATTRIBUTES[name] ?? []).filter(attribute => !used.has(attribute)).map(attribute =>
        item(document, offset - key[1].length, offset, attribute, `${attribute}="$1"`, CompletionItemKind.Property,
            { ...snippet, command: SUGGEST }));
}

function escapeXml(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** Names of the elements still open at the end of the text. */
function openElements(text: string): string[] {
    const open: string[] = [];
    for (const match of text.matchAll(/<(\/?)([\w:.-]+)(?:[^<>"']|"[^"]*"|'[^']*')*>/g)) {
        if (match[1]) {
            open.pop();
        } else if (!match[0].endsWith('/>')) {
            open.push(match[2]);
        }
    }
    return open;
}

function completeJson(document: TextDocument, text: string, profile: Profile, offset: number): CompletionItem[] {
    const { path, previousNode, isAtPropertyKey } = jsonc.getLocation(text, offset);
    const inString = previousNode?.type === 'string' || (isAtPropertyKey && previousNode !== undefined);
    // A key may be typed without its quotes
    const bare = isAtPropertyKey ? /[\w$]*$/.exec(text.slice(0, offset))![0].length : 0;
    const start = inString ? previousNode!.offset : offset - bare;
    // A string that is not closed yet runs on over whatever follows the cursor
    const isClosed = inString && /^"(?:[^"\\]|\\.)*"$/.test(text.substr(previousNode!.offset, previousNode!.length));
    const end = isClosed ? previousNode!.offset + previousNode!.length : offset;
    const container = path.slice(0, -1);
    const owner = String([...container].reverse().find(segment => typeof segment === 'string') ?? '');

    if (isAtPropertyKey) {
        const hasValue = /^\s*:/.test(text.slice(end));
        const root = jsonc.parseTree(text);
        const object = root && jsonc.findNodeAtLocation(root, container);
        const current = path[path.length - 1];
        const used = new Set((object?.children ?? []).map(property => property.children?.[0].value));
        return (JSON_KEYS[owner] ?? []).filter(key => key === current || !used.has(key)).map(key =>
            item(document, start, end, key,
                (hasValue ? `"${key}"` : `"${key}": ${JSON_VALUES[key] ?? '"$1"'}`).replace('$schema', '\\$schema'),
                CompletionItemKind.Property,
                { ...snippet, filterText: `"${key}"`, command: hasValue || JSON_VALUES[key] ? undefined : SUGGEST }));
    }
    const key = path[path.length - 1];
    if (typeof key !== 'string') {
        return [];
    }
    return valuesOf(owner, key, profile).map(({ value, kind, detail }) =>
        item(document, start, end, value, JSON.stringify(value), kind, { detail, filterText: JSON.stringify(value) }));
}
