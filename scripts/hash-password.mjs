import readline from 'node:readline';
import { hashPassword } from '../src/lib/password.ts';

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

  const hash = await hashPassword(password);
  process.stdout.write(`${hash}\n`);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
