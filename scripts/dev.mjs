import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const windows = process.platform === 'win32';
// Exported composition seams let process tests use a real watcher with an HTTP fixture.
export function resolveDevelopmentCommands(requested = [], env = process.env) {
  const names = requested.length ? [...new Set(requested)] : ['api', 'web'];
  if (names.some((name) => !['api', 'web'].includes(name))) {
    throw new Error('用法：node scripts/dev.mjs [api|web]');
  }
  // Resolve every command before starting either service, so missing dependencies cannot orphan one.
  return names.map((name) => {
    const cwd = join(root, 'apps', name);
    const require = createRequire(join(cwd, 'package.json'));
    const args =
      name === 'api'
        ? [require.resolve('tsx/cli'), 'watch', '--clear-screen=false', 'src/index.ts']
        : [
            join(dirname(require.resolve('vite/package.json')), 'bin/vite.js'),
            ...(env.WEB_PORT ? ['--port', env.WEB_PORT] : []),
            ...(env.WEB_HOST ? ['--host', env.WEB_HOST] : []),
          ];
    return { name, cwd, args };
  });
}

export function runDevelopment(commands, env = process.env) {
  let stopping = false;
  let failed = false;
  let deadline;
  const services = [];

  function terminate(service, force = false) {
    if (service.exited || !service.child.pid) return;
    try {
      if (windows) {
        // Windows has no POSIX process-group signals; stop the complete owned tree.
        const killer = spawn('taskkill', ['/pid', String(service.child.pid), '/t', '/f'], {
          stdio: 'ignore',
          windowsHide: true,
        });
        killer.on('error', (error) => {
          failed = true;
          console.error(error.message);
        });
      } else if (force) {
        process.kill(-service.child.pid, 'SIGKILL');
      } else {
        // Signal only the watcher. It owns graceful shutdown of its API child.
        service.child.kill('SIGTERM');
      }
    } catch (error) {
      if (error.code !== 'ESRCH') {
        failed = true;
        console.error(`[dev] 无法停止 ${service.name}：${error.message}`);
      }
    }
  }

  function stop() {
    // pnpm and the terminal may both deliver the same interrupt.
    if (stopping) return;
    stopping = true;
    console.log('[dev] 正在停止开发服务…');
    for (const service of services) terminate(service);
    deadline = setTimeout(() => {
      failed = true;
      process.exitCode = 1;
      console.error('[dev] 开发服务未在 6 秒内退出，正在清理残留进程。');
      for (const service of services) terminate(service, true);
    }, 6_000);
    deadline.unref();
  }

  // Keep handlers installed until exit: duplicate signals must not interrupt cleanup.
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  for (const { name, cwd, args } of commands) {
    const child = spawn(process.execPath, args, {
      cwd,
      // Separate groups prevent Ctrl+C from reaching children before we forward it.
      detached: !windows,
      stdio: ['pipe', 'inherit', 'inherit'],
      env,
    });
    const service = { name, child, exited: false };
    services.push(service);
    child.on('error', (error) => {
      failed = true;
      console.error(`[dev] ${name} 启动失败：${error.message}`);
      stop();
    });
    child.once('close', (code, signal) => {
      service.exited = true;
      if (!stopping) {
        failed = true;
        console.error(`[dev] ${name} 意外退出（${signal ?? code}），停止其他开发服务。`);
        stop();
        // Vite reports a handled SIGTERM as exit code 128 + 15 after closing its server.
      } else if (!windows && code !== 0 && code !== 143 && signal !== 'SIGTERM') {
        failed = true;
        console.error(`[dev] ${name} 退出失败（${signal ?? code}）。`);
      }
      if (services.every((item) => item.exited)) {
        clearTimeout(deadline);
        process.exitCode = failed ? 1 : 0;
        if (!failed) console.log('[dev] 开发服务已停止。');
      }
    });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runDevelopment(resolveDevelopmentCommands(process.argv.slice(2)));
}
