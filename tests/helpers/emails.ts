import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type RenderedEmails = Record<
  'buyer' | 'attendee' | 'organizer' | 'rejected' | 'vip' | 'bankTransfer' | 'reminder' | 'smsWhen' | 'buyerSubject' | 'attendeeSubject',
  string
>;

export type EmailInput = {
  event?: Record<string, string | number>;
  order?: Record<string, string | number>;
  tickets?: string[];
  organizer?: string;
};

export const hasPhp =
  spawnSync('php', ['-r', 'exit(extension_loaded("pdo_sqlite") ? 0 : 1);']).status === 0;

/** Renders the real PHP emails. Messages are written to a temporary folder and never sent. */
export function renderEmails(input: EmailInput = {}, env: Record<string, string> = {}): RenderedEmails {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turnout-mail-'));
  try {
    const run = spawnSync(
      'php',
      ['-d', 'sendmail_path=cat > "$MAIL_DIR/$$.eml"', fileURLToPath(new URL('./renderEmails.php', import.meta.url))],
      { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, ...env, MAIL_DIR: dir } }
    );
    if (run.status !== 0) throw new Error(run.stderr || run.stdout);
    return JSON.parse(run.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
