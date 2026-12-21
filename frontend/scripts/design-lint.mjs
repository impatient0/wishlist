import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(FRONTEND_ROOT, 'src');
const TOKEN_CSS_REL_PATH = 'src/styles/tokens.css';
const APP_CSS_REL_PATH = 'src/styles/app.css';
const INDEX_HTML_PATH = path.resolve(FRONTEND_ROOT, 'index.html');

const SCANNED_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.css', '.html']);
const CSS_EXTENSIONS = new Set(['.css']);
const HTML_EXTENSIONS = new Set(['.html']);
const JS_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx']);

// DESIGN.md §6: monochrome printer's glyphs allowed despite Unicode Extended_Pictographic membership.
const ALLOWED_PRINTER_GLYPHS = new Set(['☞', '✂', '↗']);
const ALLOWED_XML_NAMESPACES = new Set(['http://www.w3.org/2000/svg']);

const UTILITY_LINE_RULES = [
  {
    name: 'forbidden-rounded',
    pattern: /(?<![a-zA-Z0-9_-])rounded-[a-zA-Z0-9[\]/.%]+/g,
    message: 'rounded-* utility class is forbidden (DESIGN.md §1, §10)',
  },
  {
    name: 'forbidden-shadow',
    pattern: /(?<![a-zA-Z0-9_-])shadow-(?:sm|md|lg|xl|2xl|inner|\[[^\]]+\])/g,
    message: 'soft/inner/arbitrary shadow class is forbidden; use hard-2, hard-3, or hard-6 (DESIGN.md §10)',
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
  {
    name: 'forbidden-outline-none',
    pattern: /(?<![a-zA-Z0-9_-])outline-none\b/g,
    message: 'outline-none utility class is forbidden; preserve visible focus rings (DESIGN.md §8, §10)',
  },
  {
    name: 'forbidden-transition',
    pattern: /(?<![a-zA-Z0-9_-])transition-(?!none\b)[a-zA-Z0-9[\]/.%_-]+/g,
    message: 'transition-* utility class is forbidden; interactive state changes are instant (DESIGN.md §7, §10)',
  },
];

const BARE_UTILITY_MESSAGES = {
  rounded: ['forbidden-rounded', 'bare rounded utility class is forbidden (DESIGN.md §1, §10)'],
  shadow: ['forbidden-shadow', 'bare shadow utility class is forbidden; use hard-2, hard-3, or hard-6 (DESIGN.md §10)'],
  transition: [
    'forbidden-transition',
    'bare transition utility class is forbidden; interactive state changes are instant (DESIGN.md §7, §10)',
  ],
};

