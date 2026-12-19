"""Shokunin Studio · single-file, per-user installer and launcher."""
import argparse
import os
from pathlib import Path
import sys
import tempfile
import webbrowser
import zipfile

VERSION = "0.5.0"
MARKER = b"#!/usr/bin/env python3\n"
WINDOWS = os.name == "nt"
APP = "Shokunin-Studio.html"


def locations():
    home = Path.home()
    if WINDOWS:
        directory = Path(os.environ.get("LOCALAPPDATA", home / "AppData" / "Local")) / "Shokunin Studio"
        return directory / "shokunin-studio.pyz", directory
    data = Path(os.environ.get("XDG_DATA_HOME") or home / ".local/share")
    if not data.is_absolute():
        data = home / ".local/share"
    return home / ".local/bin/shokunin-studio", data / "shokunin-studio"


def is_studio(content):
    import io
    if not content.startswith(MARKER):
        return False
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            return {APP, "serve.py", "bridge.py", "__main__.py"}.issubset(archive.namelist())
    except zipfile.BadZipFile:
        return False


def write_owned(target, content, owns, executable=False):
    """Update only Studio files, using an adjacent temporary file."""
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.is_symlink() or (target.exists() and not target.is_file()):
        raise FileExistsError(f"Se conserva la ruta existente {target}.")
    if target.exists():
        previous = target.read_bytes()
        if previous == content:
            if executable and not WINDOWS and not os.access(target, os.X_OK):
                target.chmod(0o700)
            return False
        if not owns(previous):
            raise FileExistsError(f"Ya existe otro archivo en {target}. Se ha conservado.")
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as handle:
        temp = Path(handle.name)
        try:
            handle.write(content)
        except BaseException:
            handle.close()
            temp.unlink(missing_ok=True)
            raise
    try:
        if executable and not WINDOWS:
            temp.chmod(0o700)
        os.replace(temp, target)
    finally:
        temp.unlink(missing_ok=True)
    return True


def install(source, target):
    if source != target:
        content = source.read_bytes()
        if not is_studio(content):
            raise ValueError("El archivo de instalación está dañado.")
        changed = write_owned(target, content, is_studio, executable=True)
        print(f"Shokunin Studio {VERSION} · {'Instalado' if changed else 'Ya instalado'} en {target}", flush=True)
    if WINDOWS:
        menu = Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming"))
        shortcut = menu / "Microsoft/Windows/Start Menu/Programs/Shokunin Studio.cmd"
        marker = b"@rem Shokunin Studio launcher\r\n"
        command = b'"%LOCALAPPDATA%\\Shokunin Studio\\shokunin-studio.pyz" %*\r\n'
        cmd = (marker + b"@echo off\r\nwhere py >nul 2>nul\r\nif errorlevel 1 goto python\r\n"
               + b"py -3 " + command + b"exit /b %errorlevel%\r\n:python\r\npython " + command)
        write_owned(shortcut, cmd, lambda old: old.startswith(marker))
        print("Para volver a abrirlo, busca Shokunin Studio en Inicio.")
    elif source != target:
        in_path = str(target.parent) in os.environ.get("PATH", "").split(os.pathsep)
        print("Para volver a abrirlo, ejecuta", "shokunin-studio" if in_path else '~/.local/bin/shokunin-studio')


def offline(data, html, no_browser):
    target = data / APP
    write_owned(target, html, lambda old: b"<title>Shokunin Studio" in old)
    print(f"Modo sin conexión · {target}\nLos proyectos de este modo se guardan por separado.", flush=True)
    if not no_browser and not webbrowser.open(target.as_uri()):
        print("Abre el archivo anterior en tu navegador.")


def main():
    if sys.version_info < (3, 11):
        sys.exit("Shokunin Studio necesita Python 3.11 o posterior.")
    parser = argparse.ArgumentParser(prog="shokunin-studio", description="Instala y abre Shokunin Studio.")
    parser.add_argument("--version", action="version", version=f"Shokunin Studio {VERSION}")
    parser.add_argument("--install-only", action="store_true", help="Instala sin abrir el navegador ni el servidor.")
    parser.add_argument("--offline", action="store_true", help="Usa solo el archivo local, sin integraciones.")
    parser.add_argument("--no-browser", action="store_true", help="No abras el navegador automáticamente.")
    parser.add_argument("--port", type=int, default=8765, help="Puerto local del servicio, 8765 por defecto.")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("Elige un puerto entre 1 y 65535.")
    source = Path(sys.argv[0]).resolve()
    target, data = locations()
    try:
        with zipfile.ZipFile(source) as bundle:
            html = bundle.read(APP)
        install(source, target)
        if args.install_only:
            return
        if not args.offline:
            from serve import run
            try:
                run(args.port, args.no_browser, html)
                return
            except PermissionError:
                print("El sistema no permite abrir el puerto local. Se usará el modo sin conexión.")
        offline(data, html, args.no_browser)
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        sys.exit(f"Shokunin Studio · {error}")


if __name__ == "__main__":
    main()
