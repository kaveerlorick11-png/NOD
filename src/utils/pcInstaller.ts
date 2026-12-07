import { downloadFile } from './helpers';

function safeAppUrl(rawUrl?: string): string {
  const candidate =
    rawUrl ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    // Fallback below
  }
  return 'https://ais-pre-hialh247hbmjgaszzjcpb3-62660474388.europe-west3.run.app';
}

export function downloadWindowsExeInstaller(rawUrl?: string): void {
  const appUrl = safeAppUrl(rawUrl);
  const endpoint = `/api/download/windows-exe?url=${encodeURIComponent(appUrl)}`;
  const a = document.createElement('a');
  a.href = endpoint;
  a.download = 'Nicholas_ODwyer_MIDP_Setup.exe';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function downloadWindowsDesktopInstaller(rawUrl?: string): void {
  const appUrl = safeAppUrl(rawUrl);
  const lines = [
    '@echo off',
    'setlocal EnableExtensions',
    'title Nicholas O\'Dwyer MIDP/TIDP - PC Desktop App Installer',
    `set "APP_URL=${appUrl}"`,
    'set "APP_NAME=Nicholas O\'Dwyer MIDP"',
    '',
    'echo ============================================================',
    'echo   Nicholas O\'Dwyer - Information Delivery Plan (MIDP/TIDP)',
    'echo   Installing Desktop App Shortcuts & Launching Standalone App',
    'echo ============================================================',
    'echo.',
    '',
    'set "BROWSER_EXE="',
    'if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER_EXE=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined BROWSER_EXE if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER_EXE=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined BROWSER_EXE if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER_EXE=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined BROWSER_EXE if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER_EXE=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined BROWSER_EXE if exist "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER_EXE=%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"',
    '',
    'if defined BROWSER_EXE (',
    '  echo Creating Desktop and Start Menu shortcuts...',
    '  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desktop = [Environment]::GetFolderPath(\'Desktop\'); $startMenu = Join-Path $env:APPDATA \'Microsoft\\Windows\\Start Menu\\Programs\'; foreach ($dir in @($desktop, $startMenu)) { if (Test-Path $dir) { $lnk = $ws.CreateShortcut((Join-Path $dir \'%APP_NAME%.lnk\')); $lnk.TargetPath = $env:BROWSER_EXE; $lnk.Arguments = \'--app=\' + $env:APP_URL + \' --new-window\'; $lnk.Description = \'Nicholas O\'\'Dwyer MIDP/TIDP Cloud Worksharing Workspace\'; $lnk.IconLocation = $env:BROWSER_EXE + \',0\'; $lnk.Save() } }" >nul 2>&1',
    '  echo Shortcuts created. Launching %APP_NAME%...',
    '  start "" "%BROWSER_EXE%" --app="%APP_URL%" --new-window',
    ') else (',
    '  echo Microsoft Edge or Google Chrome not found in standard folders.',
    '  echo Opening in your default browser...',
    '  start "" "%APP_URL%"',
    ')',
    '',
    'endlocal',
    'exit /b 0',
  ];

  downloadFile(
    'Install_Nicholas_ODwyer_MIDP_PC.cmd',
    lines.join('\r\n') + '\r\n',
    'application/octet-stream'
  );
}

export function downloadWindowsUrlShortcut(rawUrl?: string): void {
  const appUrl = safeAppUrl(rawUrl);
  const content = [
    '[InternetShortcut]',
    `URL=${appUrl}`,
    'IconIndex=0',
  ].join('\r\n');

  downloadFile(
    'Nicholas_ODwyer_MIDP.url',
    content + '\r\n',
    'application/internet-shortcut'
  );
}

export function downloadMacDesktopLauncher(rawUrl?: string): void {
  const appUrl = safeAppUrl(rawUrl);
  const lines = [
    '#!/bin/bash',
    `APP_URL="${appUrl}"`,
    'if [ -d "/Applications/Google Chrome.app" ]; then',
    '  open -na "Google Chrome" --args --app="$APP_URL" --new-window',
    'elif [ -d "/Applications/Microsoft Edge.app" ]; then',
    '  open -na "Microsoft Edge" --args --app="$APP_URL" --new-window',
    'else',
    '  open "$APP_URL"',
    'fi',
  ];

  downloadFile(
    'Launch_Nicholas_ODwyer_MIDP_Mac.command',
    lines.join('\n') + '\n',
    'application/x-shellscript'
  );
}