const HEX_COLOR_PATTERN = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g;
const COLOR_FN_PATTERN = /\b(?:rgba?|hsla?|oklch)\s*\(/gi;
const CSS_GRADIENT_PATTERN = /\b(?:repeating-)?(?:linear|radial|conic)-gradient\s*\(/gi;
const EMOJI_PATTERN = /\p{Extended_Pictographic}/gu;
const EMOJI_PRESENTATION_SELECTOR = '\uFE0F';

const BORDER_RADIUS_DECL_PATTERN =
  /(?<![a-zA-Z0-9_-])border(?:-(?:top|bottom)-(?:left|right)|-(?:start|end)-(?:start|end))?-radius\s*:\s*([^;}{]+)/gi;
const INLINE_BORDER_RADIUS_PATTERN =
  /(?<![a-zA-Z0-9_$-])border(?:(?:Top|Bottom)(?:Left|Right)|(?:Start|End)(?:Start|End))?Radius\s*:\s*(?:['"`]([^'"`]+)['"`]|(-?\d+(?:\.\d+)?))/g;
const BOX_SHADOW_DECL_PATTERN = /(?<![a-zA-Z0-9_-])box-shadow\s*:\s*([^;}{]+)/gi;
const INLINE_BOX_SHADOW_PATTERN = /(?<![a-zA-Z0-9_$-])boxShadow\s*:\s*['"`]([^'"`]+)['"`]/g;
const FONT_SIZE_DECL_PATTERN = /(?<![a-zA-Z0-9_-])font-size\s*:\s*([^;}{]+)/gi;
const INLINE_FONT_SIZE_PATTERN =
  /(?<![a-zA-Z0-9_$-])fontSize\s*:\s*(?:['"`]([^'"`]+)['"`]|(-?\d+(?:\.\d+)?))/g;
const TAILWIND_FONT_SIZE_PATTERN =
  /(?<![a-zA-Z0-9_-])text-\[(?:length:)?(-?\d+(?:\.\d+)?)(px|rem|em|pt)\]/gi;
const CSS_OUTLINE_NONE_PATTERN =
  /(?<![a-zA-Z0-9_-])outline\s*:\s*(none|0(?:px|rem|em)?)\b(?=\s*(?:!important)?\s*(?:;|}|$))/gi;
const INLINE_OUTLINE_NONE_PATTERN =
  /(?<![a-zA-Z0-9_$-])outline\s*:\s*(?:['"`](none|0(?:px|rem|em)?)['"`]|(0)(?=\s*[,}]))/gi;
const FORBIDDEN_ADBLOCK_CLASS_PATTERN = /^ad-[a-zA-Z0-9_-]+$/;
const FORBIDDEN_ADBLOCK_CSS_SELECTOR_PATTERN = /(?<![0-9])\.ad-[a-zA-Z0-9_-]+/g;

const EXTERNAL_CSS_URL_PATTERN = /url\(\s*['"]?((?:https?:)?\/\/[^'"\s)]+)['"]?\s*\)/gi;
const EXTERNAL_CSS_IMPORT_PATTERN = /@import\s+(?:url\(\s*)?['"]?((?:https?:)?\/\/[^'"\s);]+)/gi;
const EXTERNAL_HTML_ATTR_PATTERN = /\b(?:href|src)\s*=\s*['"]((?:https?:)?\/\/[^'"]+)['"]/gi;
const EXTERNAL_CDN_JS_PATTERN =
  /(?:['"`(]|url\(\s*['"]?)((?:https?:)?\/\/(?:fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit\.net|use\.fontawesome\.com|kit\.fontawesome\.com|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|rsms\.me)(?:[/?#"'\s)]|$))/gi;
const EXTERNAL_ASSET_JS_PATTERN =
  /(?:['"`(]|url\(\s*['"]?)((?:https?:)?\/\/[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+(?:[:/][^\s"'`<>)]*)?\.(?:woff2?|ttf|otf|eot|css)(?:[?#][^\s"'`<>)]*)?)(?=$|[\s"'`<>);])/gi;

const ZERO_LENGTH_PATTERN = /^0(?:\.0+)?(?:px|rem|em|vw|vh|vmin|vmax|ch|ex|pt|pc|cm|mm|in|%)?$/i;
const LENGTH_TOKEN_PATTERN =
  /^-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|vw|vh|vmin|vmax|ch|ex|pt|pc|cm|mm|in|%)?$|^0$/i;
const COLOR_TOKEN_PATTERN = /^(?:#[0-9a-fA-F]+|[a-zA-Z-]+|[a-zA-Z-]+\([\s\S]*\))$/;

function normalizeRelPath(relPath) {
  return relPath.replaceAll(path.sep, '/');
}

function getLineNumber(text, offset) {
  let line = 1;
  for (let i = 0; i < offset; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

function pushViolation(violations, relPath, lineNo, ruleName, matchText, message) {
  violations.push(`${relPath}:${lineNo} [${ruleName}] "${matchText}" — ${message}`);
}

function isPureCommentLine(line) {
  return /^\s*(?:\/\/|\/\*|\*|\*\/|<!--)/.test(line);
}

// Replace block comments with spaces while keeping newlines so match offsets map to exact line numbers.
function stripCssComments(css) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < css.length) {
    const ch = css[i];
    const next = css[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < css.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < css.length) {
        const c = css[i];
        const n = css[i + 1];
        if (c === '*' && n === '/') {
          out += '  ';
          i += 2;
          break;
        }
        out += c === '\n' ? '\n' : ' ';
        i += 1;
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

// Replace quoted strings with spaces while keeping newlines so selector scans ignore string literals.
function stripCssStrings(css) {
  let out = '';
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += ' ';
      i += 1;
      while (i < css.length) {
        const c = css[i];
        if (c === '\\' && i + 1 < css.length) {
          out += css[i + 1] === '\n' ? ' \n' : '  ';
          i += 2;
          continue;
        }
        out += c === '\n' ? '\n' : ' ';
        i += 1;
        if (c === quote) {
          break;
        }
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function stripHtmlComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ' '));
}

function stripImportant(rawValue) {
  return rawValue.replace(/\s*!important\s*$/i, '').trim();
}

function isZeroBorderRadius(rawValue) {
  const cleaned = stripImportant(rawValue);
  if (!cleaned) {
    return true;
  }
  const tokens = cleaned.split(/[\s/]+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => ZERO_LENGTH_PATTERN.test(token));
}

function splitTopLevel(value, separator) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let quote = null;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')' && depth > 0) {
      depth -= 1;
    } else if (ch === separator && depth === 0) {
      parts.push(value.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}

function tokenizeTopLevelWhitespace(value) {
  const tokens = [];
  let current = '';
  let depth = 0;
  let quote = null;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < value.length) {
        current += value[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') {
      depth += 1;
      current += ch;
    } else if (ch === ')' && depth > 0) {
      depth -= 1;
      current += ch;
    } else if (/\s/.test(ch) && depth === 0) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) {
    tokens.push(current);
  }
  return tokens;
}

function isAllowedBoxShadowLayer(rawLayer) {
  const layer = rawLayer.trim();
  if (!layer) {
    return false;
  }
  const tokens = tokenizeTopLevelWhitespace(layer);
  if (tokens.length === 1 && tokens[0].toLowerCase() === 'none') {
    return true;
  }

  let start = 0;
  let end = tokens.length;
  if (tokens[start]?.toLowerCase() === 'inset') {
    start += 1;
  } else if (tokens[end - 1]?.toLowerCase() === 'inset') {
    end -= 1;
  }

  const remaining = tokens.slice(start, end);
  if (remaining.length < 2) {
    return false;
  }

  // Optional color token may appear only at the start or end, never in offset/blur/spread positions.
  let lengthTokens = remaining;
  const first = remaining[0];
  const last = remaining[remaining.length - 1];
  if (!LENGTH_TOKEN_PATTERN.test(first) && COLOR_TOKEN_PATTERN.test(first)) {
    lengthTokens = remaining.slice(1);
  } else if (!LENGTH_TOKEN_PATTERN.test(last) && COLOR_TOKEN_PATTERN.test(last)) {
    lengthTokens = remaining.slice(0, -1);
  }

  if (lengthTokens.length < 2 || lengthTokens.length > 4) {
    return false;
  }
  if (!lengthTokens.every((token) => LENGTH_TOKEN_PATTERN.test(token))) {
    return false;
  }
  // Blur radius is the 3rd length token; omit it or set it to 0 for crisp hard ink/rule shadows.
  if (lengthTokens.length >= 3 && !ZERO_LENGTH_PATTERN.test(lengthTokens[2])) {
    return false;
  }
  return true;
}

function isAllowedBoxShadow(rawValue) {
  const cleaned = stripImportant(rawValue);
  if (!cleaned) {
    return false;
  }
  if (/^none$/i.test(cleaned)) {
    return true;
  }
  return splitTopLevel(cleaned, ',').every((layer) => isAllowedBoxShadowLayer(layer));
}

function toPixels(amount, unit) {
  const normalizedUnit = (unit ?? 'px').toLowerCase();
  if (normalizedUnit === 'px') {
    return amount;
  }
  if (normalizedUnit === 'rem' || normalizedUnit === 'em') {
    return amount * 16;
  }
  if (normalizedUnit === 'pt') {
    return (amount * 4) / 3;
  }
  return null;
}

function getForbiddenFontSizePx(rawValue) {
  const cleaned = stripImportant(rawValue);
  const clampMatch = /^clamp\s*\(([^,]+),/i.exec(cleaned);
  const candidate = clampMatch ? clampMatch[1].trim() : cleaned;
  const match = /^(-?(?:\d+\.?\d*|\.\d+))(px|rem|em|pt)?$/i.exec(candidate);
  if (!match) {
    return null;
  }
  const amount = Number.parseFloat(match[1]);
  const unit = match[2];
  if (!unit && amount !== 0) {
    return null;
  }
  const px = toPixels(amount, unit ?? 'px');
  if (px !== null && px < 12) {
    return px;
  }
  return null;
}

// Compute the enclosing CSS selector stack at every character offset in comment-stripped CSS.
function buildCssBlockRanges(css) {
  const stack = [];
  const gradientAllowlist = [];
  let segmentStart = 0;
  let quote = null;
  let parenDepth = 0;
  let perfRadialAllowlistUsed = false;

  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
    } else if (ch === ')' && parenDepth > 0) {
      parenDepth -= 1;
    } else if (parenDepth === 0 && ch === ';') {
      segmentStart = i + 1;
    } else if (parenDepth === 0 && ch === '{') {
      const selector = css.slice(segmentStart, i).replace(/\s+/g, ' ').trim();
      stack.push({ selector, openIndex: i });
      segmentStart = i + 1;
    } else if (parenDepth === 0 && ch === '}') {
      const block = stack.pop();
      if (block) {
        gradientAllowlist.push({
          selector: block.selector,
          depth: stack.length,
          start: block.openIndex + 1,
          end: i,
        });
      }
      segmentStart = i + 1;
    }
  }

  return {
    isAllowedPerfRadialGradient(relPath, isStylesheet, matchIndex, fnName) {
      // DESIGN.md §5.7: allowlist the single .perf radial-gradient tear-off perforation in src/styles/app.css.
      if (
        !isStylesheet ||
        relPath !== APP_CSS_REL_PATH ||
        perfRadialAllowlistUsed ||
        fnName.toLowerCase() !== 'radial-gradient'
      ) {
        return false;
      }
      const enclosing = gradientAllowlist.find(
        (range) => range.start <= matchIndex && matchIndex < range.end,
      );
      if (enclosing && enclosing.depth === 0 && enclosing.selector === '.perf') {
        perfRadialAllowlistUsed = true;
        return true;
      }
      return false;
    },
  };
}

function lintCssContent(relPath, cssContent, lineOffset, isStylesheet, isTokenFile, violations) {
  const cleaned = stripCssComments(cssContent);
  const cleanedNoStrings = stripCssStrings(cleaned);
  const blockTracker = buildCssBlockRanges(cleaned);

  FORBIDDEN_ADBLOCK_CSS_SELECTOR_PATTERN.lastIndex = 0;
  let adClassMatch;
  while ((adClassMatch = FORBIDDEN_ADBLOCK_CSS_SELECTOR_PATTERN.exec(cleanedNoStrings)) !== null) {
    pushViolation(
      violations,
      relPath,
      lineOffset + getLineNumber(cleanedNoStrings, adClassMatch.index) - 1,
      'forbidden-adblock-class',
      adClassMatch[0],
      'ad-* CSS class triggers ad-blocker cosmetic filters such as ##.ad-card; use a neutral prefix like entry-* (DESIGN.md §10)',
    );
  }

  // @apply utilities in stylesheets / inline <style>
  const applyPattern = /@apply\s+([^;}{]+);/gi;
  let applyMatch;
  while ((applyMatch = applyPattern.exec(cleaned)) !== null) {
    const valueOffset = applyMatch.index + applyMatch[0].indexOf(applyMatch[1]);
    checkClassTokens(
      relPath,
      applyMatch[1],
      lineOffset + getLineNumber(cleaned, valueOffset) - 1,
      violations,
    );
  }

  BORDER_RADIUS_DECL_PATTERN.lastIndex = 0;
  let match;
  while ((match = BORDER_RADIUS_DECL_PATTERN.exec(cleaned)) !== null) {
    if (!isZeroBorderRadius(match[1])) {
      pushViolation(
        violations,
        relPath,
        lineOffset + getLineNumber(cleaned, match.index) - 1,
        'forbidden-border-radius',
        match[0].trim(),
        'non-zero CSS border-radius is forbidden (DESIGN.md §1, §4, §10)',
      );
    }
  }

  BOX_SHADOW_DECL_PATTERN.lastIndex = 0;
  while ((match = BOX_SHADOW_DECL_PATTERN.exec(cleaned)) !== null) {
    if (!isAllowedBoxShadow(match[1])) {
      pushViolation(
        violations,
        relPath,
        lineOffset + getLineNumber(cleaned, match.index) - 1,
        'forbidden-box-shadow',
        match[0].trim(),
        'soft box-shadow is forbidden; only none or crisp 0-blur hard offsets are allowed (DESIGN.md §1, §5.5, §10)',
      );
    }
  }

  if (!isTokenFile) {
    COLOR_FN_PATTERN.lastIndex = 0;
    while ((match = COLOR_FN_PATTERN.exec(cleaned)) !== null) {
      pushViolation(
        violations,
        relPath,
        lineOffset + getLineNumber(cleaned, match.index) - 1,
        'raw-color-fn',
        match[0],
        'rgb()/rgba()/hsl()/hsla()/oklch() colour literal outside src/styles/tokens.css (DESIGN.md §2, §10)',
      );
    }
  }

  CSS_GRADIENT_PATTERN.lastIndex = 0;
  while ((match = CSS_GRADIENT_PATTERN.exec(cleaned)) !== null) {
    const fnName = match[0].replace(/\s*\($/, '');
    if (!blockTracker.isAllowedPerfRadialGradient(relPath, isStylesheet, match.index, fnName)) {
      pushViolation(
        violations,
        relPath,
        lineOffset + getLineNumber(cleaned, match.index) - 1,
        'forbidden-css-gradient',
        fnName,
        'raw CSS gradient is forbidden outside the single .perf radial-gradient in src/styles/app.css (DESIGN.md §1, §5.7, §10)',
      );
    }
  }

  FONT_SIZE_DECL_PATTERN.lastIndex = 0;
  while ((match = FONT_SIZE_DECL_PATTERN.exec(cleaned)) !== null) {
    if (getForbiddenFontSizePx(match[1]) !== null) {
      pushViolation(
        violations,
        relPath,
        lineOffset + getLineNumber(cleaned, match.index) - 1,
        'forbidden-font-size',
        match[0].trim(),
        'font-size below 12px is forbidden (DESIGN.md §3, §10)',
      );
    }
  }

  CSS_OUTLINE_NONE_PATTERN.lastIndex = 0;
  while ((match = CSS_OUTLINE_NONE_PATTERN.exec(cleaned)) !== null) {
    pushViolation(
      violations,
      relPath,
      lineOffset + getLineNumber(cleaned, match.index) - 1,
      'forbidden-outline-none',
      match[0].trim(),
      'outline: none/0 is forbidden; preserve visible focus rings (DESIGN.md §8, §10)',
    );
  }

  EXTERNAL_CSS_URL_PATTERN.lastIndex = 0;
  while ((match = EXTERNAL_CSS_URL_PATTERN.exec(cleaned)) !== null) {
    if (!ALLOWED_XML_NAMESPACES.has(match[1])) {
      pushViolation(
        violations,
        relPath,
        lineOffset + getLineNumber(cleaned, match.index) - 1,
        'forbidden-external-url',
        match[1],
        'external URL in CSS is forbidden; self-host all fonts and stylesheets (ADR 0007, DESIGN.md §3)',
      );
    }
  }

  EXTERNAL_CSS_IMPORT_PATTERN.lastIndex = 0;
  while ((match = EXTERNAL_CSS_IMPORT_PATTERN.exec(cleaned)) !== null) {
    pushViolation(
      violations,
      relPath,
      lineOffset + getLineNumber(cleaned, match.index) - 1,
      'forbidden-external-url',
      match[1],
      'external @import URL is forbidden; self-host all fonts and stylesheets (ADR 0007, DESIGN.md §3)',
    );
  }
}

function stripTailwindVariantPrefixes(token) {
  let bracketDepth = 0;
  let lastColon = -1;
  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i];
    if (ch === '[') {
      bracketDepth += 1;
    } else if (ch === ']' && bracketDepth > 0) {
      bracketDepth -= 1;
    } else if (ch === ':' && bracketDepth === 0) {
      lastColon = i;
    }
  }
  return token.slice(lastColon + 1).replace(/^!/, '');
}

function checkClassTokens(relPath, classString, lineNo, violations) {
  const tokens = classString.split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    const utility = stripTailwindVariantPrefixes(token);
    const bareRule = BARE_UTILITY_MESSAGES[utility];
    if (bareRule) {
      pushViolation(violations, relPath, lineNo, bareRule[0], token, bareRule[1]);
    }
    if (FORBIDDEN_ADBLOCK_CLASS_PATTERN.test(utility)) {
      pushViolation(
        violations,
        relPath,
        lineNo,
        'forbidden-adblock-class',
        token,
        'ad-* CSS class triggers ad-blocker cosmetic filters such as ##.ad-card; use a neutral prefix like entry-* (DESIGN.md §10)',
      );
    }
  }
}

function readQuotedString(content, startIndex) {
  const quote = content[startIndex];
  const chunkStart = startIndex + 1;
  let i = chunkStart;
  while (i < content.length) {
    if (content[i] === '\\') {
      i += 2;
      continue;
    }
    if (content[i] === quote) {
      return { text: content.slice(chunkStart, i), offset: chunkStart, nextIndex: i + 1 };
    }
    i += 1;
  }
  return { text: content.slice(chunkStart), offset: chunkStart, nextIndex: content.length };
}

function readTemplateChunks(content, startIndex) {
  const chunks = [];
  let i = startIndex + 1;
  let segStart = i;
  while (i < content.length) {
    if (content[i] === '\\') {
      i += 2;
      continue;
    }
    if (content[i] === '$' && content[i + 1] === '{') {
      chunks.push({ text: content.slice(segStart, i), offset: segStart });
      const inner = extractStringChunksFromJsExpression(content, i + 2, '{', '}');
      chunks.push(...inner.chunks);
      i = inner.nextIndex;
      segStart = i;
      continue;
    }
    if (content[i] === '`') {
      chunks.push({ text: content.slice(segStart, i), offset: segStart });
      return { chunks, nextIndex: i + 1 };
    }
    i += 1;
  }
  chunks.push({ text: content.slice(segStart), offset: segStart });
  return { chunks, nextIndex: content.length };
}

function extractStringChunksFromJsExpression(content, startIndex, openChar, closeChar) {
  const chunks = [];
  let depth = 1;
  let i = startIndex;
  while (i < content.length && depth > 0) {
    const ch = content[i];
    if (ch === '"' || ch === "'") {
      const quoted = readQuotedString(content, i);
      chunks.push({ text: quoted.text, offset: quoted.offset });
      i = quoted.nextIndex;
      continue;
    }
    if (ch === '`') {
      const tpl = readTemplateChunks(content, i);
      chunks.push(...tpl.chunks);
      i = tpl.nextIndex;
      continue;
    }
    if (ch === openChar) {
      depth += 1;
    } else if (ch === closeChar) {
      depth -= 1;
    }
    i += 1;
  }
  return { chunks, nextIndex: i };
}

function lintBareClassUtilities(relPath, content, violations) {
  const attrPattern =
    /(?<![a-zA-Z0-9_$])(?:className|class|[a-z][a-zA-Z0-9_$]*Class|[a-zA-Z_$]*classes)\s*[:=]\s*/g;
  let match;
  while ((match = attrPattern.exec(content)) !== null) {
    const lineStart = content.lastIndexOf('\n', match.index) + 1;
    if (isPureCommentLine(content.slice(lineStart, match.index + 1))) {
      continue;
    }
    const valueStart = match.index + match[0].length;
    const opener = content[valueStart];
    if (opener === '"' || opener === "'") {
      const quoted = readQuotedString(content, valueStart);
      checkClassTokens(relPath, quoted.text, getLineNumber(content, quoted.offset), violations);
    } else if (opener === '`') {
      const tpl = readTemplateChunks(content, valueStart);
      for (const chunk of tpl.chunks) {
        checkClassTokens(relPath, chunk.text, getLineNumber(content, chunk.offset), violations);
      }
    } else if (opener === '{') {
      const expr = extractStringChunksFromJsExpression(content, valueStart + 1, '{', '}');
      for (const chunk of expr.chunks) {
        checkClassTokens(relPath, chunk.text, getLineNumber(content, chunk.offset), violations);
      }
    } else if (opener === '[') {
      const expr = extractStringChunksFromJsExpression(content, valueStart + 1, '[', ']');
      for (const chunk of expr.chunks) {
        checkClassTokens(relPath, chunk.text, getLineNumber(content, chunk.offset), violations);
      }
    }
  }
}

export function lintFile(rawRelPath, content) {
  const relPath = normalizeRelPath(rawRelPath);
  const ext = path.extname(relPath);
  const isTokenFile = relPath === TOKEN_CSS_REL_PATH;
  const isCss = CSS_EXTENSIONS.has(ext);
  const isHtml = HTML_EXTENSIONS.has(ext);
  const isJs = JS_EXTENSIONS.has(ext);

  const violations = [];
  const lines = content.split('\n');

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const lineNo = i + 1;
    const commentLine = isPureCommentLine(line);

    if (!commentLine) {
      for (const rule of UTILITY_LINE_RULES) {
        rule.pattern.lastIndex = 0;
        let match;
        while ((match = rule.pattern.exec(line)) !== null) {
          pushViolation(violations, relPath, lineNo, rule.name, match[0], rule.message);
        }
      }

      TAILWIND_FONT_SIZE_PATTERN.lastIndex = 0;
      let fontSizeMatch;
      while ((fontSizeMatch = TAILWIND_FONT_SIZE_PATTERN.exec(line)) !== null) {
        const px = toPixels(Number.parseFloat(fontSizeMatch[1]), fontSizeMatch[2]);
        if (px !== null && px < 12) {
          pushViolation(
            violations,
            relPath,
            lineNo,
            'forbidden-font-size',
            fontSizeMatch[0],
            'font size below 12px is forbidden (DESIGN.md §3, §10)',
          );
        }
      }
    }

    if (!isTokenFile) {
      HEX_COLOR_PATTERN.lastIndex = 0;
      let hexMatch;
      while ((hexMatch = HEX_COLOR_PATTERN.exec(line)) !== null) {
        pushViolation(
          violations,
          relPath,
          lineNo,
          'raw-hex',
          hexMatch[0],
          'raw hex colour outside src/styles/tokens.css (DESIGN.md §2, §10)',
        );
      }
    }

    EMOJI_PATTERN.lastIndex = 0;
    let emojiMatch;
    while ((emojiMatch = EMOJI_PATTERN.exec(line)) !== null) {
      if (!ALLOWED_PRINTER_GLYPHS.has(emojiMatch[0])) {
        pushViolation(
          violations,
          relPath,
          lineNo,
          'forbidden-emoji',
          emojiMatch[0],
          'emoji is forbidden in frontend source (DESIGN.md §6, §10)',
        );
      }
    }

    if (line.includes(EMOJI_PRESENTATION_SELECTOR)) {
      pushViolation(
        violations,
        relPath,
        lineNo,
        'emoji-selector',
        'U+FE0F',
        'U+FE0F presentation selector is forbidden (DESIGN.md §6)',
      );
    }

    if (isJs && !commentLine) {
      let match;
      INLINE_BORDER_RADIUS_PATTERN.lastIndex = 0;
      while ((match = INLINE_BORDER_RADIUS_PATTERN.exec(line)) !== null) {
        const value = match[1] ?? match[2] ?? '';
        if (!isZeroBorderRadius(value)) {
          pushViolation(
            violations,
            relPath,
            lineNo,
            'forbidden-border-radius',
            match[0],
            'non-zero inline borderRadius is forbidden (DESIGN.md §1, §4, §10)',
          );
        }
      }

      INLINE_BOX_SHADOW_PATTERN.lastIndex = 0;
      while ((match = INLINE_BOX_SHADOW_PATTERN.exec(line)) !== null) {
        if (!isAllowedBoxShadow(match[1])) {
          pushViolation(
            violations,
            relPath,
            lineNo,
            'forbidden-box-shadow',
            match[0],
            'soft inline boxShadow is forbidden; only none or crisp 0-blur hard offsets are allowed (DESIGN.md §1, §5.5, §10)',
          );
        }
      }

      if (!isTokenFile) {
        COLOR_FN_PATTERN.lastIndex = 0;
        while ((match = COLOR_FN_PATTERN.exec(line)) !== null) {
          pushViolation(
            violations,
            relPath,
            lineNo,
            'raw-color-fn',
            match[0],
            'rgb()/rgba()/hsl()/hsla()/oklch() colour literal outside src/styles/tokens.css (DESIGN.md §2, §10)',
          );
        }
      }

      CSS_GRADIENT_PATTERN.lastIndex = 0;
      while ((match = CSS_GRADIENT_PATTERN.exec(line)) !== null) {
        pushViolation(
          violations,
          relPath,
          lineNo,
          'forbidden-css-gradient',
          match[0].replace(/\s*\($/, ''),
          'raw CSS gradient is forbidden outside the single .perf radial-gradient in src/styles/app.css (DESIGN.md §1, §5.7, §10)',
        );
      }

      INLINE_FONT_SIZE_PATTERN.lastIndex = 0;
      while ((match = INLINE_FONT_SIZE_PATTERN.exec(line)) !== null) {
        const raw = match[1] ?? `${match[2]}px`;
        if (getForbiddenFontSizePx(raw) !== null) {
          pushViolation(
            violations,
            relPath,
            lineNo,
            'forbidden-font-size',
            match[0],
            'inline fontSize below 12px is forbidden (DESIGN.md §3, §10)',
          );
        }
      }

      INLINE_OUTLINE_NONE_PATTERN.lastIndex = 0;
      while ((match = INLINE_OUTLINE_NONE_PATTERN.exec(line)) !== null) {
        pushViolation(
          violations,
          relPath,
          lineNo,
          'forbidden-outline-none',
          match[0],
          'outline: none/0 is forbidden; preserve visible focus rings (DESIGN.md §8, §10)',
        );
      }

      EXTERNAL_CDN_JS_PATTERN.lastIndex = 0;
      while ((match = EXTERNAL_CDN_JS_PATTERN.exec(line)) !== null) {
        pushViolation(
          violations,
          relPath,
          lineNo,
          'forbidden-external-url',
          match[1],
          'external font/CDN URL is forbidden; self-host all assets (ADR 0007, DESIGN.md §3)',
        );
      }

      EXTERNAL_ASSET_JS_PATTERN.lastIndex = 0;
      while ((match = EXTERNAL_ASSET_JS_PATTERN.exec(line)) !== null) {
        pushViolation(
          violations,
          relPath,
          lineNo,
          'forbidden-external-url',
          match[1],
          'external font/stylesheet URL is forbidden; self-host all assets (ADR 0007, DESIGN.md §3)',
        );
      }

      EXTERNAL_CSS_URL_PATTERN.lastIndex = 0;
      while ((match = EXTERNAL_CSS_URL_PATTERN.exec(line)) !== null) {
        if (!ALLOWED_XML_NAMESPACES.has(match[1])) {
          pushViolation(
            violations,
            relPath,
            lineNo,
            'forbidden-external-url',
            match[1],
            'external url() reference is forbidden; self-host all fonts and stylesheets (ADR 0007, DESIGN.md §3)',
          );
        }
      }
    }
  }

  if (isCss) {
    lintCssContent(relPath, content, 1, true, isTokenFile, violations);
  } else if (isHtml) {
    const htmlNoComments = stripHtmlComments(content);
    const styleBlockPattern = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
    let styleMatch;
    while ((styleMatch = styleBlockPattern.exec(htmlNoComments)) !== null) {
      const innerStart = styleMatch.index + styleMatch[0].indexOf(styleMatch[1]);
      const startLine = getLineNumber(htmlNoComments, innerStart);
      lintCssContent(relPath, styleMatch[1], startLine, false, false, violations);
    }

    const htmlNoStyles = htmlNoComments.replace(
      /<style\b[^>]*>[\s\S]*?<\/style>/gi,
      (block) => block.replace(/[^\n]/g, ' '),
    );
    let match;
    EXTERNAL_HTML_ATTR_PATTERN.lastIndex = 0;
    while ((match = EXTERNAL_HTML_ATTR_PATTERN.exec(htmlNoStyles)) !== null) {
      pushViolation(
        violations,
        relPath,
        getLineNumber(htmlNoStyles, match.index),
        'forbidden-external-url',
        match[1],
        'external URL in HTML href/src is forbidden; self-host all assets (ADR 0007, DESIGN.md §3)',
      );
    }

    EXTERNAL_CSS_URL_PATTERN.lastIndex = 0;
    while ((match = EXTERNAL_CSS_URL_PATTERN.exec(htmlNoStyles)) !== null) {
      if (!ALLOWED_XML_NAMESPACES.has(match[1])) {
        pushViolation(
          violations,
          relPath,
          getLineNumber(htmlNoStyles, match.index),
          'forbidden-external-url',
          match[1],
          'external url() reference in HTML is forbidden; self-host all assets (ADR 0007, DESIGN.md §3)',
        );
      }
    }

    // Inline style="..." declarations in HTML elements.
    const inlineStyleAttrPattern = /\bstyle\s*=\s*['"]([^'"]+)['"]/gi;
    while ((match = inlineStyleAttrPattern.exec(htmlNoStyles)) !== null) {
      const valueOffset = match.index + match[0].indexOf(match[1]);
      lintCssContent(
        relPath,
        match[1],
        getLineNumber(htmlNoStyles, valueOffset),
        false,
        false,
        violations,
      );
    }

    lintBareClassUtilities(relPath, htmlNoStyles, violations);
  } else if (isJs) {
    lintBareClassUtilities(relPath, content, violations);
  }

  return violations;
}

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

function runCli() {
  const files = [INDEX_HTML_PATH];
  collectFiles(SRC_DIR, files);

  const violations = [];
  for (const filePath of files) {
    const relPath = path.relative(FRONTEND_ROOT, filePath);
    const content = readFileSync(filePath, 'utf8');
    violations.push(...lintFile(relPath, content));
  }

  if (violations.length > 0) {
    console.error(`Design lint failed with ${violations.length} violation(s):`);
    for (const violation of violations) {
      console.error(`  ${violation}`);
    }
    process.exit(1);
  }

  console.log(`Design lint passed (${files.length} files scanned).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
