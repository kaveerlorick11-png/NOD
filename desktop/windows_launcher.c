#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#define WIN32_LEAN_AND_MEAN

#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <stdio.h>
#include <string.h>

#define URL_MARKER "NOD_MIDP_URL_SLOT="
#define URL_SLOT_CAPACITY 512

/* Fixed 512-byte slot patched by /api/download/windows-exe at download time */
__attribute__((used))
static const char EMBEDDED_URL_SLOT[URL_SLOT_CAPACITY] =
  "NOD_MIDP_URL_SLOT=https://ais-pre-hialh247hbmjgaszzjcpb3-62660474388.europe-west3.run.app";

static BOOL FileExistsW(const WCHAR *path) {
  DWORD attr = GetFileAttributesW(path);
  return (attr != INVALID_FILE_ATTRIBUTES && !(attr & FILE_ATTRIBUTE_DIRECTORY));
}

static BOOL FindChromiumBrowserW(WCHAR *outPath, DWORD outCount) {
  const WCHAR *candidates[] = {
    L"%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe",
    L"%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe",
    L"%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe",
    L"%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe",
    L"%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe",
    L"%LocalAppData%\\Programs\\Microsoft\\Edge\\Application\\msedge.exe"
  };

  for (size_t i = 0; i < sizeof(candidates) / sizeof(candidates[0]); ++i) {
    WCHAR expanded[MAX_PATH * 2];
    DWORD len = ExpandEnvironmentStringsW(candidates[i], expanded, (DWORD)(sizeof(expanded) / sizeof(expanded[0])));
    if (len > 0 && len < (DWORD)(sizeof(expanded) / sizeof(expanded[0])) && FileExistsW(expanded)) {
      wcsncpy(outPath, expanded, outCount - 1);
      outPath[outCount - 1] = L'\0';
      return TRUE;
    }
  }
  return FALSE;
}

static BOOL CreateShortcutW(
  const WCHAR *shortcutPath,
  const WCHAR *targetPath,
  const WCHAR *arguments,
  const WCHAR *iconPath,
  const WCHAR *description
) {
  IShellLinkW *psl = NULL;
  IPersistFile *ppf = NULL;
  HRESULT hr = CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER, &IID_IShellLinkW, (void **)&psl);
  if (FAILED(hr) || !psl) {
    return FALSE;
  }

  psl->lpVtbl->SetPath(psl, targetPath);
  if (arguments && arguments[0]) {
    psl->lpVtbl->SetArguments(psl, arguments);
  }
  if (description && description[0]) {
    psl->lpVtbl->SetDescription(psl, description);
  }
  if (iconPath && iconPath[0]) {
    psl->lpVtbl->SetIconLocation(psl, iconPath, 0);
  }

  hr = psl->lpVtbl->QueryInterface(psl, &IID_IPersistFile, (void **)&ppf);
  if (SUCCEEDED(hr) && ppf) {
    hr = ppf->lpVtbl->Save(ppf, shortcutPath, TRUE);
    ppf->lpVtbl->Release(ppf);
  }

  psl->lpVtbl->Release(psl);
  return SUCCEEDED(hr);
}

static void ReadTargetUrlW(WCHAR *outUrl, DWORD outCount) {
  const char *marker = URL_MARKER;
  size_t markerLen = strlen(marker);
  const char *raw = EMBEDDED_URL_SLOT;
  const char *urlStart = "https://ais-pre-hialh247hbmjgaszzjcpb3-62660474388.europe-west3.run.app";

  if (strncmp(raw, marker, markerLen) == 0) {
    const char *candidate = raw + markerLen;
    if (strncmp(candidate, "https://", 8) == 0 || strncmp(candidate, "http://", 7) == 0) {
      urlStart = candidate;
    }
  }

  MultiByteToWideChar(CP_UTF8, 0, urlStart, -1, outUrl, (int)outCount);
  outUrl[outCount - 1] = L'\0';
}

