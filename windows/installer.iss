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
Type: files; Name: "{group}\Odoo SOA Dashboard.lnk"
Type: files; Name: "{autodesktop}\Odoo SOA Dashboard.lnk"

[Icons]
Name: "{group}\Odoo Ops Suite"; Filename: "{app}\OdooSOA.exe"; IconFilename: "{app}\app.ico"
Name: "{autodesktop}\Odoo Ops Suite"; Filename: "{app}\OdooSOA.exe"; IconFilename: "{app}\app.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\OdooSOA.exe"; Description: "Launch Odoo Ops Suite"; Flags: nowait postinstall skipifsilent
