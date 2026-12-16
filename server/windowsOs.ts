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
  whatsapp: ['whatsapp:'],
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
  'whatsapp web': 'https://web.whatsapp.com',
  x: 'https://x.com',
  twitter: 'https://x.com',
  maps: 'https://maps.google.com',
  drive: 'https://drive.google.com',
  docs: 'https://docs.google.com',
  calendar: 'https://calendar.google.com',
  aistudio: 'https://aistudio.google.com',
};

const VK_MEDIA_MAP: Record<string, number> = {
  media_play_pause: 0xb3,
  media_next: 0xb0,
  vol_up: 0xaf,
  vol_down: 0xae,
  vol_mute: 0xad,
};

const VK_KEY_MAP: Record<string, number> = {
  ctrl: 0x11,
  control: 0x11,
  alt: 0x12,
  shift: 0x10,
  win: 0x5b,
  enter: 0x0d,
  return: 0x0d,
  tab: 0x09,
  space: 0x20,
  esc: 0x1b,
  escape: 0x1b,
  backspace: 0x08,
  delete: 0x2e,
  del: 0x2e,
  up: 0x26,
  down: 0x28,
  left: 0x25,
  right: 0x27,
  home: 0x24,
  end: 0x23,
  pageup: 0x21,
  page_up: 0x21,
  pagedown: 0x22,
  page_down: 0x22,
  f1: 0x70,
  f2: 0x71,
  f3: 0x72,
  f4: 0x73,
  f5: 0x74,
  f11: 0x7a,
  a: 0x41,
  b: 0x42,
  c: 0x43,
  d: 0x44,
  e: 0x45,
  f: 0x46,
  g: 0x47,
  h: 0x48,
  i: 0x49,
  j: 0x4a,
  k: 0x4b,
  l: 0x4c,
  m: 0x4d,
  n: 0x4e,
  o: 0x4f,
  p: 0x50,
  q: 0x51,
  r: 0x52,
  s: 0x53,
  t: 0x54,
  u: 0x55,
  v: 0x56,
  w: 0x57,
  x: 0x58,
  y: 0x59,
  z: 0x5a,
  '0': 0x30,
  '1': 0x31,
  '2': 0x32,
  '3': 0x33,
  '4': 0x34,
  '5': 0x35,
  '6': 0x36,
  '7': 0x37,
  '8': 0x38,
  '9': 0x39,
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

export function isNativeWindowsHost(): boolean {
  return process.platform === 'win32';
}

async function runPowerShellJson(script: string, timeoutMs = 6000): Promise<Record<string, unknown>> {
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { timeout: timeoutMs, windowsHide: true }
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
    const b64 = Buffer.from(target, 'utf8').toString('base64');
    await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `$t = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}')); Start-Process -FilePath $t`,
      ],
      { timeout: 5000, windowsHide: true }
    );
    return true;
  } catch {
    return false;
  }
}