int WINAPI wWinMain(HINSTANCE hInstance, HINSTANCE hPrevInstance, PWSTR pCmdLine, int nCmdShow) {
  (void)hInstance;
  (void)hPrevInstance;
  (void)pCmdLine;
  (void)nCmdShow;

  HRESULT comHr = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);

  WCHAR appUrl[1024];
  ReadTargetUrlW(appUrl, (DWORD)(sizeof(appUrl) / sizeof(appUrl[0])));

  WCHAR selfPath[MAX_PATH];
  GetModuleFileNameW(NULL, selfPath, MAX_PATH);

  WCHAR localAppData[MAX_PATH];
  WCHAR installDir[MAX_PATH];
  WCHAR installedExe[MAX_PATH];
  installedExe[0] = L'\0';

  if (SUCCEEDED(SHGetFolderPathW(NULL, CSIDL_LOCAL_APPDATA, NULL, SHGFP_TYPE_CURRENT, localAppData))) {
    _snwprintf(installDir, MAX_PATH, L"%ls\\NicholasODwyerMIDP", localAppData);
    installDir[MAX_PATH - 1] = L'\0';
    CreateDirectoryW(installDir, NULL);

    _snwprintf(installedExe, MAX_PATH, L"%ls\\Nicholas_ODwyer_MIDP.exe", installDir);
    installedExe[MAX_PATH - 1] = L'\0';

    if (_wcsicmp(selfPath, installedExe) != 0) {
      CopyFileW(selfPath, installedExe, FALSE);
    }
  }

  const WCHAR *iconSource = FileExistsW(installedExe) ? installedExe : selfPath;

  WCHAR browserExe[MAX_PATH * 2];
  BOOL hasBrowser = FindChromiumBrowserW(browserExe, (DWORD)(sizeof(browserExe) / sizeof(browserExe[0])));

  WCHAR appArgs[1280];
  _snwprintf(appArgs, 1280, L"--app=%ls --new-window", appUrl);
  appArgs[1279] = L'\0';

  const WCHAR *shortcutTarget = hasBrowser ? browserExe : (FileExistsW(installedExe) ? installedExe : selfPath);
  const WCHAR *shortcutArgs = hasBrowser ? appArgs : L"";
  const WCHAR *desc = L"Nicholas O'Dwyer Information Delivery Plan (MIDP/TIDP)";

  WCHAR desktopDir[MAX_PATH];
  BOOL createdDesktop = FALSE;
  if (SUCCEEDED(SHGetFolderPathW(NULL, CSIDL_DESKTOPDIRECTORY, NULL, SHGFP_TYPE_CURRENT, desktopDir))) {
    WCHAR lnkPath[MAX_PATH];
    _snwprintf(lnkPath, MAX_PATH, L"%ls\\Nicholas O'Dwyer MIDP.lnk", desktopDir);
    lnkPath[MAX_PATH - 1] = L'\0';
    createdDesktop = CreateShortcutW(lnkPath, shortcutTarget, shortcutArgs, iconSource, desc);
  }

  WCHAR programsDir[MAX_PATH];
  BOOL createdStartMenu = FALSE;
  if (SUCCEEDED(SHGetFolderPathW(NULL, CSIDL_PROGRAMS, NULL, SHGFP_TYPE_CURRENT, programsDir))) {
    WCHAR lnkPath[MAX_PATH];
    _snwprintf(lnkPath, MAX_PATH, L"%ls\\Nicholas O'Dwyer MIDP.lnk", programsDir);
    lnkPath[MAX_PATH - 1] = L'\0';
    createdStartMenu = CreateShortcutW(lnkPath, shortcutTarget, shortcutArgs, iconSource, desc);
  }

  BOOL isFirstInstallRun = (installedExe[0] != L'\0' && _wcsicmp(selfPath, installedExe) != 0);
  if (isFirstInstallRun && (createdDesktop || createdStartMenu)) {
    MessageBoxW(
      NULL,
      L"Nicholas O'Dwyer MIDP/TIDP Desktop App has been installed!\n\nDesktop and Start Menu shortcuts were created. Click OK to open the app.",
      L"Nicholas O'Dwyer MIDP/TIDP Setup",
      MB_OK | MB_ICONINFORMATION
    );
  }

  if (hasBrowser) {
    ShellExecuteW(NULL, L"open", browserExe, appArgs, NULL, SW_SHOWNORMAL);
  } else {
    ShellExecuteW(NULL, L"open", appUrl, NULL, NULL, SW_SHOWNORMAL);
  }

  if (SUCCEEDED(comHr)) {
    CoUninitialize();
  }
  return 0;
}
