#ifndef MyAppVersion
  #define MyAppVersion "1.0.0"
#endif

[Setup]
AppId={{8E3C6B41-9A2B-4E11-8B7C-3F2A1D9E7C01}
AppName=Odoo Ops Suite
AppVersion={#MyAppVersion}
AppPublisher=Obaid Gases LLC
DefaultDirName={localappdata}\Programs\OdooSOA
DefaultGroupName=Odoo Ops Suite
SetupIconFile=app.ico
UninstallDisplayIcon={app}\OdooSOA.exe
OutputDir=..\release-assets
OutputBaseFilename=OdooSOA-Setup-v{#MyAppVersion}
Compression=lzma2/fast
SolidCompression=no
WizardStyle=modern
PrivilegesRequired=lowest

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\dist\OdooSOA\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "app.ico"; DestDir: "{app}"; Flags: ignoreversion

[InstallDelete]
; Replace the Next.js UI cleanly so no files from an older build linger.
Type: filesandordirs; Name: "{app}\ui"
Type: files; Name: "{group}\Odoo SOA Dashboard.lnk"
Type: files; Name: "{autodesktop}\Odoo SOA Dashboard.lnk"

[Icons]
Name: "{group}\Odoo Ops Suite"; Filename: "{app}\OdooSOA.exe"; IconFilename: "{app}\app.ico"
Name: "{autodesktop}\Odoo Ops Suite"; Filename: "{app}\OdooSOA.exe"; IconFilename: "{app}\app.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\OdooSOA.exe"; Description: "Launch Odoo Ops Suite"; Flags: nowait postinstall skipifsilent

[Code]
// Stop UI servers (node.exe) still running from this install before files are replaced.
// An old node.exe left running keeps serving the previous version's UI after an update.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
  AppDir: String;
begin
  AppDir := ExpandConstant('{app}');
  StringChangeEx(AppDir, '''', '''''', True);
  Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -ExecutionPolicy Bypass -Command "Get-Process node -ErrorAction SilentlyContinue | ' +
    'Where-Object { $_.Path -and $_.Path.StartsWith(''' + AppDir + ''', ''OrdinalIgnoreCase'') } | ' +
    'Stop-Process -Force -ErrorAction SilentlyContinue"',
    '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Result := '';
end;
