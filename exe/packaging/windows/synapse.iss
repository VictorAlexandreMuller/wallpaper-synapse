; SYNAPSE — Windows installer (Inno Setup 6.4 or newer).
;
; Build (from the repository root):
;   powershell -ExecutionPolicy Bypass -File exe\packaging\windows\build-installer.ps1
; Output:
;   SYNAPSE_Setup.exe at the repository root (committed; also attached to GitHub Releases)
;
; Installs the self-contained exe\publish\SynapseWallpaper.exe (the .NET runtime and the web build are
; inside it) per user, without administrator rights, in %LOCALAPPDATA%\Programs\SYNAPSE. The only
; external dependency, the Microsoft Edge WebView2 Runtime, ships with Windows 11 and updated Windows 10;
; when it is missing, the bundled Microsoft bootstrapper installs it (this one step needs internet).
; Updates install over the previous version and never touch the user's settings (%APPDATA%\SYNAPSE).

#ifndef AppVersion
  #define VersionHandle FileOpen(AddBackslash(SourcePath) + "..\..\VERSION")
  #define AppVersion Trim(FileRead(VersionHandle))
  #expr FileClose(VersionHandle)
#endif

#define AppName "SYNAPSE"
#define AppExe "SynapseWallpaper.exe"
; Fixed forever: identifies the product for upgrades and the uninstall entry.
#define AppGuid "3F6C2B9E-8A41-4C7D-9E25-6B1D0F4A7C53"
; Must match exe\src\SynapseWallpaper (Program.cs, ControlWindow.cs, AutoStart.cs).
#define AppMutex "Local\SYNAPSE.Desktop.Wallpaper"
#define ControlWindowTitle "SYNAPSE.Desktop.Control"
#define CommandMessage "SYNAPSE.Desktop.Command"
#define RunValue "SYNAPSE Wallpaper"

