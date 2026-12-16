import { execFile, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const APP_MAP: Record<string, string[]> = {
  notepad: ['notepad.exe'],
  calc: ['calc.exe'],
  calculator: ['calc.exe'],
  paint: ['mspaint.exe'],
  mspaint: ['mspaint.exe'],
  explorer: ['explorer.exe'],
  files: ['explorer.exe'],
  cmd: ['cmd.exe'],
  powershell: ['powershell.exe'],
  terminal: ['wt.exe'],
  wt: ['wt.exe'],
  taskmgr: ['taskmgr.exe'],
  'task manager': ['taskmgr.exe'],
  edge: ['msedge.exe', 'msedge'],
  msedge: ['msedge.exe', 'msedge'],
  chrome: ['chrome.exe', 'chrome'],
  'google chrome': ['chrome.exe', 'chrome'],
  code: ['code.cmd', 'Code.exe', 'code'],
  vscode: ['code.cmd', 'Code.exe', 'code'],
  'vs code': ['code.cmd', 'Code.exe', 'code'],
  spotify: ['Spotify.exe', 'spotify'],
  discord: ['Discord.exe'],
  settings: ['ms-settings:'],
};

const WEB_MAP: Record<string, string> = {
  youtube: 'https://www.youtube.com',
  yt: 'https://www.youtube.com',
  google: 'https://www.google.com',
  gmail: 'https://mail.google.com',
  github: 'https://github.com',
  netflix: 'https://www.netflix.com',
  twitch: 'https://www.twitch.tv',
  reddit: 'https://www.reddit.com',
  instagram: 'https://www.instagram.com',
  whatsapp: 'https://web.whatsapp.com',
  x: 'https://x.com',
  twitter: 'https://x.com',
  maps: 'https://maps.google.com',
  drive: 'https://drive.google.com',
  docs: 'https://docs.google.com',
  calendar: 'https://calendar.google.com',
  aistudio: 'https://aistudio.google.com',
};

function getKnownWindowsExePaths(key: string): string[] {
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const localApp = process.env['LOCALAPPDATA'] || '';
  const appData = process.env['APPDATA'] || '';

  const map: Record<string, string[]> = {
    chrome: [
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(localApp, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ],
    'google chrome': [
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(localApp, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ],
    edge: [
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ],
    msedge: [
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ],
    code: [
      path.join(localApp, 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(pf, 'Microsoft VS Code', 'Code.exe'),
    ],
    vscode: [
      path.join(localApp, 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(pf, 'Microsoft VS Code', 'Code.exe'),
    ],
    'vs code': [
      path.join(localApp, 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(pf, 'Microsoft VS Code', 'Code.exe'),
    ],
    spotify: [
      path.join(appData, 'Spotify', 'Spotify.exe'),
      path.join(localApp, 'Microsoft', 'WindowsApps', 'Spotify.exe'),
    ],
    discord: [path.join(localApp, 'Discord', 'Update.exe')],
  };

  return (map[key] || []).filter((p) => p && fs.existsSync(p));
}

const VK_MAP: Record<string, number> = {
  media_play_pause: 0xb3,
  media_next: 0xb0,
  vol_up: 0xaf,
  vol_down: 0xae,
  vol_mute: 0xad,
};

export function isNativeWindowsHost(): boolean {
  return process.platform === 'win32';
}

async function runPowerShellJson(script: string): Promise<Record<string, unknown>> {
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { timeout: 5000, windowsHide: true }
  );
  const trimmed = stdout.trim();
  return trimmed ? (JSON.parse(trimmed) as Record<string, unknown>) : { ok: true };
}

async function getActiveWindowsNative(): Promise<Record<string, unknown>> {
  const psScript = `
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
@{
  ok = $true
  activeWindow = @{
    title = $sb.ToString()
    process = if ($fgProc) { $fgProc.ProcessName } else { '' }
    pid = [int]$fgPid
  }
  openWindows = @($open)
} | ConvertTo-Json -Depth 4 -Compress
`;
  return await runPowerShellJson(psScript);
}

function trySpawnDetached(executable: string, args: string[] = []): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn(executable, args, {
        detached: true,
        stdio: 'ignore',
        shell: false,
        windowsHide: false,
      });
      let settled = false;
      child.once('spawn', () => {
        if (!settled) {
          settled = true;
          child.unref();
          resolve(true);
        }
      });
      child.once('error', () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      });
    } catch {
      resolve(false);
    }
  });
}

async function tryStartProcess(target: string): Promise<boolean> {
  try {
    await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Start-Process -FilePath '${target.replace(/'/g, "''")}'`,
      ],
      { timeout: 4500, windowsHide: true }
    );
    return true;
  } catch {
    return false;
  }
}

