"""Build the portable app and optionally stage a GitHub Pages update in a separate folder."""
import argparse
import base64
import difflib
import hashlib
import json
import io
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
MIGRATION = ROOT.parent / "supabase/migrations/202612190001_studio_snapshots.sql"
SCRIPTS = ("engine", "icons", "sample", "terrain", "projects", "archive", "chat", "views", "task", "art-layout", "graph", "models", "memory", "cloud", "sessions", "journey", "actions")


def read(path):
    return path.read_text(encoding="utf-8")


def encoded(data):
    return base64.b64encode(data).decode("ascii")


def source_zip():
    # Keep the corresponding source available even when only the offline HTML is shared.
    result = io.BytesIO()
    sources = [SRC / (name + '.js') for name in SCRIPTS]
    sources += [SRC / name for name in ('base.css', 'studio.css', 'index.html', 'seal.svg',
                                         'ARTEX-LICENSE.txt', 'Shokunin-LICENSE.txt')]
    sources += list((SRC / 'fonts').glob('*.woff2')) + list((SRC / 'fonts').glob('*LICENSE.txt'))
    sources += list(ROOT.glob('*.py')) + [MIGRATION, ROOT.parent / 'install.py', ROOT.parent / 'LICENSE',
                                         ROOT.parent / 'NOTICE.md', ROOT / 'site/section.html']
    with zipfile.ZipFile(result, 'w') as archive:
        for path in sorted(sources):
            entry = zipfile.ZipInfo(path.relative_to(ROOT.parent).as_posix())
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
    return result.getvalue()


def build(preview=False):
    script = "\n".join(read(SRC / (name + ".js")) for name in SCRIPTS)
    logo = "data:image/svg+xml;base64," + encoded((SRC / "seal.svg").read_bytes())
    script = script.replace("seal.svg", logo)
    script = script.replace("'STUDIO_MIGRATION_HERE'", json.dumps(read(MIGRATION)))
    script = script.replace("STUDIO_SOURCE_HERE", encoded(source_zip()))
    digest = encoded(hashlib.sha256(script.encode()).digest())
    css = read(SRC / "base.css") + "\n" + read(SRC / "studio.css")
    for path in (SRC / "fonts").glob("*.woff2"):
        css = css.replace("fonts/" + path.name, "data:font/woff2;base64," + encoded(path.read_bytes()))
    licenses = [ROOT.parent / "NOTICE.md", SRC / "ARTEX-LICENSE.txt", SRC / "Shokunin-LICENSE.txt", *sorted((SRC / "fonts").glob("*LICENSE.txt"))]
    html = read(SRC / "index.html")
    if preview:
        html = html.replace('<html lang="en"', '<html data-preview lang="en"')
    return (html.replace("APP_HASH", digest).replace("CONNECT", "'none'" if preview else "'self'")
            .replace("seal.svg", logo).replace("APP_CSS", css).replace("APP_JS", script)
            .replace("LICENSES_HERE", "\n\n".join(map(read, licenses))))


def stage_pages(index):
    original = read(index)
    start = original.index('<section class="split" id="studio"')
    end = original.index("</section>", start) + len("</section>")
    if '<figure id="studio-preview">' not in original:
        raise ValueError("Select the Pages checkout with the embedded Studio preview.")
    updated = (original[:start] + read(ROOT / "site" / "section.html").strip() + original[end:])
    updated = updated.replace("Security · Concept preview with simulated data", "Security · Interactive example")
    updated = updated.replace("interactive concept with simulated data", "review with synthetic data")
    patch = difflib.unified_diff(original.splitlines(True), updated.splitlines(True),
                                 fromfile="a/index.html", tofile="b/index.html")
    (ROOT / "site" / "index.patch").write_text("".join(patch), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--pages-index", type=Path, help="Generate index.patch against an existing Pages index")
    args = parser.parse_args()
    (ROOT / "Shokunin-Studio.html").write_text(build(), encoding="utf-8", newline="\n")
    (ROOT / "site" / "studio-security.html").write_text(build(preview=True), encoding="utf-8", newline="\n")
    if args.pages_index:
        stage_pages(args.pages_index)

