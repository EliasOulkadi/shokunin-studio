"""Download the pinned Studio bundle and install it for this user. Python 3.11+."""
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.request import urlopen


# Updated by python3 install.py --release.
BASE = "https://raw.githubusercontent.com/EliasOulkadi/shokunin-studio/main"
BUNDLE = "dist/Shokunin-Studio-0.4.0.pyz"
DIGEST = "3471d122622a4bdbebb5531886c1c491736c3056dc1539be417f02d00a7e7f68"


def main(args):
    if sys.version_info < (3, 11):
        sys.exit("Shokunin Studio necesita Python 3.11 o posterior.")
    print("Descargando Shokunin Studio...", flush=True)
    try:
        if "--private" in args:
            args = [arg for arg in args if arg != "--private"]
            route = f"repos/EliasOulkadi/shokunin-studio/contents/{BUNDLE}?ref=main"
            data = subprocess.check_output(
                ["gh", "api", "--hostname", "github.com", "-H", "Accept: application/vnd.github.raw+json", route],
                timeout=60, stdin=subprocess.DEVNULL)
        else:
            with urlopen(f"{BASE}/{BUNDLE}", timeout=30) as response:
                data = response.read(8 * 1024 * 1024)
        if hashlib.sha256(data).hexdigest() != DIGEST:
            sys.exit("El paquete no coincide con la version esperada. No se ha instalado.")
        with tempfile.TemporaryDirectory(prefix="shokunin-studio-") as directory:
            path = Path(directory) / "Shokunin-Studio.pyz"
            path.write_bytes(data)
            return subprocess.call([sys.executable, "-I", str(path), *args])
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        sys.exit("No se pudo descargar Studio. Revisa gh auth status y tu acceso al repositorio.")
    except OSError as error:
        sys.exit(f"No se pudo instalar Shokunin Studio. {error}")
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
