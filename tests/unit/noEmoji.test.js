import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

// Matches Unicode emoji (Extended_Pictographic), flag regional indicators, keycap combining mark,
// and emoji presentation selector (U+FE0F) per PRD v1.5 D26 and ADR-008.
const EMOJI_RE = /(\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3|\uFE0F)/gu;
const TEXT_EXTENSIONS = new Set(['.js', '.ejs', '.css', '.svg', '.json', '.html', '.txt']);

function walkTextFiles(dir) {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            out.push(...walkTextFiles(full));
        } else if (TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
            out.push(full);
        }
    }
    return out;
}

describe('ADR-008 / D26: Zero emoji and vendored MIT Tabler SVG sprite', () => {
    it('EMOJI_RE detects emoji, VS16, flags, and keycaps while allowing plain text, Naira, and typography', () => {
        // Written with code-point escapes so this test file itself remains emoji-free (ADR-008 item 1)
        assert.ok(EMOJI_RE.test('\u{26FD}'), 'must match fuel pump emoji');
        EMOJI_RE.lastIndex = 0;
        assert.ok(EMOJI_RE.test('\u{26A0}\u{FE0F}'), 'must match warning sign with VS16');
        EMOJI_RE.lastIndex = 0;
        assert.ok(EMOJI_RE.test('\u{1F1F3}\u{1F1EC}'), 'must match regional indicator flag');
        EMOJI_RE.lastIndex = 0;
        assert.ok(EMOJI_RE.test('1\u{FE0F}\u{20E3}'), 'must match keycap sequence');
        EMOJI_RE.lastIndex = 0;

        assert.equal(EMOJI_RE.test('Plain ASCII 123'), false);
        EMOJI_RE.lastIndex = 0;
        assert.equal(EMOJI_RE.test('\u20A61,250.00 \u2713 \u279C'), false);
        EMOJI_RE.lastIndex = 0;
    });

    it('contains zero emoji across server.js, src/, views/, public/, and tests/', () => {
        const filesToScan = [];
        const serverJs = path.join(ROOT, 'server.js');
        if (fs.existsSync(serverJs)) filesToScan.push(serverJs);
        for (const relDir of ['src', 'views', 'public', 'tests']) {
            filesToScan.push(...walkTextFiles(path.join(ROOT, relDir)));
        }

        const offenders = [];
        for (const file of filesToScan) {
            const content = fs.readFileSync(file, 'utf8');
            const matches = content.match(EMOJI_RE);
            if (matches) {
                const codes = [...new Set(matches)]
                    .map((c) => `U+${c.codePointAt(0).toString(16).toUpperCase()}`)
                    .join(', ');
                offenders.push(`${path.relative(ROOT, file)}: ${codes}`);
            }
        }
        assert.deepEqual(offenders, [], `Found forbidden emoji characters:\n${offenders.join('\n')}`);
    });

    it('vendors public/icons.svg with full Tabler Icons MIT licence header, matching symbols, aria-hidden, and zero unused icons', () => {
        const spritePath = path.join(ROOT, 'public', 'icons.svg');
        assert.ok(fs.existsSync(spritePath), 'public/icons.svg must exist');
        const sprite = fs.readFileSync(spritePath, 'utf8');

        assert.match(sprite, /Tabler Icons/i, 'public/icons.svg must credit Tabler Icons');
        assert.match(sprite, /MIT License/i, 'public/icons.svg must retain MIT License header');
        assert.match(sprite, /Permission is hereby granted, free of charge/i, 'public/icons.svg must include full MIT permission notice');
        assert.doesNotMatch(sprite, /style="display:none"/, 'external sprite root should not carry inline style');

        const definedSymbols = new Set();
        const symbolRe = /<symbol\s+[^>]*id="([a-z0-9-]+)"/g;
        let symMatch;
        while ((symMatch = symbolRe.exec(sprite)) !== null) {
            assert.ok(!definedSymbols.has(symMatch[1]), `Duplicate <symbol id="${symMatch[1]}"> in public/icons.svg`);
            definedSymbols.add(symMatch[1]);
        }
        assert.ok(definedSymbols.size > 0, 'public/icons.svg must define at least one <symbol>');

        const usedSymbols = new Set();
        const missingSymbols = [];
        const missingAriaHidden = [];
        const nonCanonicalRefs = [];

        for (const file of walkTextFiles(path.join(ROOT, 'views'))) {
            if (!file.endsWith('.ejs')) continue;
            const rel = path.relative(ROOT, file);
            const content = fs.readFileSync(file, 'utf8');

            const totalRefCount = (content.match(/\/icons\.svg(?:\?[^"'#]*)?#/g) || []).length;
            let matchedRefCount = 0;

            // Every sprite reference must use canonical versioned
            // <svg ... aria-hidden="true"><use href="/icons.svg?v=<%= assetVersion %>#<id>">
            const svgUseRe = /<svg\b([^>]*)>\s*<use\s+href="\/icons\.svg\?v=<%= assetVersion %>#([a-z0-9-]+)"/g;
            let m;
            while ((m = svgUseRe.exec(content)) !== null) {
                matchedRefCount += 1;
                const svgAttrs = m[1];
                const iconId = m[2];
                usedSymbols.add(iconId);
                if (!/aria-hidden="true"/.test(svgAttrs)) {
                    missingAriaHidden.push(`${rel} (#${iconId})`);
                }
                if (!definedSymbols.has(iconId)) {
                    missingSymbols.push(`${rel} (#${iconId})`);
                }
            }

            if (matchedRefCount !== totalRefCount) {
                nonCanonicalRefs.push(`${rel}: ${matchedRefCount}/${totalRefCount} canonical refs`);
            }
        }

        assert.deepEqual(nonCanonicalRefs, [], `Found non-canonical or dynamic /icons.svg# refs:\n${nonCanonicalRefs.join('\n')}`);
        assert.deepEqual(missingSymbols, [], `Templates reference undefined sprite symbols: ${missingSymbols.join(', ')}`);
        assert.deepEqual(missingAriaHidden, [], `Icon <svg> elements missing aria-hidden="true": ${missingAriaHidden.join(', ')}`);

        const unusedSymbols = [...definedSymbols].filter((id) => !usedSymbols.has(id));
        assert.deepEqual(unusedSymbols, [], `Unused symbols in public/icons.svg (ADR-008: hold only used icons): ${unusedSymbols.join(', ')}`);
    });
});
