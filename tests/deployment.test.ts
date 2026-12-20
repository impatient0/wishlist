import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
}

function findIpv4Literals(text: string): string[] {
  return text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) ?? [];
}

describe('deployment configuration (ADR 0002)', () => {
  it('defines a multi-stage node:24-bookworm-slim Dockerfile running as non-root 10001:10001', () => {
    const dockerfile = readRepoFile('Dockerfile');
    const fromLines = dockerfile
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('FROM '));

    assert.equal(fromLines.length, 2, 'expected builder and runtime stages');
    assert.match(fromLines[0] ?? '', /^FROM node:24-bookworm-slim AS builder$/);
    assert.match(fromLines[1] ?? '', /^FROM node:24-bookworm-slim AS runtime$/);

    const builderStage = dockerfile.split(/^FROM node:24-bookworm-slim AS runtime$/m)[0] ?? '';
    const runtimeStage = dockerfile.split(/^FROM node:24-bookworm-slim AS runtime$/m)[1] ?? '';

    assert.match(builderStage, /\bnpm ci\b/);
    assert.match(builderStage, /\bnpm run build\b/);
    assert.match(builderStage, /\bnpm prune --omit=dev\b/);
    assert.match(builderStage, /WORKDIR \/app\/frontend/);
    assert.match(builderStage, /COPY frontend\/package\.json frontend\/package-lock\.json \.\//);
    assert.match(builderStage, /COPY frontend\/ \.\//);
    assert.doesNotMatch(builderStage, /NODE_ENV=production/);

    assert.match(runtimeStage, /NODE_ENV=production/);
    assert.match(runtimeStage, /HOST=0\.0\.0\.0/);
    assert.match(runtimeStage, /PORT=3000/);
    assert.match(runtimeStage, /DATA_DIR=\/app\/data/);
    assert.match(runtimeStage, /groupadd\b.*--gid 10001\b.*\bapp\b/);
    assert.match(runtimeStage, /useradd\b.*--uid 10001\b.*--gid 10001\b.*\bapp\b/);
    assert.match(runtimeStage, /mkdir -p \/app\/data/);
    assert.match(runtimeStage, /chown -R 10001:10001 \/app\/data/);
    assert.match(runtimeStage, /^COPY --from=builder \/app\/package\.json \.\/package\.json$/m);
    assert.match(runtimeStage, /^COPY --from=builder \/app\/node_modules \.\/node_modules$/m);
    assert.match(runtimeStage, /^COPY --from=builder \/app\/dist \.\/dist$/m);
    assert.match(
      runtimeStage,
      /^COPY --from=builder \/app\/frontend\/dist \.\/frontend\/dist$/m,
    );
    assert.doesNotMatch(runtimeStage, /COPY\s+(?:--from=builder\s+)?\/app\/(?:src|tests|data|\.env)\b/);
    assert.match(runtimeStage, /^USER 10001:10001$/m);
    assert.match(runtimeStage, /^EXPOSE 3000$/m);
    assert.match(runtimeStage, /^HEALTHCHECK\b/m);
    assert.match(runtimeStage, /fetch\('http:\/\/127\.0\.0\.1:.*\/health'\)/);
    assert.doesNotMatch(runtimeStage, /\b(?:curl|wget)\b/);
    assert.match(runtimeStage, /^CMD \["node", "dist\/index\.js"\]$/m);
  });

  it('excludes secrets, local state, build outputs, and non-runtime directories in .dockerignore', () => {
    const entries = new Set(
      readRepoFile('.dockerignore')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith('#')),
    );

    for (const required of [
      '.git',
      '.worktrees',
      '.local',
      '.rig',
      'node_modules',
      'dist',
      'frontend/node_modules',
      'frontend/dist',
      'data',
      '.env',
      '.env.*',
      'tests',
      'docs',
      '*.log',
    ]) {
      assert.equal(entries.has(required), true, `missing .dockerignore entry: ${required}`);
    }
  });

  it('configures compose.yaml with loopback binding, /app/data volume, required env vars, and Node healthcheck', () => {
    const compose = readRepoFile('compose.yaml');

    assert.match(compose, /image:\s*ghcr\.io\/\$\{GHCR_IMAGE:-impatient0\/wishlist\}:latest/);
    assert.match(compose, /restart:\s*unless-stopped/);
    assert.match(compose, /-\s*"127\.0\.0\.1:\$\{APP_PORT:-3001\}:3000"/);
    assert.match(compose, /-\s*"\.\/data:\/app\/data"/);
    assert.match(compose, /NODE_ENV:\s*production/);
    assert.match(compose, /HOST:\s*"0\.0\.0\.0"/);
    assert.match(compose, /PORT:\s*"3000"/);
    assert.match(compose, /DATA_DIR:\s*\/app\/data/);
    assert.match(compose, /TRUST_PROXY:\s*"true"/);
    assert.match(compose, /APP_ORIGIN:\s*"https:\/\/\$\{APP_DOMAIN:\?APP_DOMAIN is required\}"/);
    assert.match(
      compose,
      /OWNER_PASSWORD_HASH:\s*"\$\{OWNER_PASSWORD_HASH:\?OWNER_PASSWORD_HASH is required\}"/,
    );
    assert.match(compose, /API_TOKEN_HASH:\s*"\$\{API_TOKEN_HASH:-\}"/);
    assert.match(compose, /FX_REFRESH_INTERVAL_MS:\s*"\$\{FX_REFRESH_INTERVAL_MS:-43200000\}"/);
    assert.match(compose, /healthcheck:/);
    assert.match(compose, /fetch\('http:\/\/127\.0\.0\.1:.*\/health'\)/);
    assert.doesNotMatch(compose, /\b(?:curl|wget)\b/);

    const resolvedConfig = loadConfig({
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      PORT: '3000',
      DATA_DIR: '/app/data',
      TRUST_PROXY: 'true',
      APP_ORIGIN: 'https://wishlist.example.com',
      OWNER_PASSWORD_HASH: `scrypt$${'aa'.repeat(16)}$${'bb'.repeat(64)}`,
      API_TOKEN_HASH: '',
      FX_REFRESH_INTERVAL_MS: '43200000',
    });
    assert.equal(resolvedConfig.nodeEnv, 'production');
    assert.equal(resolvedConfig.host, '0.0.0.0');
    assert.equal(resolvedConfig.port, 3000);
    assert.equal(resolvedConfig.dataDir, path.resolve('/app/data'));
    assert.equal(resolvedConfig.trustProxy, true);
    assert.equal(resolvedConfig.apiTokenHash, null);
    assert.equal(resolvedConfig.fxRefreshIntervalMs, 43_200_000);
  });

  it('configures GitHub Actions CI to test backend and frontend in parallel and publish linux/amd64 GHCR images only on main', () => {
    const workflow = readRepoFile('.github/workflows/ci.yml');

    assert.match(workflow, /^\s*pull_request:/m);
    assert.match(workflow, /^\s*push:\n\s*branches:\n\s*-\s*main/m);

    const parts = workflow.split(/^\s*build-and-push:/m);
    assert.equal(parts.length, 2, 'expected verification and build-and-push jobs');
    const verifySection = parts[0] ?? '';
    const publishSection = parts[1] ?? '';

    const verifyJobs = verifySection.split(/^\s*frontend:/m);
    assert.equal(verifyJobs.length, 2, 'expected parallel test and frontend jobs');
    const backendSection = verifyJobs[0] ?? '';
    const frontendSection = verifyJobs[1] ?? '';

    assert.match(backendSection, /^permissions:\n\s*contents:\s*read$/m);
    assert.match(backendSection, /node-version:\s*24/);
    assert.match(backendSection, /cache:\s*npm/);
    assert.match(backendSection, /run:\s*npm ci/);
    assert.match(backendSection, /run:\s*npm run typecheck/);
    assert.match(backendSection, /run:\s*npm test/);

    assert.match(frontendSection, /working-directory:\s*frontend/);
    assert.match(frontendSection, /node-version:\s*24/);
    assert.match(frontendSection, /cache:\s*npm/);
    assert.match(frontendSection, /cache-dependency-path:\s*frontend\/package-lock\.json/);
    assert.match(frontendSection, /run:\s*npm ci/);
    assert.match(frontendSection, /run:\s*npm audit/);
    assert.match(frontendSection, /run:\s*npm run typecheck/);
    assert.match(frontendSection, /run:\s*npm test/);
    assert.match(frontendSection, /run:\s*npm run lint:design/);
    assert.match(frontendSection, /run:\s*npm run build/);

    assert.match(publishSection, /^\s*needs:\s*\[test,\s*frontend\]$/m);
    assert.match(
      publishSection,
      /^\s*if:\s*github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'$/m,
    );
    assert.match(publishSection, /permissions:\n\s*contents:\s*read\n\s*packages:\s*write/);
    assert.match(publishSection, /docker\/setup-buildx-action@v3/);
    assert.match(publishSection, /docker\/login-action@v3/);
    assert.match(publishSection, /registry:\s*ghcr\.io/);
    assert.match(publishSection, /password:\s*\$\{\{\s*secrets\.GITHUB_TOKEN\s*\}\}/);
    assert.match(publishSection, /docker\/metadata-action@v5/);
    assert.match(publishSection, /images:\s*ghcr\.io\/\$\{\{\s*github\.repository\s*\}\}/);
    assert.match(publishSection, /type=raw,value=latest/);
    assert.match(publishSection, /type=sha,prefix=sha-/);
    assert.match(publishSection, /docker\/build-push-action@v6/);
    assert.match(publishSection, /platforms:\s*linux\/amd64/);
    assert.match(publishSection, /push:\s*true/);

    assert.doesNotMatch(workflow, /\b(?:ssh|scp|rsync)\b|appleboy|DEPLOY_|VPS_/i);
  });

  it('contains no hardcoded non-local IPv4 addresses or embedded credentials', () => {
    const allowedIps = new Set(['127.0.0.1', '0.0.0.0']);
    for (const file of ['Dockerfile', '.dockerignore', 'compose.yaml', '.github/workflows/ci.yml']) {
      const content = readRepoFile(file);
      const unexpectedIps = findIpv4Literals(content).filter((ip) => !allowedIps.has(ip));
      assert.deepEqual(unexpectedIps, [], `unexpected IPv4 literal in ${file}`);
      assert.doesNotMatch(content, /BEGIN [A-Z ]*PRIVATE KEY/, `private key marker in ${file}`);
      assert.doesNotMatch(content, /scrypt\$[0-9a-fA-F]{32,}\$/, `embedded scrypt hash in ${file}`);
      assert.doesNotMatch(content, /gh[pousr]_[A-Za-z0-9]{20,}/, `embedded GitHub token in ${file}`);
    }
  });
});
