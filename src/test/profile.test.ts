import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { ExportFormat, generate } from '../asd';
import { complete } from '../completion';
import { diagnose } from '../diagnostics';
import { definition, hover, references, symbols } from '../navigation';
import { ProfileFormat, readProfile } from '../profile';

const XML = `<?xml version="1.0"?>
<alps version="1.0">
  <title>Shop</title>
  <!-- <descriptor id="ignored"/> -->
  <descriptor id="Home" title="Home page">
    <descriptor href="#goCart"/>
  </descriptor>
  <descriptor id="Cart">
    <descriptor href="#doBuy"/>
  </descriptor>
  <descriptor id="goCart" type="safe" rt="#Cart"><doc>Open it</doc></descriptor>
  <descriptor
    id="doBuy"
    type="unsafe"
    rt="#Home"><doc>Buy it</doc></descriptor>
</alps>`;

const JSON_PROFILE = JSON.stringify({
    alps: {
        title: 'Shop',
        descriptor: [
            { id: 'Home', title: 'Home page', descriptor: [{ href: '#goCart' }] },
            { id: 'Cart', descriptor: [{ href: '#doBuy' }] },
            { id: 'goCart', type: 'safe', rt: '#Cart', doc: { value: 'Open it' } },
            { id: 'doBuy', type: 'unsafe', rt: '#Home', doc: { value: 'Buy it' } }
        ]
    }
}, null, 2);

function open(text: string, format: ProfileFormat) {
    const document = TextDocument.create(`file:///alps.${format}`, `alps-${format}`, 1, text);
    return { document, profile: readProfile(text, format) };
}

function check(text: string, format: ProfileFormat) {
    const { document, profile } = open(text, format);
    return diagnose(document, format, profile).map(({ code, message, range, severity }) =>
        ({ code, message, severity, at: document.getText(range) }));
}

/** Completes at `|` and returns the labels and what choosing one yields. */
function completeAt(marked: string, format: ProfileFormat) {
    const offset = marked.indexOf('|');
    const { document, profile } = open(marked.replace('|', ''), format);
    const items = complete(document, format, profile, offset);
    return {
        labels: items.map(item => item.label),
        choose: (label: string) =>
            TextDocument.applyEdits(document, [items.find(item => item.label === label)!.textEdit as never])
    };
}

for (const [format, text] of [['xml', XML], ['json', JSON_PROFILE]] as [ProfileFormat, string][]) {
    describe(format, () => {
        it('reads a sound profile without complaint', () => {
            assert.deepStrictEqual(check(text, format), []);
        });

        it('marks a broken rt, not the href beside it', () => {
            const [issue, ...rest] = check(text.replace('#Cart', '#Nowhere'), format);
            assert.deepStrictEqual(rest, []);
            assert.strictEqual(issue.code, 'E004');
            assert.strictEqual(issue.at, '#Nowhere');
            assert.strictEqual(issue.severity, DiagnosticSeverity.Error);
        });

        it('marks a broken href in a nested descriptor', () => {
            const [issue] = check(text.replace('#doBuy', '#Nowhere'), format);
            assert.strictEqual(issue.at, '#Nowhere');
        });

        it('marks an invalid type and a naming problem', () => {
            assert.strictEqual(check(text.replace('unsafe', 'odd'), format)[0].at, 'odd');
            const [naming] = check(text.replace(/goCart/g, 'openCart'), format);
            assert.deepStrictEqual([naming.code, naming.at, naming.severity], ['W002', 'openCart', DiagnosticSeverity.Warning]);
        });

        it('goes to definitions and finds references', () => {
            const { document, profile } = open(text, format);
            const offset = text.indexOf('#goCart') + 3;
            assert.strictEqual(document.getText(definition(document, profile, offset)!.range), 'goCart');
            assert.strictEqual(document.offsetAt(definition(document, profile, offset)!.range.start),
                text.lastIndexOf('goCart'));
            const found = references(document, profile, offset, true).map(({ range }) => document.getText(range));
            assert.deepStrictEqual(found, ['#goCart', 'goCart']);
            assert.deepStrictEqual(hover(profile, offset)?.contents,
                { kind: 'plaintext', value: `goCart (safe) → #Cart` });
            assert.strictEqual(definition(document, profile, 0), null);
        });

        it('outlines the profile, each selection inside its range', () => {
            const { document, profile } = open(text, format);
            const outline = symbols(document, profile.descriptors);
            assert.deepStrictEqual(outline.map(symbol => symbol.name), ['Home', 'Cart', 'goCart', 'doBuy']);
            assert.strictEqual(outline[0].children?.[0].name, '#goCart');
            for (const { range, selectionRange } of outline) {
                assert.ok(document.offsetAt(range.start) <= document.offsetAt(selectionRange.start));
                assert.ok(document.offsetAt(range.end) >= document.offsetAt(selectionRange.end));
            }
        });

        it('generates every format', async () => {
            const expected: Record<ExportFormat, RegExp> = {
                html: /<head[\s\S]*<svg/, svg: /<svg[\s\S]*goCart/, mermaid: /classDiagram/, dot: /digraph/
            };
            for (const [output, pattern] of Object.entries(expected)) {
                assert.match(await generate(text, os.tmpdir(), output as ExportFormat), pattern);
            }
        }).timeout(20000);
    });
}

