import { execFile, spawn } from 'child_process';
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
  edge: ['msedge.exe'],
  msedge: ['msedge.exe'],
  chrome: ['chrome.exe'],
  'google chrome': ['chrome.exe'],
  code: ['code.cmd', 'Code.exe'],
  vscode: ['code.cmd', 'Code.exe'],
  'vs code': ['code.cmd', 'Code.exe'],
  spotify: ['Spotify.exe'],
  discord: ['Discord.exe'],
  settings: ['ms-settings:'],
};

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

async function launchAppNative(appName: string): Promise<Record<string, unknown>> {
  const key = appName.trim().toLowerCase();
  if (!key) {
    return { ok: false, error: 'No application name was provided.' };
  }

  const candidates = APP_MAP[key];
  if (candidates) {
    for (const target of candidates) {
      if (target.startsWith('ms-')) {
        await execFileAsync('cmd.exe', ['/c', 'start', '', target], { windowsHide: true });
        return { ok: true, launched: target };
      }
      try {
        const child = spawn(target, [], {
          detached: true,
          stdio: 'ignore',
          shell: false,
          windowsHide: false,
        });
        child.unref();
        return { ok: true, launched: target };
      } catch {
        // try next candidate or fallback to Start-Process
      }
    }
    const primary = candidates[0];
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', `Start-Process -FilePath '${primary.replace(/'/g, "''")}'`],
      { timeout: 4000, windowsHide: true }
    );
    return { ok: true, launched: primary };
  }

  if (!/^[a-z0-9_.-]{1,40}$/.test(key)) {
    return { ok: false, error: 'Unsupported application name format.' };
  }

  const exe = key.endsWith('.exe') ? key : `${key}.exe`;
  await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `Start-Process -FilePath '${exe}'`],
    { timeout: 4000, windowsHide: true }
  );
  return { ok: true, launched: exe };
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
