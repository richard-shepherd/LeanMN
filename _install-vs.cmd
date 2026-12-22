cd /d "%~dp0"
call npm run package:vscode || goto :end
call code --install-extension "%~dp0vscode\dist\lean-mn.vsix" --force
:end
pause
