import { randomBytes, scrypt } from 'node:crypto';
import readline from 'node:readline';

// Must match src/lib/password.ts and ADR 0004 (scrypt$<saltHex>$<derivedHex>).
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

function deriveKey(password, salt) {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P }, (err, key) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(key);
    });
  });
}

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

function readHiddenPrompt(promptText) {
  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stderr,
      terminal: true,
    });
    const originalWrite = rl._writeToOutput.bind(rl);
    let muted = false;
    rl._writeToOutput = (chunk) => {
      if (muted) {
        return;
      }
      originalWrite(chunk);
    };
    rl.question(promptText, (answer) => {
      muted = false;
      rl.close();
      process.stderr.write('\n');
      resolve(answer);
    });
    muted = true;
    rl.on('SIGINT', () => {
      rl.close();
      reject(new Error('Aborted'));
    });
  });
}

async function main() {
  const password = process.stdin.isTTY
    ? await readHiddenPrompt('Owner password: ')
    : await readPipedStdin();

  if (password.length === 0) {
    process.stderr.write('Error: password must not be empty.\n');
    process.exit(1);
  }

  const salt = randomBytes(SALT_LENGTH);
  const derived = await deriveKey(password, salt);
  process.stdout.write(`scrypt$${salt.toString('hex')}$${derived.toString('hex')}\n`);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
