// Random values kept in a Kubernetes secret. They are never printed.
//   node scripts/cluster-secret.mjs create <namespace> <secret> <key>...   makes the ones that are missing
//   node scripts/cluster-secret.mjs copy   <namespace> <secret> <key>      puts one on the clipboard
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const [action, namespace, name, ...keys] = process.argv.slice(2);
const run = (command, args, input) => {
  const result = spawnSync(command, args, { input, encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
};
const kubectl = (args, input) => run('kubectl', ['-n', namespace, ...args], input);
const fail = (message) => { console.error(message); process.exit(1); };
if (!['create', 'copy'].includes(action) || !namespace || !name || !keys.length || (action === 'copy' && keys.length > 1)) {
  fail('Usage: node scripts/cluster-secret.mjs create <namespace> <secret> <key>... | copy <namespace> <secret> <key>');
}

const found = kubectl(['get', 'secret', name, '--ignore-not-found', '-o', 'json']);
if (found.status !== 0) fail(`Could not read the secret: ${found.stderr.trim()}`);
const secret = found.stdout.trim() ? JSON.parse(found.stdout) : null;

if (action === 'create') {
  const missing = keys.filter((key) => !secret?.data?.[key]);
  if (!missing.length) {
    console.log(`The secret ${name} already has everything. To change a value, remove it from the secret, run this again and restart the services.`);
  } else {
    const stringData = Object.fromEntries(missing.map((key) => [key, randomBytes(32).toString('hex')]));
    // Given on standard input, so that no value is in the process list. Replacing is refused if somebody changed the secret meanwhile.
    const saved = secret
      ? kubectl(['replace', '-f', '-'], JSON.stringify({ ...secret, stringData }))
      : kubectl(['create', '-f', '-'], JSON.stringify({ apiVersion: 'v1', kind: 'Secret', metadata: { name, namespace }, stringData }));
    if (saved.status !== 0) fail(`Could not save the secret: ${saved.stderr.trim()}`);
    console.log(`Saved in the secret ${name}: ${missing.join(', ')}.`);
  }
} else {
  const value = secret?.data?.[keys[0]];
  if (!value) fail(`There is no ${keys[0]} in the secret ${name} yet. Run "make secrets" first.`);
  const [command, args] = { win32: ['clip', []], darwin: ['pbcopy', []] }[process.platform] ?? ['xclip', ['-selection', 'clipboard']];
  if (run(command, args, Buffer.from(value, 'base64').toString()).status !== 0) fail('Could not write to the clipboard.');
  console.log(`${keys[0]} is on the clipboard.`);
}
