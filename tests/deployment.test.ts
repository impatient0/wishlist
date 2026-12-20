import assert from 'node:assert/strict';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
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

    assert.match(builderStage, /apt-get install -y --no-install-recommends python3 make g\+\+/);
    assert.match(builderStage, /\bnpm ci\b/);
    assert.match(builderStage, /\bnpm run build\b/);
    assert.match(builderStage, /\bnpm prune --omit=dev\b/);
    assert.match(builderStage, /WORKDIR \/app\/frontend/);
    assert.match(builderStage, /COPY frontend\/package\.json frontend\/package-lock\.json \.\//);
    assert.match(builderStage, /COPY frontend\/ \.\//);
    assert.doesNotMatch(builderStage, /NODE_ENV=production/);

    assert.doesNotMatch(runtimeStage, /\bapt-get\b/);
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

  it('configures compose.yaml with parameterized image tag, loopback binding, /app/data volume, required env vars, and Node healthcheck', () => {
    const compose = readRepoFile('compose.yaml');

    assert.match(
      compose,
      /image:\s*ghcr\.io\/\$\{GHCR_IMAGE:-impatient0\/wishlist\}:\$\{IMAGE_TAG:-latest\}/,
    );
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

  it('configures GitHub Actions CI to test, publish sha-tagged GHCR images on main, and deploy via forced-command OpenSSH (ADR 0008)', () => {
    const workflow = readRepoFile('.github/workflows/ci.yml');

    const [onSection = '', jobsSection = ''] = workflow.split(/^jobs:/m);
    assert.ok(jobsSection.length > 0, 'expected jobs section');

    const [prAndBefore = '', pushAndAfter = ''] = onSection.split(/^\s*push:/m);
    assert.match(prAndBefore, /^\s*pull_request:\s*$/m);
    assert.doesNotMatch(prAndBefore, /paths-ignore:/);

    const [pushSection = '', dispatchSection = ''] = pushAndAfter.split(/^\s*workflow_dispatch:/m);
    assert.match(pushSection, /^\s*branches:\n\s*-\s*main$/m);
    assert.match(pushSection, /^\s*paths-ignore:\n\s*-\s*'docs\/\*\*'\n\s*-\s*'AGENTS\.md'\n\s*-\s*'README\.md'$/m);

    assert.match(dispatchSection, /^\s*inputs:\n\s*image_tag:/m);
    assert.match(dispatchSection, /^\s*type:\s*string$/m);
    assert.match(dispatchSection, /^\s*default:\s*'latest'$/m);

    const [verifySection = '', buildAndDeploy = ''] = jobsSection.split(/^\s*build-and-push:/m);
    assert.ok(buildAndDeploy.length > 0, 'expected build-and-push job');
    const [publishSection = '', deploySection = ''] = buildAndDeploy.split(/^\s*deploy:/m);
    assert.ok(deploySection.length > 0, 'expected deploy job');

    const [backendSection = '', frontendSection = ''] = verifySection.split(/^\s*frontend:/m);
    assert.ok(frontendSection.length > 0, 'expected parallel test and frontend jobs');

    assert.match(onSection, /^permissions:\n\s*contents:\s*read$/m);
    assert.match(backendSection, /^\s*if:\s*github\.event_name != 'workflow_dispatch'$/m);
    assert.match(backendSection, /node-version:\s*24/);
    assert.match(backendSection, /cache:\s*npm/);
    assert.match(backendSection, /run:\s*npm ci/);
    assert.match(backendSection, /run:\s*npm run typecheck/);
    assert.match(backendSection, /run:\s*npm test/);

    assert.match(frontendSection, /^\s*if:\s*github\.event_name != 'workflow_dispatch'$/m);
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
    assert.match(publishSection, /outputs:\n\s*image_tag:\s*\$\{\{\s*steps\.sha_tag\.outputs\.image_tag\s*\}\}/);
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
    assert.match(publishSection, /META_TAGS:\s*\$\{\{\s*steps\.meta\.outputs\.tags\s*\}\}/);
    assert.match(publishSection, /\^sha-\[0-9a-f\]\{7,40\}\$/);

    assert.match(deploySection, /^\s*needs:\s*\[build-and-push\]$/m);
    assert.match(deploySection, /!cancelled\(\)\s*&&/);
    assert.match(deploySection, /github\.ref == 'refs\/heads\/main'/);
    assert.match(
      deploySection,
      /github\.event_name == 'push' && needs\.build-and-push\.result == 'success'/,
    );
    assert.match(
      deploySection,
      /github\.event_name == 'workflow_dispatch' && needs\.build-and-push\.result == 'skipped'/,
    );
    assert.match(deploySection, /^\s*environment:\s*production$/m);
    assert.match(
      deploySection,
      /^\s*concurrency:\n\s*group:\s*production-deploy\n\s*cancel-in-progress:\s*false$/m,
    );
    assert.match(deploySection, /\^\(latest\|sha-\[0-9a-f\]\{7,40\}\)\$/);
    assert.match(deploySection, /DEPLOY_HOST:\s*\$\{\{\s*secrets\.DEPLOY_HOST\s*\}\}/);
    assert.match(deploySection, /DEPLOY_USER:\s*\$\{\{\s*secrets\.DEPLOY_USER\s*\}\}/);
    assert.match(deploySection, /DEPLOY_SSH_KEY:\s*\$\{\{\s*secrets\.DEPLOY_SSH_KEY\s*\}\}/);
    assert.match(deploySection, /DEPLOY_KNOWN_HOSTS:\s*\$\{\{\s*secrets\.DEPLOY_KNOWN_HOSTS\s*\}\}/);
    assert.match(deploySection, /DEPLOY_PORT:\s*\$\{\{\s*secrets\.DEPLOY_PORT\s*\}\}/);
    assert.match(deploySection, /port="\$\{DEPLOY_PORT:-22\}"/);
    assert.match(deploySection, /StrictHostKeyChecking=yes/);
    assert.match(deploySection, /BatchMode=yes/);
    assert.match(deploySection, /UserKnownHostsFile="\$ssh_dir\/known_hosts"/);
    assert.match(deploySection, /-- "\$\{DEPLOY_USER\}@\$\{DEPLOY_HOST\}" \\\n\s*"\$TARGET_TAG"/);

    assert.doesNotMatch(workflow, /\b(?:scp|rsync)\b|appleboy|ssh-action|VPS_/i);
  });

  it('contains no hardcoded non-local IPv4 addresses or embedded credentials', () => {
    const allowedIps = new Set(['127.0.0.1', '0.0.0.0']);
    for (const file of [
      'Dockerfile',
      '.dockerignore',
      'compose.yaml',
      '.github/workflows/ci.yml',
      'scripts/wishlist-deploy.sh',
    ]) {
      const content = readRepoFile(file);
      const unexpectedIps = findIpv4Literals(content).filter((ip) => !allowedIps.has(ip));
      assert.deepEqual(unexpectedIps, [], `unexpected IPv4 literal in ${file}`);
      assert.doesNotMatch(content, /BEGIN [A-Z ]*PRIVATE KEY/, `private key marker in ${file}`);
      assert.doesNotMatch(content, /scrypt\$[0-9a-fA-F]{32,}\$/, `embedded scrypt hash in ${file}`);
      assert.doesNotMatch(content, /gh[pousr]_[A-Za-z0-9]{20,}/, `embedded GitHub token in ${file}`);
    }
  });
});

interface DeployHarness {
  rootDir: string;
  deployDir: string;
  binDir: string;
  dockerLog: string;
  curlLog: string;
  stateFile: string;
  cleanup: () => void;
  run: (options?: {
    args?: string[];
    env?: Record<string, string | undefined>;
  }) => SpawnSyncReturns<string>;
}

const DEPLOY_SCRIPT = path.join(REPO_ROOT, 'scripts/wishlist-deploy.sh');

function createDeployHarness(options: {
  initialTag?: string;
  containerRunning?: boolean;
  appPortEnv?: string;
  lastDeployedTag?: string;
  withDb?: boolean;
  dbContent?: string;
  existingBackups?: string[];
  pullShouldFail?: boolean;
  unhealthyTags?: string[];
  logTail?: string;
}): DeployHarness {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'wishlist-deploy-test-'));
  const deployDir = path.join(rootDir, 'deploy');
  const binDir = path.join(rootDir, 'bin');
  const dataDir = path.join(deployDir, 'data');
  const backupDir = path.join(dataDir, 'backups');
  const dockerLog = path.join(rootDir, 'docker.log');
  const curlLog = path.join(rootDir, 'curl.log');
  const stateFile = path.join(rootDir, 'active-tag.txt');
  const runningFile = path.join(rootDir, 'running.txt');

  mkdirSync(backupDir, { recursive: true });
  mkdirSync(binDir, { recursive: true });

  if (options.appPortEnv !== undefined) {
    writeFileSync(path.join(deployDir, '.env'), options.appPortEnv);
  }
  if (options.lastDeployedTag !== undefined) {
    writeFileSync(path.join(deployDir, '.last-deployed-tag'), `${options.lastDeployedTag}\n`);
  }
  if (options.withDb) {
    writeFileSync(path.join(dataDir, 'wishlist.db'), options.dbContent ?? 'sqlite-data');
  }
  for (const name of options.existingBackups ?? []) {
    writeFileSync(path.join(backupDir, name), `backup:${name}`);
  }
  if (options.initialTag !== undefined) {
    writeFileSync(stateFile, options.initialTag);
  }
  if (options.containerRunning) {
    writeFileSync(runningFile, 'true');
  }

  const dockerStub = path.join(binDir, 'docker');
  writeFileSync(
    dockerStub,
    `#!/usr/bin/env bash
set -euo pipefail
printf 'IMAGE_TAG=%s ARGS=%s\\n' "\${IMAGE_TAG-}" "$*" >> "$STUB_DOCKER_LOG"
if [[ "$1" == "compose" && "$2" == "ps" && "$3" == "-q" ]]; then
  if [[ "$STUB_CONTAINER_EXISTS" == "true" || -f "$STUB_RUNNING_FILE" ]]; then
    echo "cid-123"
  fi
  exit 0
fi
if [[ "$1" == "inspect" && "$2" == "-f" && "$3" == "{{.State.Running}}" ]]; then
  if [[ -f "$STUB_RUNNING_FILE" ]]; then
    echo "true"
  else
    echo "false"
  fi
  exit 0
fi
if [[ "$1" == "inspect" && "$2" == "-f" && "$3" == "{{.Config.Image}}" ]]; then
  tag="$(cat "$STUB_STATE_FILE" 2>/dev/null || true)"
  if [[ -n "$tag" ]]; then
    echo "ghcr.io/impatient0/wishlist:\${tag}"
  fi
  exit 0
fi
if [[ "$1" == "compose" && "$2" == "exec" ]]; then
  last_arg="\${@: -1}"
  filename="$(basename "$last_arg")"
  printf 'backup-for:%s\\n' "$filename" > "$STUB_BACKUP_DIR/$filename"
  exit 0
fi
if [[ "$1" == "compose" && "$2" == "pull" ]]; then
  if [[ "$STUB_PULL_FAIL" == "true" ]]; then
    echo "simulated pull failure" >&2
    exit 1
  fi
  exit 0
fi
if [[ "$1" == "compose" && "$2" == "up" ]]; then
  printf '%s' "\${IMAGE_TAG-}" > "$STUB_STATE_FILE"
  printf 'true' > "$STUB_RUNNING_FILE"
  exit 0
fi
if [[ "$1" == "compose" && "$2" == "logs" ]]; then
  printf '%s\\n' "$STUB_LOG_TAIL"
  exit 0
fi
exit 0
`,
  );
  chmodSync(dockerStub, 0o755);

  const curlStub = path.join(binDir, 'curl');
  writeFileSync(
    curlStub,
    `#!/usr/bin/env bash
set -euo pipefail
active_tag="$(cat "$STUB_STATE_FILE" 2>/dev/null || true)"
printf 'TAG=%s ARGS=%s\\n' "$active_tag" "$*" >> "$STUB_CURL_LOG"
for bad in $STUB_UNHEALTHY_TAGS; do
  if [[ "$active_tag" == "$bad" ]]; then
    exit 22
  fi
done
echo '{"status":"ok"}'
`,
  );
  chmodSync(curlStub, 0o755);

  return {
    rootDir,
    deployDir,
    binDir,
    dockerLog,
    curlLog,
    stateFile,
    cleanup: () => rmSync(rootDir, { recursive: true, force: true }),
    run: ({ args = [], env = {} } = {}) => {
      const mergedEnv: NodeJS.ProcessEnv = {
        PATH: `${binDir}:${process.env.PATH ?? ''}`,
        HOME: process.env.HOME,
        WISHLIST_DEPLOY_DIR: deployDir,
        WISHLIST_SERVICE: 'wishlist',
        WISHLIST_HEALTH_TIMEOUT: '2',
        WISHLIST_BACKUP_KEEP: '5',
        STUB_DOCKER_LOG: dockerLog,
        STUB_CURL_LOG: curlLog,
        STUB_STATE_FILE: stateFile,
        STUB_RUNNING_FILE: runningFile,
        STUB_BACKUP_DIR: backupDir,
        STUB_CONTAINER_EXISTS: options.initialTag !== undefined ? 'true' : 'false',
        STUB_PULL_FAIL: options.pullShouldFail ? 'true' : 'false',
        STUB_UNHEALTHY_TAGS: (options.unhealthyTags ?? []).join(' '),
        STUB_LOG_TAIL: options.logTail ?? 'stub container log line',
      };
      for (const [key, value] of Object.entries(env)) {
        if (value === undefined) {
          delete mergedEnv[key];
        } else {
          mergedEnv[key] = value;
        }
      }
      return spawnSync(DEPLOY_SCRIPT, args, {
        env: mergedEnv,
        encoding: 'utf8',
      });
    },
  };
}