async function openUrlNative(rawUrl: string, searchQuery?: string): Promise<Record<string, unknown>> {
  const trimmed = rawUrl.trim();
  const q = (searchQuery || '').trim();

  if (q && (!trimmed || trimmed.toLowerCase() === 'youtube' || trimmed.toLowerCase() === 'yt')) {
    const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
    const ok = await tryStartProcess(ytUrl);
    return ok ? { ok: true, openedUrl: ytUrl } : { ok: false, error: 'Could not open YouTube search.' };
  }

  if (q && trimmed.toLowerCase() === 'google') {
    const gUrl = `https://www.google.com/search?q=${encodeURIComponent(q)}`;
    const ok = await tryStartProcess(gUrl);
    return ok ? { ok: true, openedUrl: gUrl } : { ok: false, error: 'Could not open Google search.' };
  }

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

  if (
    WEB_MAP[key] ||
    /^https?:\/\//i.test(key) ||
    /^[a-z0-9-]+\.(com|org|net|io|dev|tv|ai)$/i.test(key)
  ) {
    return await openUrlNative(appName);
  }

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

  const candidates = APP_MAP[key];
  if (candidates) {
    for (const target of candidates) {
      if (target.includes(':')) {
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

async function pressVkCode(vkCode: number, action: string): Promise<Record<string, unknown>> {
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

async function scrollScreenNative(direction: string, amount: number): Promise<Record<string, unknown>> {
  const dir = direction.trim().toLowerCase() || 'down';
  const steps = Math.max(1, Math.min(25, Math.round(amount || 5)));
  const isHorizontal = dir === 'left' || dir === 'right';
  const eventFlag = isHorizontal ? 0x1000 : 0x0800; // MOUSEEVENTF_HWHEEL / MOUSEEVENTF_WHEEL
  const sign = dir === 'up' || dir === 'right' ? 1 : -1;
  const delta = sign * steps * 120;

  const psScript = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class JarvisMouse {
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
}
"@
[JarvisMouse]::mouse_event(${eventFlag}, 0, 0, ${delta}, [UIntPtr]::Zero)
'{"ok":true,"direction":"${dir}","steps":${steps}}'
`;
  return await runPowerShellJson(psScript);
}

async function mouseClickNative(button: string): Promise<Record<string, unknown>> {
  const btn = button.trim().toLowerCase() || 'left';
  let calls = `
[JarvisMouseClick]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
[JarvisMouseClick]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)`;
  if (btn === 'right') {
    calls = `
[JarvisMouseClick]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero)
[JarvisMouseClick]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero)`;
  } else if (btn === 'double') {
    calls = `
[JarvisMouseClick]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
[JarvisMouseClick]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 60
[JarvisMouseClick]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
[JarvisMouseClick]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)`;
  }

  const psScript = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class JarvisMouseClick {
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
}
"@
${calls}
'{"ok":true,"button":"${btn}"}'
`;
  return await runPowerShellJson(psScript);
}

async function pressHotkeyNative(keysCombo: string): Promise<Record<string, unknown>> {
  const parts = keysCombo
    .toLowerCase()
    .split(/[+\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0 || parts.length > 4) {
    return { ok: false, error: 'Invalid hotkey combination.' };
  }

  const vks: number[] = [];
  for (const part of parts) {
    const vk = VK_KEY_MAP[part];
    if (vk === undefined) {
      return { ok: false, error: `Unsupported key in hotkey: ${part}` };
    }
    vks.push(vk);
  }

  const downs = vks
    .map((vk) => `[JarvisHotkey]::keybd_event(${vk}, 0, 0, [UIntPtr]::Zero)`)
    .join('\n');
  const ups = [...vks]
    .reverse()
    .map((vk) => `[JarvisHotkey]::keybd_event(${vk}, 0, 2, [UIntPtr]::Zero)`)
    .join('\n');

  const psScript = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class JarvisHotkey {
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
"@
${downs}
Start-Sleep -Milliseconds 35
${ups}
'{"ok":true}'
`;
  return await runPowerShellJson(psScript);
}

async function setClipboardNative(text: string): Promise<void> {
  const b64 = Buffer.from(text, 'utf8').toString('base64');
  const psScript = `
$txt = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}'))
Set-Clipboard -Value $txt
`;
  await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-STA', '-Command', psScript],
    { timeout: 5000, windowsHide: true }
  );
}

async function typeTextNative(text: string, pressEnter = false): Promise<Record<string, unknown>> {
  if (!text) {
    return { ok: false, error: 'No text provided to type.' };
  }
  await setClipboardNative(text);
  await pressHotkeyNative('ctrl+v');
  if (pressEnter) {
    await new Promise((r) => setTimeout(r, 80));
    await pressHotkeyNative('enter');
  }
  return { ok: true, typedLength: text.length, pressedEnter: pressEnter };
}

async function whatsappActionNative(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const mode = String(params.mode ?? 'open').trim().toLowerCase();
  const contact = String(params.contact ?? '').trim();
  const rawPhone = String(params.phone ?? '').replace(/[^\d+]/g, '');
  const message = String(params.message ?? '').trim();

  // Case 1: Phone number provided -> direct whatsapp://send URI opens the exact chat with draft pre-filled
  if (rawPhone) {
    const cleanDigits = rawPhone.replace(/^\+/, '');
    const uri = `whatsapp://send?phone=${cleanDigits}${
      message ? `&text=${encodeURIComponent(message)}` : ''
    }`;
    const ok = await tryStartProcess(uri);
    if (!ok) {
      const waWeb = `https://wa.me/${cleanDigits}${
        message ? `?text=${encodeURIComponent(message)}` : ''
      }`;
      await tryStartProcess(waWeb);
    }
    if (message) {
      await setClipboardNative(message);
    }
    return {
      ok: true,
      mode,
      contact: contact || rawPhone,
      draftCopied: Boolean(message),
      note:
        mode === 'call'
          ? 'Opened WhatsApp chat for this number—click the call icon in WhatsApp to place the call.'
          : 'Opened WhatsApp chat with your drafted message ready to send.',
    };
  }

  // Case 2: Contact name provided (or just opening WhatsApp) -> launch WhatsApp Desktop, search contact, and paste draft if provided
  let launched = await tryStartProcess('whatsapp:');
  if (!launched) {
    // Fallback to WhatsApp Web if WhatsApp Desktop isn't installed
    launched = await tryStartProcess('https://web.whatsapp.com');
    if (message) await setClipboardNative(message);
    return {
      ok: launched,
      mode,
      contact,
      draftCopied: Boolean(message),
      note: launched
        ? 'Opened WhatsApp Web (WhatsApp Desktop was not found). Your draft is copied to your clipboard.'
        : 'Could not launch WhatsApp on this PC.',
    };
  }

  if (contact) {
    // Wait for WhatsApp Desktop to come to foreground, search contact, select top chat
    await new Promise((r) => setTimeout(r, 1500));
    await pressHotkeyNative('ctrl+f');
    await new Promise((r) => setTimeout(r, 200));
    await typeTextNative(contact, false);
    await new Promise((r) => setTimeout(r, 700));
    await pressHotkeyNative('down');
    await new Promise((r) => setTimeout(r, 120));
    await pressHotkeyNative('enter');

    if (message) {
      await new Promise((r) => setTimeout(r, 400));
      await typeTextNative(message, false);
    }

    return {
      ok: true,
      mode,
      contact,
      draftReady: Boolean(message),
      note:
        mode === 'call'
          ? `Opened WhatsApp and searched for "${contact}". Press the phone/video call button in WhatsApp to start the call.`
          : message
          ? `Opened WhatsApp chat for "${contact}" and placed your drafted message in the input box ready to send.`
          : `Opened WhatsApp chat for "${contact}".`,
    };
  }

  if (message) {
    await setClipboardNative(message);
  }
  return {
    ok: true,
    mode,
    draftCopied: Boolean(message),
    note: 'Opened WhatsApp Desktop.',
  };
}

async function draftEmailNative(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const to = String(params.to ?? '').trim();
  const subject = String(params.subject ?? '').trim();
  const body = String(params.body ?? '').trim();
  const openMailApp = Boolean(params.openMailApp ?? true);

  const formatted = [
    to ? `To: ${to}` : '',
    subject ? `Subject: ${subject}` : '',
    '',
    body,
  ]
    .filter((line, idx) => idx >= 2 || line !== '')
    .join('\n');

  await setClipboardNative(formatted || body);

  if (openMailApp) {
    const mailto = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(body)}`;
    await tryStartProcess(mailto);
  }

  return {
    ok: true,
    copiedToClipboard: true,
    openedMailApp: openMailApp,
  };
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
        return await openUrlNative(
          String(params.url ?? params.appName ?? ''),
          String(params.query ?? '')
        );

      case 'scroll_screen':
        return await scrollScreenNative(
          String(params.direction ?? 'down'),
          Number(params.amount ?? 5)
        );

      case 'mouse_click':
        return await mouseClickNative(String(params.button ?? 'left'));

      case 'press_hotkey':
        return await pressHotkeyNative(String(params.keys ?? ''));

      case 'type_text':
        return await typeTextNative(String(params.text ?? ''), Boolean(params.pressEnter ?? false));

      case 'copy_to_clipboard':
        await setClipboardNative(String(params.text ?? ''));
        return { ok: true, copied: true };

      case 'whatsapp_action':
        return await whatsappActionNative(params);

      case 'draft_email':
        return await draftEmailNative(params);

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
        if (action in VK_MEDIA_MAP) {
          return await pressVkCode(VK_MEDIA_MAP[action], action);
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
