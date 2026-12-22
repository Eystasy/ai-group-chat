@echo off
chcp 936 >nul
cd /d "%~dp0"
title AI群聊 一键打包

where node >nul 2>nul || (echo 未找到 Node.js，请先到 https://nodejs.org 安装 LTS 版本 & goto fail)
where pnpm >nul 2>nul || call npm install -g pnpm || goto fail

rem 国内镜像，加快 Electron 下载
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
rem 不做代码签名
set CSC_IDENTITY_AUTO_DISCOVERY=false

echo [1/3] 安装依赖...
call pnpm install || goto fail
echo [2/3] 编译源码...
call pnpm build || goto fail
echo [3/3] 生成安装包...
call pnpm dlx electron-builder@26 --win --publish never || goto fail

echo.
echo 打包完成，安装包在 dist 文件夹里。
start "" "%~dp0dist"
pause
exit /b 0

:fail
echo.
echo 打包失败，请把上面的报错信息复制下来。
pause
exit /b 1
