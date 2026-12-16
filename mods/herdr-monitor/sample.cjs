'use strict';
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const options = { windowsHide: true, encoding: 'utf8', timeout: 3500, maxBuffer: 4 * 1024 * 1024 };

// Only names and counters. Never request command lines, paths to documents or window titles.
function windowsProcesses() {
  const script = String.raw`[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $rows = foreach ($p in [Diagnostics.Process]::GetProcesses()) {
      if ($p.Id -eq 0 -or $p.Id -eq $PID) { continue }
      try {
        $cpu = $p.TotalProcessorTime
        $start = $p.StartTime
        $stamp = if ($null -ne $start) { $start.ToFileTimeUtc().ToString() }
        [pscustomobject]@{ pid=$p.Id; name=$p.ProcessName; rss=$p.WorkingSet64; ms=$cpu.TotalMilliseconds; start=$stamp }
      } catch { continue }
    }
    ConvertTo-Json -Compress -InputObject @($rows)`;
  const exe = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return JSON.parse(execFileSync(exe, ['-NoLogo','-NoProfile','-NonInteractive','-WindowStyle','Hidden','-Command',script], options));
}

function parsePs(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    // BSD ps: pid, cumulative CPU time, resident KiB, executable name.
    const m = line.match(/^\s*(\d+)\s+(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)\s+(\d+)\s+(.+?)\s*$/);
    if (!m) continue;
    const seconds = (+m[2] || 0)*86400 + (+m[3] || 0)*3600 + (+m[4])*60 + (+m[5]);
    rows.push({ pid: +m[1], name: path.posix.basename(m[7]), rss: +m[6]*1024, ms: Math.round(seconds*1000) });
  }
  return rows;
}

function sample() {
  let processes = null;
  try {
    const list = process.platform === 'win32' ? windowsProcesses() :
      parsePs(execFileSync(process.platform === 'darwin'?'/bin/ps':'ps', ['-axo','pid=,time=,rss=,comm='], { ...options, env: {...process.env, LC_ALL:'C'} }));
    if (list.length) processes = list.filter(p => p.pid !== process.pid);
  } catch { /* System metrics remain usable if process enumeration is unavailable. */ }
  const cores = os.cpus();
  let idle = 0, ticks = 0;
  for (const {times:t} of cores) {
    idle += t.idle;
    ticks += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { time: Date.now(), cores: cores.length, ticks, idle, total: os.totalmem(), free: os.freemem(), processes };
}

if (require.main === module) console.log(JSON.stringify(sample()));
module.exports = { parsePs, sample };
