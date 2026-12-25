import * as jsonc from 'jsonc-parser';
import * as sax from 'sax';

export type ProfileFormat = 'json' | 'xml';

/** Offsets into the document text. */
export interface Span {
    start: number;
    end: number;
}

export interface DescriptorNode {
    /** Position in the profile, in the notation of the asd validator: `alps.descriptor[0].descriptor[1]` */
    path: string;
    id?: string;
    type: string;
    title?: string;
    href?: string;
    rt?: string;
    /** The opening tag (XML) or the whole object (JSON) */
    head: Span;
    /** The whole element or object */
    span: Span;
    /** Spans of the attribute values, without quotes */
    values: Record<string, Span>;
    children: DescriptorNode[];
}

export interface SyntaxProblem extends Span {
    message: string;
}

export interface Profile {
    descriptors: DescriptorNode[];
    problems: SyntaxProblem[];
}

export function formatOf(languageId: string): ProfileFormat | undefined {
    return languageId === 'alps-json' ? 'json' : languageId === 'alps-xml' ? 'xml' : undefined;
}

export function readProfile(text: string, format: ProfileFormat): Profile {
    return format === 'json' ? readJson(text) : readXml(text);
}

/** Every descriptor of the tree, depth-first. */
export function flatten(nodes: DescriptorNode[]): DescriptorNode[] {
    return nodes.flatMap(node => [node, ...flatten(node.children)]);
}

export function findDescriptor(profile: Profile, id: string | undefined): DescriptorNode | undefined {
    return id ? flatten(profile.descriptors).find(node => node.id === id) : undefined;
}

/** The id a local reference such as `#goHome` points to. */
export function localId(ref: string | undefined): string | undefined {
    return ref?.startsWith('#') ? ref.slice(1) : undefined;
}

function readJson(text: string): Profile {
    const errors: jsonc.ParseError[] = [];
    // asd reads strict JSON: comments and trailing commas are errors there too
    const root = jsonc.parseTree(text, errors, { disallowComments: true, allowTrailingComma: false });
    const list = root && jsonc.findNodeAtLocation(root, ['alps', 'descriptor']);
    return {
        descriptors: readJsonDescriptors(list, 'alps.descriptor'),
        problems: errors.map(error => ({
            start: error.offset,
            end: error.offset + error.length,
            message: jsonc.printParseErrorCode(error.error).replace(/(?!^)([A-Z])/g, c => ` ${c.toLowerCase()}`)
        }))
    };
}

function readJsonDescriptors(list: jsonc.Node | undefined, path: string): DescriptorNode[] {
    if (list?.type !== 'array') {
        return [];
    }
    const nodes: DescriptorNode[] = [];
    (list.children ?? []).forEach((object, index) => {
        if (object.type !== 'object') {
            return;
        }
        const values: Record<string, Span> = {};
        const attributes: Record<string, string> = {};
        for (const property of object.children ?? []) {
            const [key, value] = property.children ?? [];
            if (value?.type === 'string') {
                values[key.value] = { start: value.offset + 1, end: value.offset + value.length - 1 };
                attributes[key.value] = value.value;
            } else if (value && key.value === 'tag') {
                values.tag = { start: value.offset, end: value.offset + value.length };
            }
        }
        const span = { start: object.offset, end: object.offset + object.length };
        const nodePath = `${path}[${index}]`;
        nodes.push({
            ...pick(attributes),
            path: nodePath,
            head: span,
            span,
            values,
            children: readJsonDescriptors(jsonc.findNodeAtLocation(object, ['descriptor']), `${nodePath}.descriptor`)
        });
    });
    return nodes;
}

function readXml(text: string): Profile {
    const parser = sax.parser(true);
    const descriptors: DescriptorNode[] = [];
    const problems: SyntaxProblem[] = [];
    const open: { name: string; node?: DescriptorNode }[] = [];

    parser.onerror = error => {
        // One mistake makes the parser report many; only the first is reliable
        if (problems.length === 0) {
            const end = Math.min(parser.position, text.length);
            problems.push({ start: Math.max(0, end - 1), end, message: error.message.split('\n')[0] });
        }
        (parser as unknown as { error: Error | null }).error = null;
        parser.resume();
    };
    parser.onopentag = tag => {
        const parent = open[open.length - 1];
        let node: DescriptorNode | undefined;
        if (tag.name === 'descriptor' && (parent?.node || parent?.name === 'alps')) {
            const siblings = parent.node ? parent.node.children : descriptors;
            const head = { start: parser.startTagPosition - 1, end: parser.position };
            node = {
                ...pick(tag.attributes as Record<string, string>),
                path: `${parent.node?.path ?? 'alps'}.descriptor[${siblings.length}]`,
                head,
                span: { ...head },
                values: attributeSpans(text, head),
                children: []
            };
            siblings.push(node);
        }
        open.push({ name: tag.name, node });
    };
    parser.onclosetag = () => {
        const closed = open.pop();
        if (closed?.node) {
            closed.node.span.end = parser.position;
        }
    };
    try {
        parser.write(text).close();
    } catch (error) {
        // sax itself fails on an attribute named like an object's method, such as "hasOwnProperty"
        const end = Math.min(parser.position, text.length);
        problems.push({ start: Math.max(0, end - 1), end, message: 'The XML could not be read here' });
    }
    return { descriptors, problems };
}

function attributeSpans(text: string, tag: Span): Record<string, Span> {
    const spans: Record<string, Span> = {};
    for (const match of text.slice(tag.start, tag.end).matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        const length = (match[2] ?? match[3]).length;
        const end = tag.start + match.index! + match[0].length - 1;
        spans[match[1]] = { start: end - length, end };
    }
    return spans;
}

function pick({ id, type, title, href, rt }: Record<string, string>) {
    return { id, type: type || 'semantic', title, href, rt };
}
