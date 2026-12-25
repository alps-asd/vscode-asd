/** What the page sends to the extension. */
export interface RevealMessage {
    type: 'reveal';
    id: string;
}

/**
 * Runs in the asd page, before its own scripts.
 *
 * The page reports its state (tags, label, size, 3D) to the page that frames it, so this stands in for
 * that parent. The state and the scroll positions survive a redraw, which loads the page anew.
 */
export const PREVIEW_SCRIPT = `(() => {
    const vscode = acquireVsCodeApi();
    const saved = vscode.getState() || {};
    let restored = false;
    const save = changes => {
        if (restored) vscode.setState(Object.assign(saved, changes));
    };

    Object.defineProperty(window, 'parent', {
        configurable: true,
        value: {
            postMessage(message) {
                // Without the hash: restoring it would scroll to the descriptor clicked last
                if (message.type === 'diagramStateChanged') save({ view: { ...message.state, hash: '' } });
            }
        }
    });

    const diagram = () => document.getElementById('svg-container');
    const saveScroll = () => {
        const { scrollLeft = 0, scrollTop = 0 } = diagram() || {};
        save({ scroll: { x: window.scrollX, y: window.scrollY, left: scrollLeft, top: scrollTop } });
    };

    document.addEventListener('DOMContentLoaded', async () => {
        try {
            if (saved.view && typeof applyUrlState === 'function') await applyUrlState(saved.view);
        } finally {
            // The page settles the size of the diagram, and centers it, in the next tasks
            setTimeout(() => {
                if (saved.scroll) {
                    window.scrollTo({ left: saved.scroll.x, top: saved.scroll.y, behavior: 'instant' });
                    if (diagram()) diagram().scrollTo(saved.scroll.left, saved.scroll.top);
                }
                restored = true;
            }, 100);
        }
    });
    // Scrolling the diagram does not bubble, so capture it
    document.addEventListener('scroll', saveScroll, { capture: true, passive: true });

    document.addEventListener('click', event => {
        const link = event.target.closest && event.target.closest('a');
        const href = link && (link.getAttribute('href') || link.getAttributeNS('http://www.w3.org/1999/xlink', 'href'));
        if (!href || !href.startsWith('#')) return;
        // The table writes a return type as "##Home"; its other links lead to tags
        const id = href.replace(/^#+/, '');
        if (id && (link.closest('#svg-graph') || document.getElementById('descriptor-' + id))) {
            vscode.postMessage({ type: 'reveal', id });
        }
    }, true);
})();`;
