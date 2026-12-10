'use strict';
/* Build the Windows safe-fs helper (MSVC / clang++ / MinGW g++). */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

if (process.platform !== 'win32') { console.log('safe-fs-win32: not required on non-Windows'); process.exit(0); }

const dir = __dirname;
const source = path.join(dir, 'safe-fs-win32.cpp');
const output = path.join(dir, 'safe-fs-win32.exe');
const candidates = process.env.CXX ? [process.env.CXX] : ['clang++', 'cl', 'g++', 'C:\\Program Files\\LLVM\\bin\\clang++.exe'];
let compiler = null;
for (const candidate of candidates) {
  const isMsvc = path.basename(candidate).toLowerCase() === 'cl.exe' || candidate.toLowerCase() === 'cl';
  const probe = spawnSync(candidate, isMsvc ? ['/Bv'] : ['--version'], { encoding: 'utf8', windowsHide: true });
  const banner = String(probe.stdout || '') + String(probe.stderr || '');
  if (!probe.error && (probe.status === 0 || (isMsvc && /Microsoft.*C\/C\+\+|Compiler Version/i.test(banner)))) {
    compiler = candidate;
    break;
  }
}
if (!compiler) {
  // Common winget MinGW location used by MDM1 development images.
  const wingetRoot = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages') : '';
  if (wingetRoot && fs.existsSync(wingetRoot)) {
    for (const pkg of fs.readdirSync(wingetRoot)) {
      const guess = path.join(wingetRoot, pkg, 'mingw64', 'bin', 'g++.exe');
      if (fs.existsSync(guess)) { compiler = guess; break; }
    }
  }
}
if (!compiler) { console.error('No C++ compiler found. Set CXX, or install LLVM / MSVC / MinGW.'); process.exit(1); }

let result;
if (path.basename(compiler).toLowerCase() === 'cl.exe' || compiler.toLowerCase() === 'cl') {
  result = spawnSync(compiler, ['/std:c++17', '/O2', '/EHsc', source, '/Fe:' + output, 'ntdll.lib'], { stdio: 'inherit', windowsHide: true });
} else {
  result = spawnSync(compiler, [source, '-o', output, '-std=c++17', '-O2', '-static', '-lntdll'], { stdio: 'inherit', windowsHide: true });
}
if (result.error) { console.error(result.error.message); process.exit(1); }
if (result.status === null || result.status === undefined) process.exit(1);
process.exit(result.status);
