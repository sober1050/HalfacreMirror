import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const posix = process.platform !== 'win32';

async function reservePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  return { port, close: () => new Promise((resolve) => server.close(resolve)) };
}

async function startDev(t, names, env) {
  const directory = await mkdtemp(join(tmpdir(), 'halfacre-dev-process-'));
  const apiFixture = join(directory, 'api.ts');
  const launcher = join(directory, 'launcher.mjs');
  await writeFile(
    apiFixture,
    `
import { createServer } from 'node:http';
const server = createServer((_request, response) => {
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ fixture: true }));
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => console.log('Fixture API closed')));
}
server.listen(Number(process.env.PORT), '127.0.0.1', () => console.log('Fixture API listening'));
`,
  );
  await writeFile(
    launcher,
    `
import { resolveDevelopmentCommands, runDevelopment } from ${JSON.stringify(new URL('../scripts/dev.mjs', import.meta.url).href)};
const commands = resolveDevelopmentCommands(process.argv.slice(2));
for (const command of commands) {
  if (command.name === 'api') command.args[command.args.length - 1] = ${JSON.stringify(apiFixture)};
}
runDevelopment(commands);
`,
  );
  const child = spawn('pnpm', ['exec', 'node', launcher, ...names], {
    cwd: root,
    detached: posix,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      // Production API initialization is covered by integration/release checks.
      // This suite exercises the actual tsx watcher, Vite, and shared supervisor.
      HOST: '127.0.0.1',
      WEB_HOST: '127.0.0.1',
      FORCE_COLOR: '1',
      ...env,
    },
  });
  let output = '';
  const collect = (data) => {
    output += stripVTControlCharacters(String(data));
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const closed = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  function signal(name, group = true) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    process.kill(group && posix ? -child.pid : child.pid, name);
  }
  t.after(async () => {
    signal('SIGTERM');
    await Promise.race([closed, delay(8_000, undefined, { ref: false })]);
    signal('SIGKILL');
    await rm(directory, { recursive: true, force: true });
  });
  return {
    child,
    signal,
    output: () => output,
    async ready(markers) {
      const deadline = Date.now() + 8_000;
      while (!markers.every((marker) => output.includes(marker))) {
        assert.equal(child.exitCode, null, output);
        assert.equal(child.signalCode, null, output);
        assert.ok(Date.now() < deadline, `启动超时\n${output}`);
        await delay(30);
      }
    },
    async closed() {
      const result = await Promise.race([closed, delay(8_000, null, { ref: false })]);
      assert.ok(result, `进程未在 8 秒内结束\n${output}`);
      return result;
    },
  };
}

async function assertPortReleased(port) {
  const server = createServer();
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  await new Promise((resolve) => server.close(resolve));
}

for (const scenario of [
  {
    name: 'combined development: Ctrl+C',
    args: [],
    markers: ['Fixture API listening', 'Local:'],
    signal: 'SIGINT',
    group: true,
  },
  {
    name: 'combined development: parent SIGTERM',
    args: [],
    markers: ['Fixture API listening', 'Local:'],
    signal: 'SIGTERM',
    group: false,
  },
  {
    name: 'API watcher only: Ctrl+C',
    args: ['api'],
    markers: ['Fixture API listening'],
    signal: 'SIGINT',
    group: true,
  },
  {
    name: 'Web only: Ctrl+C',
    args: ['web'],
    markers: ['Local:'],
    signal: 'SIGINT',
    group: true,
  },
]) {
  test(
    `${scenario.name} exits cleanly without forced kills or leftover listeners`,
    { skip: !posix, timeout: 20_000 },
    async (t) => {
      const api = await reservePort();
      const web = await reservePort();
      await api.close();
      await web.close();
      const running = await startDev(t, scenario.args, {
        PORT: String(api.port),
        WEB_PORT: String(web.port),
      });
      await running.ready(scenario.markers);
      if (scenario.markers.includes('Fixture API listening')) {
        const response = await fetch(`http://127.0.0.1:${api.port}/probe`);
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { fixture: true });
      }
      running.signal(scenario.signal, scenario.group);
      const result = await running.closed();
      assert.equal(result.code, 0, running.output());
      assert.equal(result.signal, null, running.output());
      assert.doesNotMatch(
        running.output(),
        /Force killing|ELIFECYCLE|ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL/i,
      );
      await assertPortReleased(api.port);
      await assertPortReleased(web.port);
    },
  );
}

test(
  'a real Web startup failure stops the API and remains a failure',
  { skip: !posix, timeout: 20_000 },
  async (t) => {
    const occupied = await reservePort();
    t.after(occupied.close);
    const api = await reservePort();
    await api.close();
    const running = await startDev(t, [], {
      PORT: String(api.port),
      WEB_PORT: String(occupied.port),
    });
    const result = await running.closed();
    assert.notEqual(result.code, 0, running.output());
    assert.match(running.output(), /already in use/);
    await assertPortReleased(api.port);
  },
);
