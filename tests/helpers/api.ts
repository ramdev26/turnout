import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

export type ApiResult = { status: number; body: any; text: string; bytes: Buffer; headers: Headers };
export type Account = 'owner' | 'editor' | 'viewer' | 'stranger' | 'buyer';

/**
 * Runs a copy of the PHP API against a throwaway database. Email and SMS go to local sinks and the
 * project's .env is not copied, so no real provider can be reached.
 *
 * Uses SQLite. Set TEST_PG_DATABASE (with TEST_PG_USER and TEST_PG_PASSWORD) to use a local Postgres
 * database instead. Its contents are erased.
 */
export async function startApi(env: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turnout-api-'));
  const api = path.join(dir, 'cpanel/api');
  const mailDir = path.join(dir, 'mail');
  fs.mkdirSync(mailDir, { recursive: true });
  fs.cpSync(path.join(root, 'cpanel/api'), api, {
    recursive: true,
    filter: (src) => !/config\.php$|\/(data|uploads)$/.test(src),
  });
  fs.copyFileSync(path.join(root, 'cpanel/schema.sqlite.sql'), path.join(dir, 'cpanel/schema.sqlite.sql'));

  const sms: Array<{ contact: string; message: string }> = [];
  const fail = { sms: false };
  const smsServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const form = new URLSearchParams(raw);
      if (!fail.sms) sms.push({ contact: form.get('contact') || '', message: form.get('message') || '' });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: !fail.sms }));
    });
  });
  await new Promise<void>((done) => smsServer.listen(0, '127.0.0.1', done));
  const port = await new Promise<number>((done) => {
    const probe = http.createServer().listen(0, '127.0.0.1', () => {
      const free = (probe.address() as AddressInfo).port;
      probe.close(() => done(free));
    });
  });

  const pg = process.env.TEST_PG_DATABASE;
  const quote = (value: string) => `'${value.replace(/['\\]/g, '\\$&')}'`;
  const db = pg
    ? `['driver' => 'pgsql', 'host' => '127.0.0.1', 'name' => ${quote(pg)}, 'user' => ${quote(process.env.TEST_PG_USER || '')}, 'pass' => ${quote(process.env.TEST_PG_PASSWORD || '')}]`
    : `['driver' => 'sqlite', 'path' => ${quote(path.join(dir, 'test.sqlite'))}]`;
  fs.writeFileSync(
    path.join(api, 'config.php'),
    `<?php return [
      'db' => ${db},
      'payhere' => ['sandbox' => true, 'merchant_id' => 'TEST', 'merchant_secret' => 'secret',
        'notify_url' => 'http://127.0.0.1/api/payhere/notify', 'app_base_url' => 'http://127.0.0.1:${port}'],
      'session' => ['token_secret' => 'test-only-secret', 'cookie_secure' => false],
      'mail' => ['enabled' => true, 'from' => 'test@example.test', 'from_name' => 'Turnout', 'plunk_secret_key' => ''],
      'sms' => ['enabled' => true, 'user_id' => 'test', 'api_key' => 'test', 'sender_id' => 'TURNOUT',
        'api_base_url' => 'http://127.0.0.1:${(smsServer.address() as AddressInfo).port}'],
    ];`
  );
  if (pg) {
    const wiped = spawnSync('php', ['-r', `chdir(${quote(api)}); require 'lib/http.php'; require 'lib/db.php'; db()->exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public');`]);
    if (wiped.status !== 0) throw new Error(String(wiped.stderr));
  }

  const failFlag = path.join(dir, 'fail-mail');
  const sendmail = path.join(dir, 'sendmail.sh');
  fs.writeFileSync(sendmail, `#!/bin/sh\ntest ! -e "${failFlag}" && cat > "$(mktemp "${mailDir}/XXXXXXXX")"\n`, { mode: 0o755 });
  const server = spawn(
    'php',
    [
      '-d', `sendmail_path=${sendmail}`,
      '-d', `error_log=${path.join(dir, 'php.log')}`,
      // The limits of the PHP runtime used in production.
      '-d', 'upload_max_filesize=6M',
      '-d', 'post_max_size=6M',
      '-S', `127.0.0.1:${port}`,
      path.join(api, 'router.php'),
    ],
    { env: { PATH: process.env.PATH, PHP_CLI_SERVER_WORKERS: '6', ...env }, stdio: 'ignore', detached: true }
  );

  const isForm = (body: unknown) => body instanceof URLSearchParams || body instanceof FormData;
  const call = async (method: string, url: string, body?: unknown, token?: string): Promise<ApiResult> => {
    const res = await fetch(`http://127.0.0.1:${port}/api${url}`, {
      method,
      redirect: 'manual',
      headers: {
        ...(isForm(body) ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : isForm(body) ? (body as BodyInit) : JSON.stringify(body),
    });
    const bytes = Buffer.from(await res.arrayBuffer());
    const text = bytes.toString('utf8');
    let parsed: any = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Not every endpoint answers with JSON.
    }
    return { status: res.status, body: parsed, text, bytes, headers: res.headers };
  };

  for (let attempt = 0; ; attempt++) {
    const health = await call('GET', '/health').catch(() => null);
    if (health?.body?.db) break;
    if (attempt > 60) throw new Error(`The test API did not start. ${health?.text ?? ''}`);
    await new Promise((done) => setTimeout(done, 100));
  }
  const seed = spawnSync('php', [fileURLToPath(new URL('./seedApi.php', import.meta.url)), api], { encoding: 'utf8' });
  if (seed.status !== 0) throw new Error(seed.stderr || seed.stdout);
  const tokens: Record<Account, string> = JSON.parse(seed.stdout);

  return {
    call,
    origin: `http://127.0.0.1:${port}`,
    /** Where the copied API keeps files when no Blob store is configured. */
    uploads: path.join(api, 'uploads'),
    tokens,
    sms,
    fail,
    failMail(on: boolean) {
      if (on) fs.writeFileSync(failFlag, '');
      else fs.rmSync(failFlag, { force: true });
    },
    /** Messages sent so far, as recipient, subject and HTML. */
    mails() {
      return fs.readdirSync(mailDir).map((name) => {
        const [head, ...rest] = fs.readFileSync(path.join(mailDir, name), 'utf8').split(/\r?\n\r?\n/);
        return {
          to: /^To: (.*)$/m.exec(head)?.[1].trim() ?? '',
          subject: /^Subject: (.*)$/m.exec(head)?.[1].trim() ?? '',
          html: rest.join('\n\n'),
        };
      });
    },
    clearMessages() {
      for (const name of fs.readdirSync(mailDir)) fs.rmSync(path.join(mailDir, name));
      sms.length = 0;
    },
    /** Puts the SQLite tables back to how they look before this feature's columns are added. */
    dropTicketActiveColumn() {
      const code = `chdir(${quote(api)}); require 'lib/http.php'; require 'lib/db.php'; db()->exec('ALTER TABLE tickets DROP COLUMN is_active');`;
      const run = spawnSync('php', ['-r', code], { encoding: 'utf8' });
      if (run.status !== 0) throw new Error(run.stderr || run.stdout);
    },
    dropRegistrationColumns() {
      const code = `chdir(${quote(api)}); require 'lib/http.php'; require 'lib/db.php'; require 'lib/registrations.php';
        foreach (registration_column_types('sqlite') as $t => $cols) foreach ($cols as $c => $_) db()->exec("ALTER TABLE $t DROP COLUMN $c");`;
      const run = spawnSync('php', ['-r', code], { encoding: 'utf8' });
      if (run.status !== 0) throw new Error(run.stderr || run.stdout);
    },
    log: () => (fs.existsSync(path.join(dir, 'php.log')) ? fs.readFileSync(path.join(dir, 'php.log'), 'utf8') : ''),
    stop() {
      try {
        process.kill(-server.pid!, 'SIGTERM');
      } catch {
        // Already stopped.
      }
      smsServer.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
