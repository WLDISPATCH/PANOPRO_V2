# -*- mode: python ; coding: utf-8 -*-

from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_submodules


project_root = Path(SPECPATH).resolve()
from pano_namer import __version__
from PyInstaller.utils.win32.versioninfo import (
    FixedFileInfo, StringFileInfo, StringStruct, StringTable, VarFileInfo, VarStruct, VSVersionInfo,
)

numbers = tuple(map(int, __version__.split("."))) + (0,)
version_info = VSVersionInfo(
    ffi=FixedFileInfo(filevers=numbers, prodvers=numbers, fileType=1),
    kids=[StringFileInfo([StringTable("040904b0", [
        StringStruct("CompanyName", "Inline Group Inc."), StringStruct("ProductName", "PANO PRO"),
        StringStruct("FileDescription", "PANO PRO"), StringStruct("FileVersion", __version__),
        StringStruct("ProductVersion", __version__),
    ])]), VarFileInfo([VarStruct("Translation", [1033, 1200])])],
)
block_cipher = None

datas = collect_data_files("pano_namer", includes=["static/*", "static/**/*", "assets/*"])
datas += collect_data_files("sqladmin")
hiddenimports = (
    ["sqladmin", "sqlalchemy.orm", "wtforms", "passlib.context", "passlib.handlers.bcrypt"]
    +
    collect_submodules("uvicorn")
    + collect_submodules("uvicorn.loops")
    + collect_submodules("uvicorn.protocols")
)


a = Analysis(
    ["pano_namer/desktop.py"],
    pathex=[str(project_root)],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)
pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="PANO-PRO",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    version=version_info,
    icon=str(project_root / "pano_namer/assets/pano_pro.ico"),
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name="PANO-PRO",
)
