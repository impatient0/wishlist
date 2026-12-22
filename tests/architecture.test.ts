import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { ERROR_STATUS_CODES } from '../src/lib/errors.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SRC_DIR = path.join(REPO_ROOT, 'src');
const TESTS_DIR = path.join(REPO_ROOT, 'tests');
const MODULES_DIR = path.join(SRC_DIR, 'modules');
const MIGRATIONS_DIR = path.join(SRC_DIR, 'db', 'migrations');

const MODULE_OWNED_TABLES: Readonly<Record<string, readonly string[]>> = {
  auth: ['owner_sessions'],
  fx: ['fx_rates', 'fx_metadata'],
  groups: ['item_groups'],
  items: ['items', 'item_tags'],
  reservations: ['visitor_sessions', 'visitor_cookie_tokens', 'reservations'],
  views: ['views', 'view_filter_tags', 'view_item_overrides'],
};

const FASTIFY_INSTANCE_RECEIVERS = new Set(['app', 'fastify', 'server']);
const FASTIFY_REQUEST_RECEIVERS = new Set(['request', 'req']);
const ERROR_CODES = new Set(Object.keys(ERROR_STATUS_CODES));
const UPPER_SNAKE_CODE_PATTERN = /^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/;
const SQL_STATEMENT_KEYWORD_PATTERN = /\b(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/i;
const SQL_TABLE_REF_PATTERN =
  /\b(?:FROM|INTO|UPDATE|JOIN|TABLE|REFERENCES)\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?([a-zA-Z_][a-zA-Z0-9_]*)/gi;

function toRelativePosix(filePath: string): string {
  return path.relative(REPO_ROOT, filePath).split(path.sep).join('/');
}

function listTsFilesRecursive(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listTsFilesRecursive(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function parseSourceFile(filePath: string): ts.SourceFile {
  const text = readFileSync(filePath, 'utf8');
  return ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function lineNumber(sourceFile: ts.SourceFile, node: ts.Node): number {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
}

function getPropertyNameText(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) {
    return name.text;
  }
  return null;
}

function isStringLikeLiteral(node: ts.Node): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
}

function isInsideModuleAugmentation(node: ts.Node): boolean {
  let current: ts.Node | undefined = node.parent;
  while (current !== undefined) {
    if (ts.isModuleDeclaration(current) || ts.isTypeNode(current)) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

function isAssignmentTarget(node: ts.Node): boolean {
  const parent = node.parent;
  if (parent === undefined) {
    return false;
  }
  return (
    ts.isBinaryExpression(parent) &&
    parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    parent.left === node
  );
}

function isMatchingReceiver(expr: ts.Expression, kind: 'decorate' | 'decorateRequest'): boolean {
  if (ts.isIdentifier(expr)) {
    return kind === 'decorate'
      ? FASTIFY_INSTANCE_RECEIVERS.has(expr.text)
      : FASTIFY_REQUEST_RECEIVERS.has(expr.text);
  }
  if (kind === 'decorateRequest' && ts.isPropertyAccessExpression(expr)) {
    return FASTIFY_REQUEST_RECEIVERS.has(expr.name.text);
  }
  return false;
}

function collectMigrationTables(): Set<string> {
  const tables = new Set<string>();
  const sqlFiles = readdirSync(MIGRATIONS_DIR)
    .filter((entry) => entry.endsWith('.sql'))
    .sort();
  assert.ok(sqlFiles.length > 0, 'Expected at least one SQL migration file');

  for (const file of sqlFiles) {
    const sql = readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8').replace(/--.*$/gm, '');
    const createTablePattern = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z_][a-zA-Z0-9_]*)/gi;
    for (const match of sql.matchAll(createTablePattern)) {
      const table = match[1]?.toLowerCase();
      if (table !== undefined && table !== 'schema_migrations') {
        tables.add(table);
      }
    }
  }
  return tables;
}

function collectVariableInitializers(sourceFile: ts.SourceFile): Map<string, ts.Expression[]> {
  const map = new Map<string, ts.Expression[]>();
  function visit(node: ts.Node): void {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
      const existing = map.get(node.name.text);
      if (existing !== undefined) {
        existing.push(node.initializer);
      } else {
        map.set(node.name.text, [node.initializer]);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return map;
}

function extractSqlFragments(
  node: ts.Expression,
  varInitializers: Map<string, ts.Expression[]>,
  visited = new Set<ts.Node>(),
): string[] {
  if (visited.has(node)) {
    return [];
  }
  visited.add(node);

  if (isStringLikeLiteral(node)) {
    return [node.text];
  }
  if (ts.isTemplateExpression(node)) {
    const parts = [node.head.text];
    for (const span of node.templateSpans) {
      parts.push(...extractSqlFragments(span.expression, varInitializers, visited));
      parts.push(span.literal.text);
    }
    return [parts.join(' ')];
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = extractSqlFragments(node.left, varInitializers, visited);
    const right = extractSqlFragments(node.right, varInitializers, visited);
    return [`${left.join(' ')} ${right.join(' ')}`];
  }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
    return extractSqlFragments(node.expression, varInitializers, visited);
  }
  if (ts.isIdentifier(node)) {
    const initializers = varInitializers.get(node.text);
    if (initializers !== undefined) {
      return initializers.flatMap((init) => extractSqlFragments(init, varInitializers, visited));
    }
  }
  return [];
}

describe('backend architecture and determinism guardrails', () => {
  it('requires every runMigrations() call in tests/*.test.ts to pass clock', () => {
    const testFiles = readdirSync(TESTS_DIR)
      .filter((entry) => entry.endsWith('.test.ts'))
      .sort()
      .map((entry) => path.join(TESTS_DIR, entry));
    assert.ok(testFiles.length > 0, 'Expected test files under tests/');

    let totalCalls = 0;
    const violations: string[] = [];

    for (const filePath of testFiles) {
      const sourceFile = parseSourceFile(filePath);
      function visit(node: ts.Node): void {
        if (ts.isCallExpression(node)) {
          const isRunMigrations =
            (ts.isIdentifier(node.expression) && node.expression.text === 'runMigrations') ||
            (ts.isPropertyAccessExpression(node.expression) &&
              node.expression.name.text === 'runMigrations');
          if (isRunMigrations) {
            totalCalls++;
            const optionsArg = node.arguments[1];
            const hasClock =
              optionsArg !== undefined &&
              ts.isObjectLiteralExpression(optionsArg) &&
              optionsArg.properties.some((prop) => {
                if (ts.isShorthandPropertyAssignment(prop)) {
                  return prop.name.text === 'clock';
                }
                if (ts.isPropertyAssignment(prop)) {
                  return getPropertyNameText(prop.name) === 'clock';
                }
                return false;
              });
            if (!hasClock) {
              violations.push(`${toRelativePosix(filePath)}:${lineNumber(sourceFile, node)}`);
            }
          }
        }
        ts.forEachChild(node, visit);
      }
      visit(sourceFile);
    }

    assert.ok(totalCalls > 0, 'Expected at least one runMigrations() call in tests/*.test.ts');
    assert.deepEqual(violations, [], `runMigrations() calls missing explicit clock:\n${violations.join('\n')}`);
  });

  it('requires every app.decorate and app.decorateRequest property in src/ to have a production consumer', () => {
    const srcFiles = listTsFilesRecursive(SRC_DIR);
    const parsedFiles = srcFiles.map((filePath) => parseSourceFile(filePath));

    interface Decoration {
      kind: 'decorate' | 'decorateRequest';
      propName: string;
      location: string;
    }

    const decorations: Decoration[] = [];
    const dynamicDecorations: string[] = [];

    for (const sourceFile of parsedFiles) {
      function visit(node: ts.Node): void {
        if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          (node.expression.name.text === 'decorate' || node.expression.name.text === 'decorateRequest')
        ) {
          const kind = node.expression.name.text;
          const firstArg = node.arguments[0];
          const location = `${toRelativePosix(sourceFile.fileName)}:${lineNumber(sourceFile, node)}`;
          if (firstArg !== undefined && isStringLikeLiteral(firstArg)) {
            decorations.push({ kind, propName: firstArg.text, location });
          } else {
            dynamicDecorations.push(location);
          }
        }
        ts.forEachChild(node, visit);
      }
      visit(sourceFile);
    }

    assert.deepEqual(dynamicDecorations, [], `Non-literal decorator names:\n${dynamicDecorations.join('\n')}`);
    assert.ok(decorations.length > 0, 'Expected at least one Fastify decoration in src/');

    const unconsumed: string[] = [];

    for (const decoration of decorations) {
      let hasConsumer = false;
      for (const sourceFile of parsedFiles) {
        function visit(node: ts.Node): void {
          if (hasConsumer || isInsideModuleAugmentation(node)) {
            return;
          }
          if (
            ts.isPropertyAccessExpression(node) &&
            node.name.text === decoration.propName &&
            isMatchingReceiver(node.expression, decoration.kind) &&
            !isAssignmentTarget(node)
          ) {
            hasConsumer = true;
            return;
          }
          if (
            ts.isVariableDeclaration(node) &&
            ts.isObjectBindingPattern(node.name) &&
            node.initializer !== undefined &&
            isMatchingReceiver(node.initializer, decoration.kind) &&
            node.name.elements.some((el) => {
              const key = el.propertyName ?? el.name;
              return ts.isIdentifier(key) && key.text === decoration.propName;
            })
          ) {
            hasConsumer = true;
            return;
          }
          ts.forEachChild(node, visit);
        }
        visit(sourceFile);
        if (hasConsumer) {
          break;
        }
      }

      if (!hasConsumer) {
        unconsumed.push(`${decoration.kind}('${decoration.propName}') at ${decoration.location}`);
      }
    }

    assert.deepEqual(
      unconsumed,
      [],
      `Fastify decorators without production consumers in src/:\n${unconsumed.join('\n')}`,
    );
  });

  it('forbids inline code: error literals in src/modules/*/routes.ts outside AppError / ERROR_STATUS_CODES', () => {
    const moduleNames = readdirSync(MODULES_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    const routeFiles = moduleNames
      .map((mod) => path.join(MODULES_DIR, mod, 'routes.ts'))
      .filter((filePath) => existsSync(filePath));
    assert.ok(routeFiles.length > 0, 'Expected module routes.ts files');

    const violations: string[] = [];

    for (const filePath of routeFiles) {
      const sourceFile = parseSourceFile(filePath);
      function hasErrorAncestor(node: ts.Node): boolean {
        let current: ts.Node | undefined = node.parent;
        while (current !== undefined) {
          if (ts.isPropertyAssignment(current) && getPropertyNameText(current.name) === 'error') {
            return true;
          }
          current = current.parent;
        }
        return false;
      }

      function visit(node: ts.Node): void {
        if (ts.isPropertyAssignment(node) && getPropertyNameText(node.name) === 'code') {
          const isErrorLiteral =
            hasErrorAncestor(node) ||
            (isStringLikeLiteral(node.initializer) &&
              (ERROR_CODES.has(node.initializer.text) ||
                UPPER_SNAKE_CODE_PATTERN.test(node.initializer.text)));
          if (isErrorLiteral) {
            violations.push(`${toRelativePosix(filePath)}:${lineNumber(sourceFile, node)}`);
          }
        }
        ts.forEachChild(node, visit);
      }
      visit(sourceFile);
    }

    assert.deepEqual(
      violations,
      [],
      `Inline error code literals found in module routes:\n${violations.join('\n')}`,
    );
  });

  it('forbids src/modules/*/repository.ts from executing SQL against another module\'s tables', () => {
    const schemaTables = collectMigrationTables();
    const ownedTableToModule = new Map<string, string>();
    for (const [mod, tables] of Object.entries(MODULE_OWNED_TABLES)) {
      for (const table of tables) {
        assert.equal(
          ownedTableToModule.has(table),
          false,
          `Table "${table}" assigned to multiple modules`,
        );
        ownedTableToModule.set(table, mod);
      }
    }

    assert.deepEqual(
      [...ownedTableToModule.keys()].sort(),
      [...schemaTables].sort(),
      'MODULE_OWNED_TABLES must match all tables declared in src/db/migrations/*.sql',
    );

    const moduleNames = readdirSync(MODULES_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    const repoEntries = moduleNames
      .map((mod) => ({ mod, filePath: path.join(MODULES_DIR, mod, 'repository.ts') }))
      .filter(({ filePath }) => existsSync(filePath));
    assert.ok(repoEntries.length > 0, 'Expected module repository.ts files');

    const violations: string[] = [];

    for (const { mod, filePath } of repoEntries) {
      const ownedTables = new Set(MODULE_OWNED_TABLES[mod] ?? []);
      assert.ok(ownedTables.size > 0, `Missing table ownership entry for module "${mod}"`);

      const sourceFile = parseSourceFile(filePath);
      const varInitializers = collectVariableInitializers(sourceFile);

      function checkSqlText(sql: string, node: ts.Node): void {
        SQL_TABLE_REF_PATTERN.lastIndex = 0;
        for (const match of sql.matchAll(SQL_TABLE_REF_PATTERN)) {
          const table = match[1]?.toLowerCase();
          if (table !== undefined && schemaTables.has(table) && !ownedTables.has(table)) {
            const owner = ownedTableToModule.get(table) ?? 'unknown';
            violations.push(
              `${toRelativePosix(filePath)}:${lineNumber(sourceFile, node)} references "${table}" (owned by "${owner}")`,
            );
          }
        }
      }

      function visit(node: ts.Node): void {
        if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          (node.expression.name.text === 'prepare' || node.expression.name.text === 'exec')
        ) {
          const arg = node.arguments[0];
          if (arg !== undefined) {
            for (const sql of extractSqlFragments(arg, varInitializers)) {
              checkSqlText(sql, node);
            }
          }
        } else if (
          (isStringLikeLiteral(node) || ts.isTemplateExpression(node)) &&
          !isInsideModuleAugmentation(node)
        ) {
          for (const sql of extractSqlFragments(node, varInitializers)) {
            if (SQL_STATEMENT_KEYWORD_PATTERN.test(sql)) {
              checkSqlText(sql, node);
            }
          }
        }
        ts.forEachChild(node, visit);
      }
      visit(sourceFile);
    }

    assert.deepEqual(
      violations,
      [],
      `Cross-module SQL references found in repositories:\n${violations.join('\n')}`,
    );
  });
});
