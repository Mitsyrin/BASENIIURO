/**
 * Мост к базе .udb (MS Access) через PowerShell + OLEDB.
 *
 * Electron 64-бит не может напрямую открыть Jet OLEDB 4.0 (он 32-битный),
 * поэтому все операции идут через подпроцесс powershell.exe:
 *   1) сначала пробуем системный (64-бит) PowerShell — сработает, если стоит ACE 12.0;
 *   2) при «no_provider» пробуем SysWOW64 PowerShell (32-бит) — там виден Jet 4.0.
 *
 * Результат PowerShell пишет во временный JSON-файл (UTF-8), а Node читает файл.
 * Так мы обходим три проблемы PowerShell 5.1: битый экранинг ConvertTo-Json на
 * управляющих символах из memo-полей Access, кодировку консоли и CLIXML-шум в stdout.
 */

import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const PS64 = 'powershell.exe';
const PS32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'SysWOW64', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

/** Общий каркас: результат всегда пишется в $env:UDB_OUTFILE, stdout не используется. */
const RESULT_WRITER = `
function Write-Result($obj) {
  $enc = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($env:UDB_OUTFILE, ($obj | ConvertTo-Json -Depth 8 -Compress), $enc)
}
function Write-Error-Result($message) {
  $clean = [string]$message -replace '[\\x00-\\x1F]', ' '
  Write-Result @{ __error = $clean }
}
`;

/** Скрипт: открывает .udb на чтение и пишет таблицы в JSON-файл. */
const READ_SCRIPT = `
$ProgressPreference='SilentlyContinue'
${RESULT_WRITER}
try {
  $providers = @('Microsoft.ACE.OLEDB.12.0','Microsoft.Jet.OLEDB.4.0')
  $conn = $null; $provider = $null
  foreach ($p in $providers) {
    try {
      $c = New-Object System.Data.OleDb.OleDbConnection("Provider=$p;Data Source=$env:UDB_PATH;Mode=Read;Jet OLEDB:Database Password=$env:UDB_PASS;")
      $c.Open(); $conn = $c; $provider = $p; break
    } catch {}
  }
  if (-not $conn) { Write-Result @{ __error = 'no_provider' }; exit 0 }

  $res = [ordered]@{ __provider = $provider }
  foreach ($t in ($env:UDB_TABLES -split ',')) {
    $t = $t.Trim(); if (-not $t) { continue }
    try {
      $cmd = $conn.CreateCommand(); $cmd.CommandText = "SELECT * FROM [$t]"
      $rd = $cmd.ExecuteReader()
      $cols = @(); for ($i=0; $i -lt $rd.FieldCount; $i++) { $cols += $rd.GetName($i) }
      $rows = New-Object System.Collections.ArrayList
      while ($rd.Read()) {
        $o = [ordered]@{}
        for ($i=0; $i -lt $rd.FieldCount; $i++) {
          $v = $rd.GetValue($i)
          if ($v -is [System.DBNull]) { $o[$cols[$i]] = $null }
          elseif ($v -is [DateTime]) { $o[$cols[$i]] = $v.ToString('yyyy-MM-ddTHH:mm:ss') }
          else {
            # Управляющие символы из memo-полей ломают ConvertTo-Json — вырезаем
            $s = ([string]$v) -replace '[\\x00-\\x1F]', ' '
            $o[$cols[$i]] = $s
          }
        }
        [void]$rows.Add($o)
      }
      $rd.Close()
      $res[$t] = @($rows)
    } catch { $res['__table_error_' + $t] = ($_.Exception.Message -replace '[\\x00-\\x1F]', ' ') }
  }
  $conn.Close()
  Write-Result $res
} catch {
  Write-Error-Result $_.Exception.Message
}
`;

/** Скрипт: открывает .udb на запись и выполняет SQL из временного файла (JSON-массив строк). */
const WRITE_SCRIPT = `
$ProgressPreference='SilentlyContinue'
${RESULT_WRITER}
try {
  $providers = @('Microsoft.ACE.OLEDB.12.0','Microsoft.Jet.OLEDB.4.0')
  $conn = $null
  foreach ($p in $providers) {
    try {
      $c = New-Object System.Data.OleDb.OleDbConnection("Provider=$p;Data Source=$env:UDB_PATH;Mode=ReadWrite;Jet OLEDB:Database Password=$env:UDB_PASS;")
      $c.Open(); $conn = $c; break
    } catch {}
  }
  if (-not $conn) { Write-Result @{ __error = 'no_provider' }; exit 0 }

  $sqls = Get-Content $env:UDB_SQLFILE -Raw -Encoding UTF8 | ConvertFrom-Json
  $applied = 0
  $errors = New-Object System.Collections.ArrayList
  foreach ($sql in $sqls) {
    try {
      $cmd = $conn.CreateCommand(); $cmd.CommandText = [string]$sql
      $cmd.ExecuteNonQuery() | Out-Null; $applied++
    } catch {
      $s = [string]$sql; if ($s.Length -gt 160) { $s = $s.Substring(0,160) }
      [void]$errors.Add($s + ' :: ' + ($_.Exception.Message -replace '[\\x00-\\x1F]', ' '))
    }
  }
  $conn.Close()
  Write-Result @{ applied = $applied; errors = @($errors) }
} catch {
  Write-Error-Result $_.Exception.Message
}
`;

