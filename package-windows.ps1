$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
npm.cmd run build
if ($LASTEXITCODE) {throw 'Frontend failed'}
$env:PYTHONPATH="$pwd\build\tools"
.venv\Scripts\python.exe -m PyInstaller --noconfirm --windowed --name GammaLab --distpath build/output --specpath build --workpath build/temp --add-data "$pwd\dist;dist" --add-data "$pwd\index.html;." --log-level WARN --collect-all neo_api_client --copy-metadata kotakneoapi --hidden-import anyio._backends._asyncio desktop.py
if ($LASTEXITCODE) {throw 'Bundling failed'}
Remove-Item build/check.txt -ErrorAction SilentlyContinue
$p=Start-Process build/output/GammaLab/GammaLab.exe -ArgumentList '--check' -WorkingDirectory "$pwd\build" -Wait -WindowStyle Hidden -PassThru
if ($p.ExitCode -or (Get-Content build/check.txt -First 1) -ne 'OK') {throw 'Smoke test failed'}
Remove-Item build/payload.zip -ErrorAction SilentlyContinue
[IO.Compression.ZipFile]::CreateFromDirectory("$pwd\build\output\GammaLab","$pwd\build\payload.zip")
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /resource:build\payload.zip,payload /out:GammaLabSetup.exe Setup.cs
if ($LASTEXITCODE) {throw 'Installer compilation failed'}
$p=Start-Process .\GammaLabSetup.exe -ArgumentList '--verify' -PassThru -Wait -WindowStyle Hidden
if ($p.ExitCode) {throw 'Installer extraction failed'}
(Get-FileHash GammaLabSetup.exe).Hash