describe('wishlist-deploy.sh (ADR 0008)', () => {
  it('is executable and passes bash -n syntax validation', () => {
    const mode = statSync(DEPLOY_SCRIPT).mode;
    assert.notEqual(mode & 0o111, 0, 'expected scripts/wishlist-deploy.sh to be executable');

    const check = spawnSync('bash', ['-n', DEPLOY_SCRIPT], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr);
  });

  it('rejects invalid and shell-injection tags before invoking Docker', () => {
    const harness = createDeployHarness({ initialTag: 'sha-1111111', containerRunning: true });
    try {
      const invalidCases: Array<{ args?: string[]; env?: Record<string, string | undefined> }> = [
        { args: [] },
        { env: { SSH_ORIGINAL_COMMAND: '' }, args: ['latest'] },
        { env: { SSH_ORIGINAL_COMMAND: '   ' } },
        { env: { SSH_ORIGINAL_COMMAND: 'latest; id' } },
        { env: { SSH_ORIGINAL_COMMAND: 'sha-123456' } },
        { env: { SSH_ORIGINAL_COMMAND: 'sha-zzzzzzz' } },
        { env: { SSH_ORIGINAL_COMMAND: '$(whoami)' } },
        { env: { SSH_ORIGINAL_COMMAND: 'latest\nrm -rf /' } },
        { args: ['sha-' + 'a'.repeat(41)] },
      ];

      for (const testCase of invalidCases) {
        const result = harness.run(testCase);
        assert.notEqual(result.status, 0, `expected failure for ${JSON.stringify(testCase)}`);
        assert.match(result.stderr, /invalid image tag/i);
      }

      assert.equal(existsSync(harness.dockerLog), false, 'docker must not be invoked on invalid tags');
      assert.equal(existsSync(harness.curlLog), false, 'curl must not be invoked on invalid tags');
    } finally {
      harness.cleanup();
    }
  });

  it('performs online backup, prunes old backups, pulls, recreates, polls APP_PORT /health, and records .last-deployed-tag', () => {
    const harness = createDeployHarness({
      initialTag: 'sha-1111111',
      containerRunning: true,
      appPortEnv: "OWNER_PASSWORD_HASH='scrypt$literal$value'\nAPP_PORT=3099\n",
      withDb: true,
      existingBackups: [
        'pre-deploy-20260101T000001Z.db',
        'pre-deploy-20260101T000002Z.db',
        'pre-deploy-20260101T000003Z.db',
        'pre-deploy-20260101T000004Z.db',
      ],
    });
    try {
      const result = harness.run({
        env: {
          SSH_ORIGINAL_COMMAND: '  sha-deadbeef  ',
          WISHLIST_BACKUP_KEEP: '3',
        },
      });
      assert.equal(result.status, 0, result.stderr);

      const dockerCalls = readFileSync(harness.dockerLog, 'utf8');
      assert.match(dockerCalls, /compose exec -T wishlist node --input-type=module -e/);
      assert.match(dockerCalls, /better-sqlite3/);
      assert.match(dockerCalls, /db\.backup\(process\.argv\[1\]\)/);
      assert.match(dockerCalls, /\/app\/data\/backups\/pre-deploy-\d{8}T\d{6}Z\.db/);
      assert.match(dockerCalls, /IMAGE_TAG=sha-deadbeef ARGS=compose pull/);
      assert.match(dockerCalls, /IMAGE_TAG=sha-deadbeef ARGS=compose up -d --remove-orphans/);

      const curlCalls = readFileSync(harness.curlLog, 'utf8');
      assert.match(curlCalls, /http:\/\/127\.0\.0\.1:3099\/health/);

      const remainingBackups = readdirSync(path.join(harness.deployDir, 'data/backups')).sort();
      assert.equal(remainingBackups.length, 3);
      assert.equal(remainingBackups[0], 'pre-deploy-20260101T000003Z.db');
      assert.equal(remainingBackups[1], 'pre-deploy-20260101T000004Z.db');
      assert.match(remainingBackups[2] ?? '', /^pre-deploy-\d{8}T\d{6}Z\.db$/);

      const recordedTag = readFileSync(path.join(harness.deployDir, '.last-deployed-tag'), 'utf8').trim();
      assert.equal(recordedTag, 'sha-deadbeef');
    } finally {
      harness.cleanup();
    }
  });

  it('aborts non-zero on pull failure without calling docker compose up', () => {
    const harness = createDeployHarness({
      initialTag: 'sha-1111111',
      containerRunning: true,
      lastDeployedTag: 'sha-1111111',
      pullShouldFail: true,
    });
    try {
      const result = harness.run({ args: ['sha-2222222'] });
      assert.notEqual(result.status, 0);

      const dockerCalls = readFileSync(harness.dockerLog, 'utf8');
      assert.match(dockerCalls, /IMAGE_TAG=sha-2222222 ARGS=compose pull/);
      assert.doesNotMatch(dockerCalls, /compose up/);

      const recordedTag = readFileSync(path.join(harness.deployDir, '.last-deployed-tag'), 'utf8').trim();
      assert.equal(recordedTag, 'sha-1111111');
      assert.equal(readFileSync(harness.stateFile, 'utf8'), 'sha-1111111');
    } finally {
      harness.cleanup();
    }
  });

  it('emits logs, rolls back to previous tag, warns with backup path without overwriting wishlist.db, and exits non-zero on healthcheck failure', () => {
    const harness = createDeployHarness({
      initialTag: 'sha-1111111',
      containerRunning: true,
      lastDeployedTag: 'sha-1111111',
      withDb: true,
      dbContent: 'live-sqlite-sentinel',
      unhealthyTags: ['sha-badcafe'],
      logTail: 'FATAL startup migration sentinel line',
    });
    try {
      const result = harness.run({ args: ['sha-badcafe'] });
      assert.notEqual(result.status, 0);

      assert.match(result.stderr, /FATAL startup migration sentinel line/);
      assert.match(result.stderr, /Rolling back wishlist to previous tag sha-1111111/);
      assert.match(result.stderr, /Live wishlist\.db was NOT overwritten/);

      const backupMatch = result.stderr.match(/Pre-deploy SQLite backup:\s*(\S+pre-deploy-\d{8}T\d{6}Z\.db)/);
      assert.ok(backupMatch?.[1], `expected backup path warning in stderr: ${result.stderr}`);
      assert.equal(existsSync(backupMatch[1]), true);

      const dockerCalls = readFileSync(harness.dockerLog, 'utf8');
      const upCalls = dockerCalls
        .split('\n')
        .filter((line) => line.includes('ARGS=compose up -d --remove-orphans'));
      assert.deepEqual(upCalls, [
        'IMAGE_TAG=sha-badcafe ARGS=compose up -d --remove-orphans',
        'IMAGE_TAG=sha-1111111 ARGS=compose up -d --remove-orphans',
      ]);

      assert.equal(readFileSync(harness.stateFile, 'utf8'), 'sha-1111111');
      assert.equal(
        readFileSync(path.join(harness.deployDir, 'data/wishlist.db'), 'utf8'),
        'live-sqlite-sentinel',
      );
      assert.equal(
        readFileSync(path.join(harness.deployDir, '.last-deployed-tag'), 'utf8').trim(),
        'sha-1111111',
      );
    } finally {
      harness.cleanup();
    }
  });

  it('falls back to .last-deployed-tag for rollback when no container is running and skips backup', () => {
    const harness = createDeployHarness({
      containerRunning: false,
      lastDeployedTag: 'sha-aaaaaaa',
      withDb: true,
      unhealthyTags: ['sha-bbbbbbb'],
    });
    try {
      const result = harness.run({ args: ['sha-bbbbbbb'] });
      assert.notEqual(result.status, 0);

      const dockerCalls = readFileSync(harness.dockerLog, 'utf8');
      assert.doesNotMatch(dockerCalls, /compose exec/);
      assert.match(result.stderr, /Rolling back wishlist to previous tag sha-aaaaaaa/);
      assert.match(result.stderr, /Rollback to sha-aaaaaaa succeeded and passed \/health/);
      assert.doesNotMatch(result.stderr, /Pre-deploy SQLite backup:/);
    } finally {
      harness.cleanup();
    }
  });
});
