import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(FRONTEND_ROOT, 'src');
const TOKEN_CSS_PATH = path.resolve(SRC_DIR, 'styles', 'tokens.css');
const INDEX_HTML_PATH = path.resolve(FRONTEND_ROOT, 'index.html');

const SCANNED_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.css', '.html']);

// DESIGN.md §6: monochrome printer's glyphs allowed despite Unicode Extended_Pictographic membership.
const ALLOWED_PRINTER_GLYPHS = new Set(['☞', '✂', '↗']);

const RULES = [
  {
    name: 'forbidden-rounded',
    pattern: /\brounded-[a-zA-Z0-9[\]/.%]+/g,
    message: 'rounded-* utility class is forbidden (DESIGN.md §1, §10)',
  },
  {
    name: 'forbidden-shadow',
    pattern: /\bshadow-(?:sm|md|lg|xl|2xl|inner)\b/g,
    message: 'soft/inner shadow class is forbidden; use hard-2, hard-3, or hard-6 (DESIGN.md §10)',
  },
  {
    name: 'forbidden-blur',
    pattern: /\b(?:backdrop-)?blur(?:-[a-zA-Z0-9[\]/.%]+)?\b/g,
    message: 'blur and backdrop-blur classes are forbidden (DESIGN.md §1, §10)',
  },
  {
    name: 'forbidden-gradient',
    pattern: /\bbg-gradient-[a-zA-Z0-9[\]/-]+/g,
    message: 'bg-gradient-* utility class is forbidden (DESIGN.md §1, §10)',
  },
];

const HEX_COLOR_PATTERN = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g;
const EMOJI_PATTERN = /\p{Extended_Pictographic}/gu;
const EMOJI_PRESENTATION_SELECTOR = '\uFE0F';

function collectFiles(dirPath, out) {
  for (const entry of readdirSync(dirPath)) {
    const fullPath = path.join(dirPath, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      collectFiles(fullPath, out);
    } else if (SCANNED_EXTENSIONS.has(path.extname(entry))) {
      out.push(path.resolve(fullPath));
    }
  }
}

const files = [INDEX_HTML_PATH];
collectFiles(SRC_DIR, files);

const violations = [];

for (const filePath of files) {
  const relPath = path.relative(FRONTEND_ROOT, filePath);
  const content = readFileSync(filePath, 'utf8');
  const lines = content.split('\n');
  const isTokenFile = filePath === TOKEN_CSS_PATH;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const lineNo = i + 1;

    for (const rule of RULES) {
      rule.pattern.lastIndex = 0;
      const match = rule.pattern.exec(line);
      if (match) {
        violations.push(`${relPath}:${lineNo} [${rule.name}] "${match[0]}" — ${rule.message}`);
      }
    }

    if (!isTokenFile) {
      HEX_COLOR_PATTERN.lastIndex = 0;
      const hexMatch = HEX_COLOR_PATTERN.exec(line);
      if (hexMatch) {
        violations.push(
          `${relPath}:${lineNo} [raw-hex] "${hexMatch[0]}" — raw hex colour outside src/styles/tokens.css (DESIGN.md §2, §10)`,
        );
      }
    }

    EMOJI_PATTERN.lastIndex = 0;
    let emojiMatch;
    while ((emojiMatch = EMOJI_PATTERN.exec(line)) !== null) {
      if (!ALLOWED_PRINTER_GLYPHS.has(emojiMatch[0])) {
        violations.push(
          `${relPath}:${lineNo} [forbidden-emoji] "${emojiMatch[0]}" — emoji is forbidden in frontend source (DESIGN.md §6, §10)`,
        );
      }
    }

    if (line.includes(EMOJI_PRESENTATION_SELECTOR)) {
      violations.push(
        `${relPath}:${lineNo} [emoji-selector] U+FE0F presentation selector is forbidden (DESIGN.md §6)`,
      );
    }
  }
}

if (violations.length > 0) {
  console.error(`Design lint failed with ${violations.length} violation(s):`);
  for (const violation of violations) {
    console.error(`  ${violation}`);
  }
  process.exit(1);
}

console.log(`Design lint passed (${files.length} files scanned).`);