[Setup]
AppId={{{#AppGuid}}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=SYNAPSE
AppComments=Wallpaper 3D procedural em tempo real atrás dos ícones da área de trabalho
AppCopyright=SYNAPSE project
VersionInfoVersion={#AppVersion}.0
VersionInfoProductName={#AppName}
VersionInfoProductVersion={#AppVersion}
VersionInfoDescription=Instalador do SYNAPSE
VersionInfoCompany=SYNAPSE

; Per user, no UAC prompt. "/ALLUSERS" on the command line still allows a machine-wide install.
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=commandline
DefaultDirName={autopf}\{#AppName}
DisableProgramGroupPage=yes
DisableDirPage=auto
DisableWelcomePage=no
UsePreviousAppDir=yes
UsePreviousTasks=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
; Windows 10 1809 or newer (WebView2 requirement)
MinVersion=10.0.17763

OutputDir=..\..\..
OutputBaseFilename=SYNAPSE_Setup
SetupIconFile=..\..\assets\synapse.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
WizardStyle=modern
WizardImageFile=art\wizard-100.bmp,art\wizard-125.bmp,art\wizard-150.bmp,art\wizard-175.bmp,art\wizard-200.bmp,art\wizard-250.bmp
WizardSmallImageFile=art\small-100.bmp,art\small-125.bmp,art\small-150.bmp,art\small-175.bmp,art\small-200.bmp,art\small-250.bmp
ShowLanguageDialog=no
Compression=lzma2/max
SolidCompression=yes
; One installer at a time; the running app is closed by the [Code] below (its own IPC), not by the
; Restart Manager.
SetupMutex=SYNAPSE.Setup,Global\SYNAPSE.Setup
CloseApplications=no
RestartApplications=no
ChangesEnvironment=no
ChangesAssociations=no

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Messages]
brazilianportuguese.WelcomeLabel2=Isto vai instalar o [name/ver] no seu computador.%n%nO SYNAPSE é um wallpaper 3D animado em tempo real que roda atrás dos ícones da área de trabalho. Não é preciso instalar mais nada nem fazer nenhuma configuração técnica.
english.WelcomeLabel2=This will install [name/ver] on your computer.%n%nSYNAPSE is a real-time animated 3D wallpaper that runs behind your desktop icons. Nothing else needs to be installed or configured.
brazilianportuguese.FinishedLabel=O SYNAPSE foi instalado. Ele fica no ícone da bandeja (perto do relógio): clique nele para abrir as configurações.
english.FinishedLabel=SYNAPSE has been installed. It lives in the tray icon (next to the clock): click it to open the settings.

[CustomMessages]
brazilianportuguese.OptionsGroup=Opções:
brazilianportuguese.AutoStartTask=Iniciar o SYNAPSE automaticamente com o Windows
brazilianportuguese.DesktopIconTask=Criar atalho na área de trabalho
brazilianportuguese.LaunchTask=Executar o SYNAPSE agora
brazilianportuguese.ClosingApp=Fechando o SYNAPSE em execução...
brazilianportuguese.CloseFailed=O SYNAPSE ainda está em execução. Feche-o pelo ícone na bandeja (Sair) e tente novamente.
brazilianportuguese.InstallingWebView2=Instalando o Microsoft Edge WebView2 Runtime (necessário para desenhar o wallpaper)...
brazilianportuguese.WebView2Failed=Não foi possível instalar o Microsoft Edge WebView2 Runtime agora (é preciso estar conectado à internet nesta etapa).%n%nO SYNAPSE foi instalado e, ao ser aberto, mostrará como obter o componente.
brazilianportuguese.RemoveSettings=Deseja remover também as suas configurações pessoais do SYNAPSE?%n%nEscolha "Não" para mantê-las (por exemplo, se for reinstalar).
english.OptionsGroup=Options:
english.AutoStartTask=Start SYNAPSE automatically with Windows
english.DesktopIconTask=Create a desktop shortcut
english.LaunchTask=Run SYNAPSE now
english.ClosingApp=Closing the running SYNAPSE...
english.CloseFailed=SYNAPSE is still running. Close it from its tray icon (Exit) and try again.
english.InstallingWebView2=Installing the Microsoft Edge WebView2 Runtime (needed to draw the wallpaper)...
english.WebView2Failed=The Microsoft Edge WebView2 Runtime could not be installed now (this step needs an internet connection).%n%nSYNAPSE has been installed and, when opened, will show how to get the component.
english.RemoveSettings=Do you also want to remove your personal SYNAPSE settings?%n%nChoose "No" to keep them (for example, if you are reinstalling).

[Tasks]
Name: "autostart"; Description: "{cm:AutoStartTask}"; GroupDescription: "{cm:OptionsGroup}"
Name: "desktopicon"; Description: "{cm:DesktopIconTask}"; GroupDescription: "{cm:OptionsGroup}"; Flags: unchecked

[Files]
Source: "..\..\publish\{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\..\THIRD_PARTY_LICENSES.md"; DestDir: "{app}"; Flags: ignoreversion
; Only extracted (to a temporary folder) when the WebView2 Runtime is missing.
Source: "..\.cache\MicrosoftEdgeWebview2Setup.exe"; Flags: dontcopy

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; Comment: "Wallpaper 3D SYNAPSE (abre as configurações quando já está em execução)"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Comment: "Wallpaper 3D SYNAPSE"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "{cm:LaunchTask}"; Flags: nowait postinstall skipifsilent

[Code]
const
  RunKey = 'Software\Microsoft\Windows\CurrentVersion\Run';
  ApprovedKey = 'Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run';
  UninstallKey = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{{#AppGuid}}_is1';
  WebView2Client = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  IpcExit = 2; { IpcCommand.Exit in ControlWindow.cs: same effect as "SynapseWallpaper.exe --exit" }

var
  IsUpgrade: Boolean;
  AutoStartWasOn: Boolean;
  TasksPageSynced: Boolean;
  { /TASKS or /MERGETASKS on the command line: those options win over the current state }
  ExplicitTasks: Boolean;
  { silent update without them: keep the options exactly as the user left them }
  KeepUserOptions: Boolean;
  DesktopIconExisted: Boolean;

function RegisterWindowMessage(lpString: String): Integer;
  external 'RegisterWindowMessageW@user32.dll stdcall';

function SynapseRunning(): Boolean;
begin
  Result := CheckForMutexes('{#AppMutex}');
end;

{ Asks the running SYNAPSE (if any) to exit through its own IPC and waits up to 15 s. }
function StopSynapse(): Boolean;
var
  Wnd: HWND;
  I: Integer;
begin
  Result := True;
  if not SynapseRunning() then Exit;
  Log('SYNAPSE is running: asking it to exit');
  Wnd := FindWindowByWindowName('{#ControlWindowTitle}');
  if Wnd <> 0 then
    PostMessage(Wnd, RegisterWindowMessage('{#CommandMessage}'), IpcExit, 0);
  for I := 1 to 60 do
  begin
    if not SynapseRunning() then
    begin
      Sleep(800); { the mutex is released just before the process ends: let it unlock the exe }
      Log('SYNAPSE exited');
      Exit;
    end;
    Sleep(250);
  end;
  Result := not SynapseRunning();
end;

function AutoStartRegistered(): Boolean;
var
  V: String;
begin
  Result := RegQueryStringValue(HKCU, RunKey, '{#RunValue}', V) and (V <> '');
end;

{ Task Manager > Startup apps can disable the entry without removing it. }
function AutoStartDisabledInTaskManager(): Boolean;
var
  B: AnsiString;
begin
  Result := RegQueryBinaryValue(HKCU, ApprovedKey, '{#RunValue}', B) and (Length(B) > 0) and ((Ord(B[1]) and 1) = 1);
end;

function ValidVersion(const V: String): Boolean;
begin
  Result := (V <> '') and (V <> '0.0.0.0');
end;

function WebView2Installed(): Boolean;
var
  V: String;
begin
  Result := False;
  if RegQueryStringValue(HKLM32, 'SOFTWARE\' + WebView2Client, 'pv', V) and ValidVersion(V) then Result := True
  else if RegQueryStringValue(HKLM64, 'SOFTWARE\' + WebView2Client, 'pv', V) and ValidVersion(V) then Result := True
  else if RegQueryStringValue(HKCU, 'Software\' + WebView2Client, 'pv', V) and ValidVersion(V) then Result := True;
end;

procedure InstallWebView2IfMissing();
var
  Code: Integer;
begin
  if WebView2Installed() then
  begin
    Log('WebView2 Runtime present');
    Exit;
  end;
  Log('WebView2 Runtime missing: running the Microsoft bootstrapper');
  WizardForm.StatusLabel.Caption := CustomMessage('InstallingWebView2');
  ExtractTemporaryFile('MicrosoftEdgeWebview2Setup.exe');
  { not elevated -> per-user runtime install, no UAC prompt }
  if not Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/silent /install', '', SW_HIDE, ewWaitUntilTerminated, Code) then
    Code := -1;
  Log(Format('WebView2 bootstrapper exit code %d', [Code]));
  if not WebView2Installed() and not WizardSilent() then
    MsgBox(CustomMessage('WebView2Failed'), mbInformation, MB_OK);
end;

procedure ApplyAutoStart();
var
  Cmd: String;
begin
  { exactly what the app itself writes (AutoStart.cs), so it never "repairs" the entry }
  Cmd := '"' + ExpandConstant('{app}\{#AppExe}') + '" --autostart';
  if KeepUserOptions then
  begin
    { silent update: keep the user's own choice, only refresh the path }
    if AutoStartRegistered() then RegWriteStringValue(HKCU, RunKey, '{#RunValue}', Cmd);
    Exit;
  end;
  if WizardIsTaskSelected('autostart') then
  begin
    RegWriteStringValue(HKCU, RunKey, '{#RunValue}', Cmd);
    if RegValueExists(HKCU, ApprovedKey, '{#RunValue}') then RegDeleteValue(HKCU, ApprovedKey, '{#RunValue}');
    Log('autostart enabled: ' + Cmd);
  end
  else
  begin
    if RegValueExists(HKCU, RunKey, '{#RunValue}') then RegDeleteValue(HKCU, RunKey, '{#RunValue}');
    Log('autostart disabled');
  end;
end;

function InitializeSetup(): Boolean;
begin
  IsUpgrade := RegKeyExists(HKCU, UninstallKey) or RegKeyExists(HKLM, UninstallKey);
  AutoStartWasOn := AutoStartRegistered() and not AutoStartDisabledInTaskManager();
  DesktopIconExisted := FileExists(ExpandConstant('{autodesktop}\{#AppName}.lnk'));
  ExplicitTasks := (Pos('/TASKS=', Uppercase(GetCmdTail())) > 0) or (Pos('/MERGETASKS=', Uppercase(GetCmdTail())) > 0);
  KeepUserOptions := WizardSilent() and IsUpgrade and not ExplicitTasks;
  Result := True;
end;

{ On an update the options show the current state (the user may have changed them in the app since). }
procedure CurPageChanged(CurPageID: Integer);
begin
  { (also called in silent mode, where it must not override /TASKS or /MERGETASKS) }
  if (CurPageID = wpSelectTasks) and IsUpgrade and not ExplicitTasks and not TasksPageSynced then
  begin
    TasksPageSynced := True;
    if AutoStartWasOn then WizardSelectTasks('autostart') else WizardSelectTasks('!autostart');
    if FileExists(ExpandConstant('{autodesktop}\{#AppName}.lnk')) then WizardSelectTasks('desktopicon') else WizardSelectTasks('!desktopicon');
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if SynapseRunning() then
  begin
    WizardForm.PreparingLabel.Caption := CustomMessage('ClosingApp');
    if not StopSynapse() then Result := CustomMessage('CloseFailed');
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    InstallWebView2IfMissing();
    ApplyAutoStart();
    if KeepUserOptions then
    begin
      if not DesktopIconExisted then DeleteFile(ExpandConstant('{autodesktop}\{#AppName}.lnk'));
    end
    else if not WizardIsTaskSelected('desktopicon') then
      DeleteFile(ExpandConstant('{autodesktop}\{#AppName}.lnk'));
  end;
end;

function InitializeUninstall(): Boolean;
begin
  Result := StopSynapse();
  if not Result and not UninstallSilent() then
    MsgBox(CustomMessage('CloseFailed'), mbError, MB_OK);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
  begin
    { the entry may have been created later from the app's own settings }
    if RegValueExists(HKCU, RunKey, '{#RunValue}') then RegDeleteValue(HKCU, RunKey, '{#RunValue}');
    if RegValueExists(HKCU, ApprovedKey, '{#RunValue}') then RegDeleteValue(HKCU, ApprovedKey, '{#RunValue}');
  end;
  if CurUninstallStep = usPostUninstall then
  begin
    { logs and the WebView2 cache are not user data }
    DelTree(ExpandConstant('{localappdata}\SYNAPSE'), True, True, True);
    if DirExists(ExpandConstant('{userappdata}\SYNAPSE')) and not UninstallSilent() then
      if MsgBox(CustomMessage('RemoveSettings'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
        DelTree(ExpandConstant('{userappdata}\SYNAPSE'), True, True, True);
  end;
end;
