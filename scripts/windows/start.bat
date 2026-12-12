@echo off
rem Runs from the project root, two levels above this script (scripts\windows\).
cd /d "%~dp0..\.."
start "" http://localhost:4321
node server.js