function encodeScript(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function runPowershell(exe: string, script: string, env: NodeJS.ProcessEnv): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodeScript(script)], {
      env: { ...process.env, ...env },
      windowsHide: true,
    });
    const stderrChunks: Buffer[] = [];
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('PowerShell: таймаут 180 с'));
    }, 180000);
    child.stderr.on('data', (d: Buffer) => { stderrChunks.push(d); });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      clearTimeout(timer);
      void Buffer.concat(stderrChunks); // CLIXML-шум прогресс-бара игнорируем: результат в файле
      resolve(code ?? 0);
    });
  });
}

/**
 * Выполняет скрипт и читает JSON из outcome-файла.
 * При no_provider во 64-битном PowerShell пробует 32-битный (нужен для Jet 4.0).
 */
async function runWithFallback(script: string, baseEnv: NodeJS.ProcessEnv): Promise<any> {
  const outFile = path.join(os.tmpdir(), 'ps-udb-out-' + Date.now() + '-' + Math.floor(Math.random() * 1e6) + '.json');
  const attempts = [PS64, PS32];
  let lastError = 'PowerShell недоступен';
  try {
    for (const exe of attempts) {
      try { fs.rmSync(outFile, { force: true }); } catch { /* не критично */ }
      await runPowershell(exe, script, { ...baseEnv, UDB_OUTFILE: outFile });
      let raw: string | null = null;
      try { raw = fs.readFileSync(outFile, 'utf8'); } catch { raw = null; }
      if (raw === null || !raw.trim()) { lastError = 'PowerShell не вернул результат (нет файла вывода)'; continue; }
      let parsed: any;
      try {
        parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
      } catch (e: any) {
        const keep = path.join(os.tmpdir(), 'ps-udb-debug-' + Date.now() + '.json');
        try { fs.writeFileSync(keep, raw, 'utf8'); } catch { /* не критично */ }
        lastError = String(e?.message ?? e) + ' [сырой вывод сохранён: ' + keep + ']';
        continue;
      }
      if (parsed?.__error === 'no_provider') {
        lastError = 'Не найден OLEDB-провайдер для .udb (нужен ACE 12.0 x64 или Jet 4.0 x86)';
        continue;
      }
      return parsed;
    }
    throw new Error(lastError);
  } finally {
    try { fs.rmSync(outFile, { force: true }); } catch { /* не критично */ }
  }
}

/** Проверяет доступность .udb. Возвращает имя провайдера. */
export async function udbCheck(udbPath: string, password: string): Promise<{ ok: boolean; provider?: string; error?: string }> {
  try {
    if (!fs.existsSync(udbPath)) return { ok: false, error: 'Файл не найден: ' + udbPath };
    const res = await runWithFallback(READ_SCRIPT, {
      UDB_PATH: udbPath,
      UDB_PASS: password,
      UDB_TABLES: 'Departments',
    });
    if (res?.__error) return { ok: false, error: String(res.__error) };
    return { ok: true, provider: String(res.__provider ?? '') };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
}

/** Читает таблицы .udb. */
export async function udbRead(udbPath: string, password: string, tables: string[]): Promise<Record<string, any[]>> {
  const res = await runWithFallback(READ_SCRIPT, {
    UDB_PATH: udbPath,
    UDB_PASS: password,
    UDB_TABLES: tables.join(','),
  });
  if (res?.__error) throw new Error(String(res.__error));
  // PS превращает пустые массивы в null/{} — нормализуем
  const out: Record<string, any[]> = {};
  for (const t of tables) {
    const v = res[t];
    out[t] = Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : [];
  }
  return out;
}

/**
 * Пишет в .udb: по умолчанию сначала бэкап файла, затем SQL-выражения по одному.
 * { backup: false } — пропустить бэкап (фоновая автосинхронизация делает бэкап раз в сутки).
 * Возвращает счётчик применённых выражений и список ошибок (по каждому запросу).
 */
export async function udbWrite(
  udbPath: string,
  password: string,
  statements: string[],
  options?: { backup?: boolean }
): Promise<{ ok: boolean; applied: number; errors: string[]; backup?: string; error?: string }> {
  if (!fs.existsSync(udbPath)) return { ok: false, applied: 0, errors: [], error: 'Файл не найден: ' + udbPath };
  // Бэкап перед записью
  let backup: string | undefined;
  if (options?.backup !== false) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    backup = udbPath + '.bak-' + stamp;
    try {
      fs.copyFileSync(udbPath, backup);
    } catch (err: any) {
      return { ok: false, applied: 0, errors: [], error: 'Не удалось создать бэкап: ' + String(err?.message ?? err) };
    }
  }
  const sqlFile = path.join(os.tmpdir(), 'ps-udb-sql-' + Date.now() + '.json');
  try {
    fs.writeFileSync(sqlFile, '\ufeff' + JSON.stringify(statements), 'utf8');
    const res = await runWithFallback(WRITE_SCRIPT, {
      UDB_PATH: udbPath,
      UDB_PASS: password,
      UDB_SQLFILE: sqlFile,
    });
    if (res?.__error) return { ok: false, applied: 0, errors: [], backup, error: String(res.__error) };
    return {
      ok: true,
      applied: Number(res.applied ?? 0),
      errors: Array.isArray(res.errors) ? res.errors.map(String) : [],
      backup,
    };
  } catch (err: any) {
    return { ok: false, applied: 0, errors: [], backup, error: String(err?.message ?? err) };
  } finally {
    try { fs.unlinkSync(sqlFile); } catch { /* не критично */ }
  }
}
