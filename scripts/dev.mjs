import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';

const procs = [
  spawn(npm, ['run', 'dev', '--workspace=@have-n/api-router'], {
    stdio: 'inherit',
    shell: isWin,
  }),
  spawn(npm, ['run', 'dev', '--workspace=@have-n/web'], {
    stdio: 'inherit',
    shell: isWin,
  }),
];

function shutdown() {
  for (const p of procs) {
    if (!p.killed) p.kill('SIGTERM');
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
