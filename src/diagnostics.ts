import { AlpsValidator } from '@alps-asd/app-state-diagram/validator/index.js';
import type { ValidationIssue } from '@alps-asd/app-state-diagram/validator/index.js';
import { parseAlps } from '@alps-asd/app-state-diagram/parser/alps-parser.js';
import { Diagnostic, DiagnosticSeverity } from 'vscode-languageserver-types';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { DescriptorNode, flatten, Profile, ProfileFormat, Span } from './profile';

const SOURCE = 'asd';
const ISSUES_URL = 'https://github.com/alps-asd/app-state-diagram/blob/2.x/docs/issues.md';
const SEVERITY = {
    error: DiagnosticSeverity.Error,
    warning: DiagnosticSeverity.Warning,
    suggestion: DiagnosticSeverity.Hint
};

/** Syntax errors, or, when there are none, what `asd --validate` reports. */
export function diagnose(document: TextDocument, format: ProfileFormat, profile: Profile): Diagnostic[] {
    const at = ({ start, end }: Span) => ({ start: document.positionAt(start), end: document.positionAt(end) });
    const text = document.getText();

    if (text.trim() === '') {
        return [];
    }
    if (profile.problems.length > 0) {
        return profile.problems.map(problem => ({
            severity: DiagnosticSeverity.Error,
            range: at(problem),
            message: problem.message,
            source: SOURCE
        }));
    }

    const top = { start: 0, end: text.split('\n', 1)[0].length };
    try {
        const { errors, warnings, suggestions } = new AlpsValidator().validate(
            parseAlps(text, format === 'json' ? 'JSON' : 'XML')
        );
        const nodes = new Map(flatten(profile.descriptors).map(node => [node.path, node]));
        const seen = new Set<string>();
        return [...errors, ...warnings, ...suggestions].map(issue => {
            const node = issue.path ? nodes.get(issue.path) : undefined;
            // An href and an rt broken alike give the same issue twice, the href first
            const key = `${issue.path} ${issue.message}`;
            const isRepeated = seen.has(key);
            seen.add(key);
            return {
                severity: SEVERITY[issue.severity],
                range: at(node ? locate(issue, node, isRepeated) : top),
                message: issue.message,
                code: issue.code,
                codeDescription: { href: `${ISSUES_URL}#${issue.code.toLowerCase()}` },
                source: SOURCE
            };
        });
    } catch (error) {
        // Well-formed, but not a profile
        return [{
            severity: DiagnosticSeverity.Error,
            range: at(top),
            // The validator trips over values of the wrong type
            message: error instanceof TypeError || !(error instanceof Error)
                ? 'Not a valid ALPS profile: a descriptor or one of its values has the wrong type'
                : error.message,
            source: SOURCE
        }];
    }
}

/** The attribute an issue is about, or else the start of the descriptor. */
function locate(issue: ValidationIssue, node: DescriptorNode, isRepeated: boolean): Span {
    const { values, head } = node;
    let span: Span | undefined;
    if (issue.code === 'E003') {
        span = values.type;
    } else if (issue.code === 'E004') {
        const isHref = !isRepeated && node.href !== undefined && issue.message === `Broken reference: ${node.href} does not exist`;
        span = isHref ? values.href : values.rt;
    } else if (issue.code === 'E011') {
        span = values.tag;
    }
    return span ?? values.id ?? { start: head.start, end: Math.min(head.end, head.start + 1) };
}
