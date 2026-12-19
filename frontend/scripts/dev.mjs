import { spawn } from 'node:child_process';

const apps = [
  { name: 'superadmin', workspace: '@karaoke/superadmin' },
  { name: 'cashier', workspace: '@karaoke/cashier' },
  { name: 'tablet', workspace: '@karaoke/tablet' },
];

const children = apps.map(({ name, workspace }) => {
  const child = spawn('npm', ['run', 'dev', '--workspace', workspace], {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
  });
  const prefix = `[${name}] `;
  const pipe = (stream, target) => {
    stream.setEncoding('utf8');
    let buffer = '';
    stream.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) target.write(`${prefix}${line}\n`);
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    if (code && code !== 0) process.exitCode = code;
  });
  return child;
});

const shutdown = () => {
  for (const child of children) child.kill('SIGTERM');
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
