#define MyAppName "PANO PRO"
#ifndef AppVersion
  #define AppVersion "2.10.0"
#endif
#define MyAppPublisher "Inline Group Inc."
#define MyAppURL "https://inlinegroupinc.ca"
#define MyAppExeName "PANO-PRO.exe"
#define MyAppAssocName MyAppName + " Application"

[Setup]
AppId={{BF6A4B61-1A6F-4B71-BA96-E76D4B4197F8}
AppName={#MyAppName}
AppVersion={#AppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
LicenseFile=
CloseApplications=yes
OutputDir=..\dist\installer
OutputBaseFilename=PANO-PRO-Setup-{#AppVersion}
SetupIconFile=..\pano_namer\assets\pano_pro.ico
Compression=lzma/fast
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
UninstallDisplayIcon={app}\{#MyAppExeName}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional icons:"; Flags: unchecked

[Files]
Source: "..\dist\PANO-PRO\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; AppUserModelID: "InlineGroup.PanoPro"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; AppUserModelID: "InlineGroup.PanoPro"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Launch {#MyAppName}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: files; Name: "{app}\legacy-checkout.txt"

[Code]
var
  LegacyCheckout: String;

procedure ConsiderCheckout(Dir: String);
begin
  if (LegacyCheckout = '') and (Dir <> '') and
     FileExists(AddBackslash(Dir) + '.pano_namer_data\pano_namer.db') then
    LegacyCheckout := Dir;
end;

procedure CurStepChanged(Step: TSetupStep);
var
  Shell, Shortcut: Variant;
  Dir, Link: String;
  Lines: TArrayOfString;
  I: Integer;
begin
  if Step = ssInstall then begin
    { The development installer's Start menu shortcut points at the checkout. }
    Link := ExpandConstant('{userprograms}\PANO PRO.lnk');
    if FileExists(Link) then begin
      try
        Shell := CreateOleObject('WScript.Shell');
        Shortcut := Shell.CreateShortcut(Link);
        ConsiderCheckout(Shortcut.WorkingDirectory);
      except
        Log('Could not read the development shortcut.');
      end;
    end;
    ConsiderCheckout(GetCurrentDir);
    Dir := ExpandConstant('{src}');
    for I := 0 to 2 do begin
      ConsiderCheckout(Dir);
      Dir := ExtractFileDir(Dir);
    end;
  end;
  if (Step = ssPostInstall) and (LegacyCheckout <> '') then begin
    SetArrayLength(Lines, 1);
    Lines[0] := LegacyCheckout;
    SaveStringsToUTF8File(ExpandConstant('{app}\legacy-checkout.txt'), Lines, False);
  end;
end;
