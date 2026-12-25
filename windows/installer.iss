#ifndef MyAppVersion
  #define MyAppVersion "1.0.0"
#endif

[Setup]
AppId={{8E3C6B41-9A2B-4E11-8B7C-3F2A1D9E7C01}
AppName=Odoo SOA & Summary Dashboard
AppVersion={#MyAppVersion}
AppPublisher=Obaid Gases LLC
DefaultDirName={localappdata}\Programs\OdooSOA
DefaultGroupName=Odoo SOA Dashboard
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

[Icons]
Name: "{group}\Odoo SOA Dashboard"; Filename: "{app}\OdooSOA.exe"
Name: "{autodesktop}\Odoo SOA Dashboard"; Filename: "{app}\OdooSOA.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\OdooSOA.exe"; Description: "Launch Odoo SOA Dashboard"; Flags: nowait postinstall skipifsilent