describe('syntax errors', () => {
    it('are reported alone', () => {
        assert.strictEqual(check('<alps><descriptor id="a"></alps>', 'xml').length, 1);
        assert.match(check('<alps><descriptor id="a"></alps>', 'xml')[0].message, /close tag/i);
        assert.strictEqual(check('<alps><descriptor id="a">', 'xml').length, 1);
        assert.deepStrictEqual(check('{"alps": {"descriptor": [],}}', 'json').map(({ message }) => message),
            ['Property name expected', 'Value expected']);
    });

    it('are not reported for an empty file, but are for something other than a profile', () => {
        assert.deepStrictEqual(check('', 'xml'), []);
        assert.match(check('<html/>', 'xml')[0].message, /No alps element/);
        assert.strictEqual(check('{}', 'json')[0].code, 'E008');
        assert.strictEqual(check('null', 'json').length, 1);
        assert.match(check('{"alps": {"descriptor": [null]}}', 'json')[0].message, /wrong type/);
    });

    it('survive an attribute the XML parser cannot handle', () => {
        assert.strictEqual(check('<alps><descriptor hasOwnProperty="x" id="a"/></alps>', 'xml').length, 1);
    });

    it('mark an href and an rt that are broken alike, and a tag that is not a string', () => {
        const text = '<alps><descriptor id="a" type="safe" href="#X" rt="#X"/></alps>';
        const { document, profile } = open(text, 'xml');
        const broken = diagnose(document, 'xml', profile).filter(({ code }) => code === 'E004');
        assert.deepStrictEqual(broken.map(({ range }) => document.offsetAt(range.start)),
            [text.indexOf('#X'), text.lastIndexOf('#X')]);
        assert.strictEqual(check('{"alps": {"title": "t", "descriptor": [{"id": "a", "tag": ["b"]}]}}', 'json')[0].at, '["b"]');
    });

    it('do not confuse a reference with the wording of the message', () => {
        const issues = check('<alps><descriptor id="a" type="safe" href="does" rt="#X"/></alps>', 'xml');
        assert.strictEqual(issues.find(({ code }) => code === 'E004')?.at, '#X');
        const prefixed = check('<alps><descriptor id="X"/><descriptor id="a" type="safe" href="#X" rt="#X Y"/></alps>', 'xml');
        assert.strictEqual(prefixed.find(({ code }) => code === 'E004')?.at, '#X Y');
    });
});

describe('generated page', () => {
    it('does not run markup from any value of a profile', async () => {
        const evil = '"><img src=q onerror=alert(1)>';
        for (const key of ['id', 'type', 'title', 'rt', 'href', 'rel', 'tag', 'def', 'doc']) {
            const descriptor = [{ id: 'A' }, { id: 'B', [key]: evil, descriptor: [{ id: 'C', [key]: evil }] }];
            const profile = JSON.stringify({ alps: { title: evil, doc: evil, descriptor } });
            assert.ok(!(await generate(profile, os.tmpdir(), 'html')).includes('<img src=q'), key);
        }
    }).timeout(20000);

    it('does not take a type from __proto__, here or in another file', async () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'alps-'));
        try {
            const proto = (id: string, type: string) => `{"id": "${id}", "__proto__": {"type": ${JSON.stringify(type)}}}`;
            fs.writeFileSync(path.join(directory, 'other.json'),
                `{"alps": {"descriptor": [${proto('ext', '"><img src=q onerror=alert(1)>')}]}}`);
            const page = await generate(`{"alps": {"descriptor": [
                {"id": "A", "descriptor": [{"href": "#ext"}, {"href": "#own"}]},
                {"href": "other.json#ext"},
                ${proto('own', 'x" onmouseover="alert(1)')}
            ]}}`, directory, 'html');
            assert.ok(page.includes('descriptor-ext'));
            assert.ok(!page.includes('<img src=q'));
            assert.ok(!page.includes('" onmouseover="'));
            assert.ok(!/window\.alpsData = .*__proto__/.test(page));
        } finally {
            fs.rmSync(directory, { recursive: true });
        }
    }).timeout(20000);
});

