// The token the trust pages need, kept in the Kubernetes secret xaa-trust-admin. It is never printed.
//   node scripts/trust-token.mjs create|copy <namespace>
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const [action, namespace] = process.argv.slice(2);
const NAME = 'xaa-trust-admin';
const run = (command, args, input) => {
  const result = spawnSync(command, args, { input, encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
};
const kubectl = (args, input) => run('kubectl', ['-n', namespace, ...args], input);
const fail = (message) => { console.error(message); process.exit(1); };
if (!['create', 'copy'].includes(action) || !namespace) fail('Usage: node scripts/trust-token.mjs create|copy <namespace>');

const found = kubectl(['get', 'secret', NAME, '--ignore-not-found', '-o', 'json']);
if (found.status !== 0) fail(`Could not read the secret: ${found.stderr.trim()}`);

if (action === 'create') {
  if (found.stdout.trim()) {
    console.log(`The secret ${NAME} already exists. To change the token, delete it, run this again and restart resource-as and resource-server.`);
  } else {
    // Given on standard input, so that it is not in the process list.
    const secret = { apiVersion: 'v1', kind: 'Secret', metadata: { name: NAME, namespace }, stringData: { token: randomBytes(32).toString('hex') } };
    const made = kubectl(['create', '-f', '-'], JSON.stringify(secret));
    if (made.status !== 0) fail(`Could not make the secret: ${made.stderr.trim()}`);
    console.log(`Made the secret ${NAME}. "make copy-trust-token" puts the token on the clipboard.`);
  }
} else {
  if (!found.stdout.trim()) fail('There is no token yet. Run "make trust-token" first.');
  const token = Buffer.from(JSON.parse(found.stdout).data.token, 'base64').toString();
  const [command, args] = { win32: ['clip', []], darwin: ['pbcopy', []] }[process.platform] ?? ['xclip', ['-selection', 'clipboard']];
  if (run(command, args, token).status !== 0) fail('Could not write to the clipboard.');
  console.log('The token is on the clipboard.');
}