async function openUrlNative(rawUrl: string): Promise<Record<string, unknown>> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'No URL provided.' };
  }
  const mapped = WEB_MAP[trimmed.toLowerCase()];
  let targetUrl = mapped || trimmed;
  if (!/^https?:\/\//i.test(targetUrl)) {
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(targetUrl)) {
      targetUrl = `https://${targetUrl}`;
    } else {
      return { ok: false, error: `Unsupported URL: ${trimmed}` };
    }
  }
  const ok = await tryStartProcess(targetUrl);
  return ok
    ? { ok: true, openedUrl: targetUrl }
    : { ok: false, error: `Could not open ${targetUrl} in browser.` };
}

async function launchAppNative(appName: string): Promise<Record<string, unknown>> {
  const key = appName.trim().toLowerCase();
  if (!key) {
    return { ok: false, error: 'No application name was provided.' };
  }

  // 0) Check if user asked to open a website (e.g. YouTube, Gmail, GitHub, or URL)
  if (WEB_MAP[key] || /^https?:\/\//i.test(key) || /^[a-z0-9-]+\.(com|org|net|io|dev|tv|ai)$/i.test(key)) {
    return await openUrlNative(appName);
  }

  // 1) Check well-known full Windows installation paths first (e.g. Chrome, Edge, VS Code, Spotify)
  const fullPaths = getKnownWindowsExePaths(key);
  for (const exePath of fullPaths) {
    const args =
      key === 'discord' && exePath.toLowerCase().endsWith('update.exe')
        ? ['--processStart', 'Discord.exe']
        : [];
    if (await trySpawnDetached(exePath, args)) {
      return { ok: true, launched: path.basename(exePath) };
    }
  }

  // 2) Try mapped candidates (URI schemes, PATH executables, and Windows App Paths via Start-Process)
  const candidates = APP_MAP[key];
  if (candidates) {
    for (const target of candidates) {
      if (target.startsWith('ms-')) {
        if (await tryStartProcess(target)) {
          return { ok: true, launched: target };
        }
        continue;
      }
      if (await trySpawnDetached(target)) {
        return { ok: true, launched: target };
      }
      if (await tryStartProcess(target)) {
        return { ok: true, launched: target };
      }
    }
    return { ok: false, error: `Could not find ${appName} installed on this Windows PC.` };
  }

  // 3) Safe generic executable lookup via Start-Process (handles Windows App Paths registry)
  if (!/^[a-z0-9_ .-]{1,40}$/.test(key)) {
    return { ok: false, error: 'Unsupported application name format.' };
  }

  const exe = key.endsWith('.exe') ? key : `${key}.exe`;
  if (await trySpawnDetached(exe)) {
    return { ok: true, launched: exe };
  }
  if ((await tryStartProcess(exe)) || (await tryStartProcess(key))) {
    return { ok: true, launched: key };
  }

  return { ok: false, error: `Application '${appName}' could not be launched on Windows.` };
}

async function pressMediaKeyNative(vkCode: number, action: string): Promise<Record<string, unknown>> {
  const psScript = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class JarvisKeys {
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
"@
[JarvisKeys]::keybd_event(${vkCode}, 0, 0, [UIntPtr]::Zero)
[JarvisKeys]::keybd_event(${vkCode}, 0, 2, [UIntPtr]::Zero)
'{"ok":true,"action":"${action}"}'
`;
  return await runPowerShellJson(psScript);
}

export async function executeNativeWindowsAction(
  action: string,
  params: Record<string, unknown>
): Promise<Record<string, unknown>> {
  if (!isNativeWindowsHost()) {
    return { ok: false, bridgeOffline: true, error: 'Not running natively on Windows.' };
  }

  try {
    switch (action) {
      case 'get_active_windows':
        return await getActiveWindowsNative();

      case 'launch_app':
        return await launchAppNative(String(params.appName ?? ''));

      case 'open_url':
        return await openUrlNative(String(params.url ?? params.appName ?? ''));

      case 'lock_pc':
        await execFileAsync('rundll32.exe', ['user32.dll,LockWorkStation'], { windowsHide: true });
        return { ok: true, message: 'Workstation locked.' };

      case 'shutdown_pc':
        await execFileAsync('shutdown', ['/s', '/t', '10'], { windowsHide: true });
        return { ok: true, message: 'Windows shutdown scheduled in 10 seconds.' };

      case 'cancel_shutdown':
        await execFileAsync('shutdown', ['/a'], { windowsHide: true });
        return { ok: true, message: 'Scheduled Windows shutdown canceled.' };

      default:
        if (action in VK_MAP) {
          return await pressMediaKeyNative(VK_MAP[action], action);
        }
        return { ok: false, error: `Unsupported Windows action: ${action}` };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Native Windows OS action failed.',
    };
  }
}
