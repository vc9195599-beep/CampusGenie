import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const MIGRATIONS_DIR = path.resolve('supabase/migrations');
const ROLLBACKS_DIR = path.resolve('supabase/rollbacks');

const migrationFiles = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();

test('migrations are strictly sequentially numbered with no duplicates', () => {
  assert.ok(migrationFiles.length >= 8, `Expected at least 8 migrations, found ${migrationFiles.length}`);
  const prefixes = migrationFiles.map((f) => f.slice(0, 4));
  assert.equal(new Set(prefixes).size, prefixes.length, 'Duplicate migration prefix detected');
  prefixes.forEach((p, idx) => {
    assert.equal(p, String(idx + 1).padStart(4, '0'), `Migration sequence gap at ${p}`);
  });
});

test('every newly created public table enables Row Level Security', () => {
  const allSql = migrationFiles
    .map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'))
    .join('\n');

  const tableMatches = Array.from(
    allSql.matchAll(/create\s+table\s+if\s+not\s+exists\s+public\.([a-z_]+)/gi),
  ).map((m) => m[1]);

  assert.ok(tableMatches.length >= 14);
  for (const table of new Set(tableMatches)) {
    const rlsRe = new RegExp(`alter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security`, 'i');
    assert.match(allSql, rlsRe, `Table public.${table} is missing ENABLE ROW LEVEL SECURITY`);
  }
});

test('SECURITY DEFINER functions never rely on current_user for caller identity', () => {
  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    // Ignore SQL comments when scanning executable checks
    const codeOnly = sql.replace(/--.*$/gm, '');
    assert.equal(
      /\bcurrent_user\b/i.test(codeOnly),
      false,
      `${file} contains executable current_user check (use request.jwt.claim.role / auth.role())`,
    );
  }
});

test('forward migrations never contain destructive DROP TABLE or TRUNCATE statements', () => {
  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    const codeOnly = sql.replace(/--.*$/gm, '');
    assert.equal(/\bdrop\s+table\b/i.test(codeOnly), false, `${file} contains DROP TABLE`);
    assert.equal(/\btruncate\s+table\b/i.test(codeOnly), false, `${file} contains TRUNCATE TABLE`);
  }
});

test('study_tests keeps zero client RLS policies so answer keys cannot leak before submit', () => {
  const allSql = migrationFiles
    .map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'))
    .join('\n');
  assert.equal(
    /create\s+policy\s+["'][^"']+["']\s+on\s+public\.study_tests\b/i.test(allSql),
    false,
    'study_tests must never grant direct client RLS policies',
  );
});

test('migration 0008 enforces lock_timeout, NOT VALID/VALIDATE, FK index, and anon REVOKE', () => {
  const sql = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '0008_migration_hardening_indexes.sql'),
    'utf8',
  );
  assert.match(sql, /set\s+local\s+lock_timeout\s*=\s*'3s'/i);
  assert.match(sql, /set\s+local\s+statement_timeout\s*=\s*'30s'/i);
  assert.match(sql, /idx_chat_messages_image_id/i);
  assert.match(sql, /not\s+valid/i);
  assert.match(sql, /validate\s+constraint/i);
  assert.match(sql, /revoke\s+all\s+on\s+table\s+public\.study_tests\s+from\s+public,\s*anon,\s*authenticated/i);
});

test('paired rollback scripts exist for migrations 0004 through 0008 outside migrations dir', () => {
  for (const num of ['0004', '0005', '0006', '0007', '0008']) {
    const downPath = path.join(ROLLBACKS_DIR, `${num}_down.sql`);
    assert.equal(fs.existsSync(downPath), true, `Missing rollback script: ${downPath}`);
    const content = fs.readFileSync(downPath, 'utf8');
    assert.match(content, /lock_timeout/i, `${num}_down.sql missing lock_timeout guard`);
  }
});

test('usage_logs request_type values match _shared/auth.ts union', () => {
  const m0008 = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '0008_migration_hardening_indexes.sql'),
    'utf8',
  );
  const authTs = fs.readFileSync(path.resolve('supabase/functions/_shared/auth.ts'), 'utf8');
  for (const reqType of ['chat', 'embed', 'planner', 'translate', 'upload', 'image', 'study', 'pyq']) {
    assert.match(m0008, new RegExp(`'${reqType}'`), `0008 missing usage_logs type '${reqType}'`);
    assert.match(authTs, new RegExp(`'${reqType}'`), `auth.ts missing usage_logs type '${reqType}'`);
  }
});