describe('XML completion', () => {
    const doc = (body: string) => `<alps><descriptor id="Home"/><descriptor id="goHome" type="safe"/>${body}</alps>`;

    it('offers references', () => {
        assert.deepStrictEqual(completeAt(doc('<descriptor href="|"/>'), 'xml').labels, ['#Home', '#goHome']);
        const rt = completeAt(doc('<descriptor\n  type="safe" rt="#Ho|"/>'), 'xml');
        assert.deepStrictEqual(rt.labels, ['#Home']);
        assert.strictEqual(rt.choose('#Home'), doc('<descriptor\n  type="safe" rt="#Home"/>'));
    });

    it('offers attributes not yet used', () => {
        const { labels } = completeAt(doc('<descriptor id="a" |/>'), 'xml');
        assert.ok(labels.includes('type') && !labels.includes('id'));
    });

    it('offers values, elements and the closing tag', () => {
        assert.ok(completeAt(doc('<descriptor type="|"/>'), 'xml').labels.includes('idempotent'));
        assert.ok(completeAt(doc('<descriptor id="|"/>'), 'xml').labels.length > 1000);
        assert.ok(completeAt(doc('<|'), 'xml').labels.includes('descriptor'));
        assert.strictEqual(completeAt('<alps><descriptor id="a"><doc>x</doc></|', 'xml').choose('descriptor'),
            '<alps><descriptor id="a"><doc>x</doc></descriptor>');
    });

    it('stays quiet in text and comments', () => {
        assert.deepStrictEqual(completeAt(doc('<doc>some |</doc>'), 'xml').labels, []);
        assert.deepStrictEqual(completeAt(doc('<!-- <descriptor | -->'), 'xml').labels, []);
    });
});

describe('completion of existing text', () => {
    it('replaces the whole XML value', () => {
        const doc = (href: string) => `<alps><descriptor id="Home"/><descriptor href="${href}"/></alps>`;
        assert.strictEqual(completeAt(doc('#|Old'), 'xml').choose('#Home'), doc('#Home'));
        assert.strictEqual(completeAt(doc('#Ho|me>there'), 'xml').choose('#Home'), doc('#Home'));
        assert.strictEqual(completeAt(doc('#Ho|me='), 'xml').choose('#Home'), doc('#Home'));
        assert.strictEqual(completeAt('<alps><descriptor id="Home"/><descriptor href="#Ho| rt="#x"/></alps>', 'xml').choose('#Home'),
            '<alps><descriptor id="Home"/><descriptor href="#Home rt="#x"/></alps>');
        assert.strictEqual(completeAt(`<alps><descriptor id="Home"/><descriptor href='#|Old' rt="#x"/></alps>`, 'xml').choose('#Home'),
            `<alps><descriptor id="Home"/><descriptor href='#Home' rt="#x"/></alps>`);
        assert.strictEqual(completeAt('<alps><descriptor id="a&amp;b"/><descriptor href="|"/></alps>', 'xml').choose('#a&b'),
            '<alps><descriptor id="a&amp;b"/><descriptor href="#a&amp;b"/></alps>');
    });

    it('replaces a bare JSON key, and only the typed part of an open string', () => {
        assert.strictEqual(completeAt('{"alps": {"descriptor": [{"id": "a", ty|}]}}', 'json').choose('type'),
            '{"alps": {"descriptor": [{"id": "a", "type": "$1"}]}}');
        assert.strictEqual(completeAt('{"alps": {"descriptor": [{"id": "Home"}, {"rt": "#Ho|}]}}', 'json').choose('#Home'),
            '{"alps": {"descriptor": [{"id": "Home"}, {"rt": "#Home"}]}}');
        assert.strictEqual(completeAt('{"alps": {"descriptor": [{"id": "q\\"r"}, {"rt": "|"}]}}', 'json').choose('#q"r'),
            '{"alps": {"descriptor": [{"id": "q\\"r"}, {"rt": "#q\\"r"}]}}');
    });
});

describe('JSON completion', () => {
    const doc = (body: string) =>
        `{"alps": {"descriptor": [{"id": "Home"}, {"id": "goHome", "type": "safe"}, ${body}]}}`;

    it('offers references, with or without quotes typed', () => {
        assert.deepStrictEqual(completeAt(doc('{"href": "|"}'), 'json').labels, ['#Home', '#goHome']);
        assert.strictEqual(completeAt(doc('{"rt": "#|"}'), 'json').choose('#Home'), doc('{"rt": "#Home"}'));
        assert.strictEqual(completeAt(doc('{"rt": |}'), 'json').choose('#Home'), doc('{"rt": "#Home"}'));
    });

    it('offers keys not yet used, also in nested descriptors', () => {
        const { labels, choose } = completeAt(doc('{"id": "a", "|"}'), 'json');
        assert.ok(labels.includes('type') && !labels.includes('id'));
        assert.strictEqual(choose('rt'), doc('{"id": "a", "rt": "$1"}'));
        assert.ok(completeAt(doc('{"descriptor": [{|}]}'), 'json').labels.includes('href'));
        assert.strictEqual(completeAt(doc('{"ty|": "safe"}'), 'json').choose('type'), doc('{"type": "safe"}'));
    });

    it('offers values', () => {
        assert.ok(completeAt(doc('{"type": "|"}'), 'json').labels.includes('unsafe'));
        assert.ok(completeAt(doc('{"doc": {"format": "|"}}'), 'json').labels.includes('markdown'));
        assert.ok(completeAt('{|}', 'json').labels.includes('alps'));
    });
});
