import { createHash, randomBytes } from 'node:crypto';

function stripTrailingNewline(value) {
  return value.replace(/\r?\n$/, '');
}

function readPipedStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on('data', (chunk) => chunks.push(chunk));
    process.stdin.on('end', () => resolve(stripTrailingNewline(Buffer.concat(chunks).toString('utf8'))));
    process.stdin.on('error', reject);
  });
}

async function main() {
  const generate = process.argv.includes('--generate');
  let token;

  if (generate) {
    token = randomBytes(32).toString('base64url');
    process.stderr.write(`Generated API token (save securely, shown once): ${token}\n`);
  } else if (process.stdin.isTTY) {
    process.stderr.write(
      'Usage: printf "<token>" | npm run hash-token\n   or: npm run hash-token -- --generate\n',
    );
    process.exit(1);
  } else {
    token = await readPipedStdin();
  }

  if (token.length === 0) {
    process.stderr.write('Error: token must not be empty.\n');
    process.exit(1);
  }

  const hash = createHash('sha256').update(token, 'utf8').digest('hex');
  process.stdout.write(`${hash}\n`);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
