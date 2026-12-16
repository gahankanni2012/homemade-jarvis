import React, { useMemo, useState } from 'react';
import { Check, CheckCircle2, Copy, Download, Laptop, RefreshCw, ShieldCheck, X } from 'lucide-react';

export const BRIDGE_TOKEN_STORAGE_KEY = 'jarvis_win_bridge_token';
export const BRIDGE_BASE_URL = 'http://127.0.0.1:4123';

export function getOrCreateBridgeToken(): string {
  try {
    const existing = localStorage.getItem(BRIDGE_TOKEN_STORAGE_KEY);
    if (existing && existing.length >= 16) {
      return existing;
    }
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(BRIDGE_TOKEN_STORAGE_KEY, token);
    return token;
  } catch {
    return 'jarvis-local-bridge-token';
  }
}

function buildWindowsBridgeNode(token: string): string {
  const safeToken = token.replace(/['"\\\r\n]/g, '');
  return `// JARVIS Windows Companion Bridge (Node.js - zero dependencies)
// Run on Windows: node jarvis-windows-bridge.mjs

import http from 'node:http';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const HOST = '127.0.0.1';
const PORT = 4123;
const TOKEN = '${safeToken}';

const APP_MAP = {
  notepad: ['notepad.exe'],
  calc: ['calc.exe'],
  calculator: ['calc.exe'],
  paint: ['mspaint.exe'],
  explorer: ['explorer.exe'],
  cmd: ['cmd.exe'],
  powershell: ['powershell.exe'],
  terminal: ['wt.exe'],
  taskmgr: ['taskmgr.exe'],
  edge: ['msedge.exe'],
  chrome: ['chrome.exe'],
  code: ['code.cmd', 'Code.exe'],
  vscode: ['code.cmd', 'Code.exe'],
  spotify: ['Spotify.exe'],
  discord: ['Discord.exe'],
  settings: ['ms-settings:'],
};

const VK_MAP = {
  media_play_pause: 0xb3,
  media_next: 0xb0,
  vol_up: 0xaf,
  vol_down: 0xae,
  vol_mute: 0xad,
};

async function runPsJson(script) {
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { timeout: 5000, windowsHide: true }
  );
  return stdout.trim() ? JSON.parse(stdout.trim()) : { ok: true };
}

async function handleAction(action, params = {}) {
  if (action === 'get_active_windows') {
    return await runPsJson(\`
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class JarvisWin32 {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
}
"@
$hwnd = [JarvisWin32]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder 512
[void][JarvisWin32]::GetWindowText($hwnd, $sb, $sb.Capacity)
[uint32]$fgPid = 0
[void][JarvisWin32]::GetWindowThreadProcessId($hwnd, [ref]$fgPid)
$fgProc = Get-Process -Id $fgPid -ErrorAction SilentlyContinue
$open = Get-Process | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object -First 25 @{N='title';E={$_.MainWindowTitle}}, @{N='process';E={$_.ProcessName}}, @{N='pid';E={$_.Id}}
@{ ok = $true; activeWindow = @{ title = $sb.ToString(); process = if ($fgProc) { $fgProc.ProcessName } else { '' }; pid = [int]$fgPid }; openWindows = @($open) } | ConvertTo-Json -Depth 4 -Compress
\`);
  }
  if (action === 'launch_app') {
    const key = String(params.appName || '').trim().toLowerCase();
    const candidates = APP_MAP[key];
    const target = candidates ? candidates[0] : /^[a-z0-9_.-]{1,40}$/.test(key) ? (key.endsWith('.exe') ? key : key + '.exe') : '';
    if (!target) return { ok: false, error: 'Unsupported app name.' };
    if (target.startsWith('ms-')) {
      await execFileAsync('cmd.exe', ['/c', 'start', '', target], { windowsHide: true });
    } else {
      spawn(target, [], { detached: true, stdio: 'ignore', shell: false }).unref();
    }
    return { ok: true, launched: target };
  }
  if (action === 'lock_pc') {
    await execFileAsync('rundll32.exe', ['user32.dll,LockWorkStation'], { windowsHide: true });
    return { ok: true, message: 'Workstation locked.' };
  }
  if (action === 'shutdown_pc') {
    await execFileAsync('shutdown', ['/s', '/t', '10'], { windowsHide: true });
    return { ok: true, message: 'Windows shutdown scheduled in 10 seconds.' };
  }
  if (action === 'cancel_shutdown') {
    await execFileAsync('shutdown', ['/a'], { windowsHide: true });
    return { ok: true, message: 'Scheduled shutdown canceled.' };
  }
  if (action in VK_MAP) {
    const vk = VK_MAP[action];
    await runPsJson(\`
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class JarvisKeys { [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo); }
"@
[JarvisKeys]::keybd_event(\${vk}, 0, 0, [UIntPtr]::Zero)
[JarvisKeys]::keybd_event(\${vk}, 0, 2, [UIntPtr]::Zero)
'{"ok":true}'
\`);
    return { ok: true, action };
  }
  return { ok: false, error: 'Unsupported action: ' + action };
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Private-Network': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Jarvis-Token',
    'Content-Type': 'application/json',
    'Content-Length': body.length,
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Private-Network': 'true',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Jarvis-Token',
    });
    res.end();
    return;
  }
  if (req.method === 'GET' && req.url === '/health') {
    sendJson(res, 200, { ok: true, platform: 'windows', port: PORT });
    return;
  }
  if (req.method === 'POST' && req.url === '/action') {
    const provided = String(req.headers['x-jarvis-token'] || '');
    const a = Buffer.from(provided);
    const b = Buffer.from(TOKEN);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      sendJson(res, 401, { ok: false, error: 'Invalid X-Jarvis-Token' });
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const result = await handleAction(String(body.action || ''), body.params || {});
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err?.message || 'Action failed' });
    }
    return;
  }
  sendJson(res, 404, { ok: false, error: 'Not found' });
});

server.listen(PORT, HOST, () => {
  console.log('JARVIS Windows Bridge listening on http://' + HOST + ':' + PORT);
});
`;
}

function buildWindowsBridgePython(token: string): string {
  const safeToken = token.replace(/['"\\\r\n]/g, '');
  return `#!/usr/bin/env python3
"""
JARVIS Windows Companion Bridge
Runs locally on 127.0.0.1:4123 with zero third-party dependencies.
"""

import ctypes
import ctypes.wintypes
import hmac
import json
import os
import re
import shutil
import subprocess
from http.server import BaseHTTPRequestHandler, HTTPServer

HOST = "127.0.0.1"
PORT = 4123
TOKEN = "${safeToken}"

user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

APP_MAP = {
    "notepad": ["notepad.exe"],
    "calc": ["calc.exe"],
    "calculator": ["calc.exe"],
    "paint": ["mspaint.exe"],
    "explorer": ["explorer.exe"],
    "cmd": ["cmd.exe"],
    "powershell": ["powershell.exe"],
    "terminal": ["wt.exe"],
    "taskmgr": ["taskmgr.exe"],
    "edge": ["msedge.exe"],
    "chrome": ["chrome.exe"],
    "code": ["code.cmd", "Code.exe"],
    "vscode": ["code.cmd", "Code.exe"],
    "spotify": ["Spotify.exe"],
    "discord": ["Discord.exe"],
    "settings": ["ms-settings:"],
}

VK_MAP = {
    "media_play_pause": 0xB3,
    "media_next": 0xB0,
    "vol_up": 0xAF,
    "vol_down": 0xAE,
    "vol_mute": 0xAD,
}


def get_process_name(pid: int) -> str:
    handle = kernel32.OpenProcess(0x1000, False, pid)
    if not handle:
        return ""
    try:
        buf = ctypes.create_unicode_buffer(512)
        size = ctypes.wintypes.DWORD(len(buf))
        if kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
            return os.path.basename(buf.value)
        return ""
    finally:
        kernel32.CloseHandle(handle)


def get_window_info(hwnd: int) -> dict:
    length = user32.GetWindowTextLengthW(hwnd)
    title = ""
    if length > 0:
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value.strip()
    pid = ctypes.wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return {"title": title, "process": get_process_name(pid.value), "pid": pid.value}


def list_active_windows() -> dict:
    fg_hwnd = user32.GetForegroundWindow()
    foreground = get_window_info(fg_hwnd) if fg_hwnd else {"title": "", "process": "", "pid": 0}
    windows = []
    EnumWindowsProc = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.wintypes.HWND, ctypes.wintypes.LPARAM)

    def callback(hwnd, _lparam):
        if user32.IsWindowVisible(hwnd):
            info = get_window_info(hwnd)
            if info["title"]:
                windows.append(info)
        return True

    user32.EnumWindows(EnumWindowsProc(callback), 0)
    return {"ok": True, "activeWindow": foreground, "openWindows": windows[:25]}


def launch_app(app_name: str) -> dict:
    key = app_name.strip().lower()
    if not key:
        return {"ok": False, "error": "No application name was provided."}
    candidates = APP_MAP.get(key)
    if candidates:
        for target in candidates:
            if target.startswith("ms-"):
                os.startfile(target)  # type: ignore[attr-defined]
                return {"ok": True, "launched": target}
            resolved = shutil.which(target) or target
            try:
                subprocess.Popen([resolved], shell=False)
                return {"ok": True, "launched": target}
            except FileNotFoundError:
                continue
        return {"ok": False, "error": f"Could not find executable for {app_name}."}
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,40}", key):
        return {"ok": False, "error": "Unsupported application name format."}
    exe = key if key.endswith(".exe") else f"{key}.exe"
    resolved = shutil.which(exe)
    if not resolved:
        return {"ok": False, "error": f"Application '{app_name}' was not found on PATH."}
    subprocess.Popen([resolved], shell=False)
    return {"ok": True, "launched": os.path.basename(resolved)}


def press_vk(vk_code: int) -> None:
    user32.keybd_event(vk_code, 0, 0, 0)
    user32.keybd_event(vk_code, 0, 0x0002, 0)


def handle_action(action: str, params: dict) -> dict:
    if action == "get_active_windows":
        return list_active_windows()
    if action == "launch_app":
        return launch_app(str(params.get("appName", "")))
    if action == "lock_pc":
        ok = bool(user32.LockWorkStation())
        return {"ok": ok, "message": "Workstation locked." if ok else "LockWorkStation failed."}
    if action == "shutdown_pc":
        subprocess.run(["shutdown", "/s", "/t", "10"], check=True)
        return {"ok": True, "message": "Windows shutdown scheduled in 10 seconds."}
    if action == "cancel_shutdown":
        res = subprocess.run(["shutdown", "/a"], check=False)
        return {"ok": res.returncode == 0, "message": "Scheduled shutdown canceled." if res.returncode == 0 else "No pending shutdown."}
    if action in VK_MAP:
        press_vk(VK_MAP[action])
        return {"ok": True, "action": action}
    return {"ok": False, "error": f"Unsupported Windows action: {action}"}


class JarvisBridgeHandler(BaseHTTPRequestHandler):
    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Jarvis-Token")

    def _send_json(self, code: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.end_headers()

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send_json(200, {"ok": True, "platform": "windows", "port": PORT})
        else:
            self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        if self.path != "/action":
            self._send_json(404, {"ok": False, "error": "Not found"})
            return
        if not hmac.compare_digest(self.headers.get("X-Jarvis-Token", ""), TOKEN):
            self._send_json(401, {"ok": False, "error": "Invalid X-Jarvis-Token"})
            return
        length = int(self.headers.get("Content-Length", "0"))
        data = json.loads((self.rfile.read(length) if length > 0 else b"{}").decode("utf-8"))
        result = handle_action(str(data.get("action", "")).strip(), data.get("params") or {})
        self._send_json(200, result)


if __name__ == "__main__":
    server = HTTPServer((HOST, PORT), JarvisBridgeHandler)
    print(f"JARVIS Windows Bridge listening on http://{HOST}:{PORT}")
    server.serve_forever()
`;
}

interface WindowsBridgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  nativeWindowsOs: boolean;
  bridgeConnected: boolean;
  onBridgeStatusChange: (connected: boolean) => void;
}

export const WindowsBridgeModal: React.FC<WindowsBridgeModalProps> = ({
  isOpen,
  onClose,
  nativeWindowsOs,
  bridgeConnected,
  onBridgeStatusChange,
}) => {
  const [token, setToken] = useState<string>(() => getOrCreateBridgeToken());
  const [runtime, setRuntime] = useState<'node' | 'python'>('node');
  const [copied, setCopied] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const scriptText = useMemo(
    () => (runtime === 'node' ? buildWindowsBridgeNode(token) : buildWindowsBridgePython(token)),
    [runtime, token]
  );
  const scriptFileName = runtime === 'node' ? 'jarvis-windows-bridge.mjs' : 'jarvis_windows_bridge.py';
  const runCommand = runtime === 'node' ? 'node jarvis-windows-bridge.mjs' : 'python jarvis_windows_bridge.py';

  if (!isOpen) return null;

  const regenerateToken = () => {
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    const next = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(BRIDGE_TOKEN_STORAGE_KEY, next);
    setToken(next);
    setTestResult(null);
  };

  const copyScript = async () => {
    try {
      await navigator.clipboard.writeText(scriptText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setTestResult('Copy failed—use Download Script instead.');
    }
  };

  const downloadScript = () => {
    const blob = new Blob([scriptText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = scriptFileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const testConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      if (nativeWindowsOs) {
        const res = await fetch('/api/windows/test', { method: 'POST' });
        const data = await res.json();
        if (res.ok && data.ok) {
          const fg = data.activeWindow?.title || data.activeWindow?.process || 'Windows Desktop';
          setTestResult(`Native Windows OS active. Foreground window: ${fg}`);
        } else {
          setTestResult(data.error || 'Unable to query Windows foreground window.');
        }
        return;
      }

      const res = await fetch(`${BRIDGE_BASE_URL}/action`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Jarvis-Token': token,
        },
        body: JSON.stringify({ action: 'get_active_windows', params: {} }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        onBridgeStatusChange(true);
        const fg = data.activeWindow?.title || data.activeWindow?.process || 'Windows Desktop';
        setTestResult(`Connected. Foreground window: ${fg}`);
      } else {
        onBridgeStatusChange(false);
        setTestResult(data.error || 'Bridge rejected token—re-download script.');
      }
    } catch {
      onBridgeStatusChange(false);
      setTestResult(`Offline. Run ${runCommand} on your Windows PC first.`);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#091224] border border-sky-500/30 rounded-2xl max-w-2xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
              <Laptop className="w-4 h-4 text-sky-300" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                {nativeWindowsOs ? 'Windows Desktop OS Integration' : 'Windows Companion Bridge'}
              </h2>
              <p className="text-xs text-slate-400">
                Status:{' '}
                <span
                  className={
                    nativeWindowsOs || bridgeConnected
                      ? 'text-emerald-400 font-medium'
                      : 'text-slate-300'
                  }
                >
                  {nativeWindowsOs
                    ? 'Native Windows Mode Active (No separate bridge needed)'
                    : bridgeConnected
                    ? 'Connected on 127.0.0.1:4123'
                    : 'Not Connected'}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Windows Bridge setup"
            className="p-1.5 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {nativeWindowsOs ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-600/40 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <p className="text-emerald-100 font-medium">
                  JARVIS is running natively on your Windows PC.
                </p>
                <p className="text-emerald-200/80 leading-relaxed">
                  All Windows OS commands run automatically inside the TypeScript server—no extra script required.
                  Just ask JARVIS by voice to inspect open apps, launch VS Code or Chrome, adjust volume/media, lock your screen, or shut down your computer.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={testConnection}
              disabled={testing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
              <span>{testing ? 'Checking...' : 'Test Active Window Tracking'}</span>
            </button>
          </div>
        ) : (
          <>
            <p className="text-xs text-slate-300 leading-relaxed">
              When running from the cloud preview, run this lightweight script on your Windows PC—or export to GitHub and run{' '}
              <span className="font-mono text-sky-300">npm run dev</span> in VS Code on Windows for automatic built-in OS control with zero extra scripts.
            </p>

            <div className="flex gap-1 p-1 rounded-lg bg-[#050B16] border border-slate-800 w-fit">
              <button
                type="button"
                onClick={() => setRuntime('node')}
                className={`px-3 py-1.5 rounded-md text-xs transition-colors ${
                  runtime === 'node' ? 'bg-[#122240] text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Node.js (.mjs)
              </button>
              <button
                type="button"
                onClick={() => setRuntime('python')}
                className={`px-3 py-1.5 rounded-md text-xs transition-colors ${
                  runtime === 'python' ? 'bg-[#122240] text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Python (.py)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#050B16] border border-slate-800 space-y-1">
                <div className="font-mono text-sky-400">01 · Download</div>
                <p className="text-slate-400 leading-relaxed">
                  Save <span className="text-slate-200 font-mono">{scriptFileName}</span> (zero extra packages).
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#050B16] border border-slate-800 space-y-1">
                <div className="font-mono text-sky-400">02 · Run in VS Code / CMD</div>
                <p className="text-slate-400 leading-relaxed">
                  Run <span className="text-slate-200 font-mono">{runCommand}</span> in VS Code terminal or CMD.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#050B16] border border-slate-800 space-y-1">
                <div className="font-mono text-sky-400">03 · Speak</div>
                <p className="text-slate-400 leading-relaxed">
                  Say &ldquo;What app am I using?&rdquo;, &ldquo;Open VS Code&rdquo;, or &ldquo;Shut down my computer&rdquo;.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#050B16] border border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400">Local Security Token (bound to 127.0.0.1)</div>
                  <div className="text-xs font-mono text-slate-200 truncate">{token}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={regenerateToken}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-300 bg-[#0D182D] border border-slate-700 hover:border-sky-400/50 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>New Token</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={downloadScript}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download {scriptFileName}</span>
              </button>

              <button
                type="button"
                onClick={copyScript}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#0D182D] text-slate-200 border border-sky-500/20 hover:border-sky-400/50 transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-sky-400" />}
                <span>{copied ? 'Copied Script' : 'Copy Script'}</span>
              </button>

              <button
                type="button"
                onClick={testConnection}
                disabled={testing}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#0D182D] text-sky-200 border border-sky-500/30 hover:border-sky-400 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
                <span>{testing ? 'Checking...' : 'Test Connection'}</span>
              </button>
            </div>
          </>
        )}

        {testResult && (
          <div
            className={`p-3 rounded-xl border text-xs ${
              nativeWindowsOs || bridgeConnected
                ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
                : 'bg-amber-950/40 border-amber-700/60 text-amber-200'
            }`}
          >
            {testResult}
          </div>
        )}
      </div>
    </div>
  );
};
