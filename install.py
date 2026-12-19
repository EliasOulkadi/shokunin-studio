"""Build the portable Studio installer and run it, without pip or a network."""
import hashlib
import io
import re
import os
from pathlib import Path
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent
SHEBANG = b"#!/usr/bin/env python3\n"


def package():
    stream = io.BytesIO()
    stream.write(SHEBANG)
    files = {"__main__.py": "studio/launcher.py", "serve.py": "studio/serve.py",
             "bridge.py": "studio/bridge.py", "vault.py": "studio/vault.py", "cloud.py": "studio/cloud.py", "Shokunin-Studio.html": "studio/Shokunin-Studio.html",
             "LICENSE": "LICENSE"}
    with zipfile.ZipFile(stream, "w") as archive:
        for name, source in files.items():
            entry = zipfile.ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, (ROOT / source).read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
    return stream.getvalue()


def release():
    """Stage versioned files for the one-line command. Never publish from this script."""
    source = (ROOT / "studio/launcher.py").read_text(encoding="utf-8")
    version = re.search(r'^VERSION = "([0-9]+[.][0-9]+[.][0-9]+)"$', source, re.M)[1]
    result = package()
    dest = ROOT / "dist" / f"Shokunin-Studio-{version}.pyz"
    if dest.exists() and dest.read_bytes() != result:
        sys.exit("This release already exists with different bytes. Bump VERSION first.")
    dest.parent.mkdir(exist_ok=True)
    dest.write_bytes(result)
    digest = hashlib.sha256(result).hexdigest()
    bootstrap = ROOT / "get.py"
    script = bootstrap.read_text(encoding="ascii")
    for key, value in (("BUNDLE", dest.relative_to(ROOT).as_posix()), ("DIGEST", digest)):
        script, count = re.subn(rf'^{key} = ".*"$', f'{key} = "{value}"', script, flags=re.M)
        if count != 1:
            sys.exit("Unexpected bootstrap layout.")
    bootstrap.write_text(script, encoding="ascii", newline="\n")
    print(dest, digest)


if __name__ == "__main__":
    if sys.version_info < (3, 11):
        sys.exit("Shokunin Studio necesita Python 3.11 o posterior.")
    if sys.argv[1:] == ["--release"]:
        release()
    elif sys.argv[1:] == ["--build"]:
        output = ROOT / "out" / "Shokunin-Studio.pyz"
        output.parent.mkdir(exist_ok=True)
        output.write_bytes(package())
        print(output)
    else:
        import subprocess
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "Shokunin-Studio.pyz"
            path.write_bytes(package())
            try:
                sys.exit(subprocess.call([sys.executable, str(path), *sys.argv[1:]]))
            except KeyboardInterrupt:
                pass
