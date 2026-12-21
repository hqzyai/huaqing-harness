"""Expand an installed DSH archive in the current launch's private directory."""
import shutil
import stat
import sys
import tarfile
import zipfile
from pathlib import Path, PurePosixPath


def extract(archive, dest):
    if archive.is_symlink() or not archive.is_file():
        raise ValueError("expected a plugin archive")
    dest.mkdir(mode=0o700)
    zipped = archive.suffix == ".zip"
    opener = zipfile.ZipFile if zipped else tarfile.open
    with opener(archive) as bundle:
        items = bundle.infolist() if zipped else bundle
        total = 0
        for index, item in enumerate(items):
            if index >= 20000:
                raise ValueError("too many plugin files")
            if zipped:
                name, size = item.filename, item.file_size
                if item.is_dir():
                    continue
                if stat.S_IFMT(item.external_attr >> 16) not in (0, stat.S_IFREG):
                    raise ValueError("invalid archive member")
            else:
                if item.isdir():
                    continue
                if not item.isfile():
                    raise ValueError("invalid tar member")
                name, size = item.name, item.size
            total += size
            if total > 512 * 1024 * 1024:
                raise ValueError("plugin exceeds extraction budget")
            relative = PurePosixPath(name)
            if relative.is_absolute() or ".." in relative.parts or "\\" in name:
                raise ValueError("invalid plugin path")
            if relative.parts[:1] == ("package",):
                relative = relative.relative_to("package")
            path = dest / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            source = bundle.open(item) if zipped else bundle.extractfile(item)
            with source, path.open("xb") as out:
                shutil.copyfileobj(source, out)
            if not zipped and item.mode & 0o111:
                path.chmod(0o700)


if __name__ == "__main__":
    extract(Path(sys.argv[1]), Path(sys.argv[2]))
