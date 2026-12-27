@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
if not exist "tools\import-pack.mjs" (
 echo Place this file next to package.json in the Activity project.
 goto failed
)
if not exist "node_modules\sharp" (
 echo Run npm ci in the Activity project first.
 goto failed
)
if not "%~1"=="" (
 node tools/import-pack.mjs "%~f1"
) else (
 powershell.exe -NoProfile -STA -Command "Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.OpenFileDialog; $d.Title='Select a Stuck On Me pack.json'; $d.Filter='Card pack |pack.json'; $p='D:\stram\steamapps\workshop\content\5589670'; if(Test-Path -LiteralPath $p){$d.InitialDirectory=$p}; if($d.ShowDialog() -ne 'OK'){exit 2}; & node tools/import-pack.mjs $d.FileName; exit $LASTEXITCODE"
)
if errorlevel 2 goto cancelled
if errorlevel 1 goto failed
echo Check server/custom.json and public/cards in GitHub Desktop.
popd
pause
exit /b 0
:failed
popd
pause
exit /b 1
:cancelled
popd
exit /b 2
