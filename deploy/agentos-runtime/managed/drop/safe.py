"""Bounded extraction to a new directory and Linux atomic no-clobber commit."""
import ctypes
import errno
import os
from pathlib import Path, PurePosixPath
import resource
import stat
import sys
import tarfile
import zipfile
import shutil

def extract(src, directory):
    resource.setrlimit(resource.RLIMIT_AS, (256 << 20, 256 << 20))
    resource.setrlimit(resource.RLIMIT_CPU, (7, 8))
    zipped = src.endswith('.zip')
    total = 0
    with (zipfile.ZipFile(src) if zipped else tarfile.open(src, 'r|gz')) as archive:
        for i, entry in enumerate(archive.infolist() if zipped else archive):
            name = entry.filename if zipped else entry.name
            path = PurePosixPath(name)
            if i >= 4096 or len(name) > 512 or path.is_absolute() or '..' in path.parts or '\\' in name or ':' in name:
                raise ValueError('unsafe entry')
            if zipped:
                if stat.S_IFMT(entry.external_attr >> 16) not in (0, stat.S_IFREG, stat.S_IFDIR):
                    raise ValueError('unexpected link')
                if entry.is_dir():
                    continue
                size = entry.file_size
            else:
                if entry.isdir():
                    continue
                if not entry.isfile() or entry.issparse():
                    raise ValueError('unexpected type')
                size = entry.size
            total += size
            if size < 0 or total > 128 << 20:
                raise ValueError('too large')
            target = directory / path
            target.parent.mkdir(parents=True, exist_ok=True)
            with (archive.open(entry) if zipped else archive.extractfile(entry)) as source, target.open('xb') as out:
                shutil.copyfileobj(source,out)
                if out.tell() != size:
                    raise ValueError('invalid size')
            if not zipped and entry.mode & 0o111:
                target.chmod(0o700)

def commit(source, kind, key):
    if kind not in ('skills', 'plugins') or '/' in key or key.startswith('.'):
        raise ValueError('invalid destination')
    flags = os.O_DIRECTORY | os.O_NOFOLLOW
    root = os.open('.agentos', flags)
    dest = os.open(kind, flags, dir_fd=root)
    rename = ctypes.CDLL(None, use_errno=True).renameat2
    if rename(-100, os.fsencode(source), dest, os.fsencode(key), 1):
        error = ctypes.get_errno()
        if error == errno.EEXIST:
            sys.exit(17)
        raise OSError(error, os.strerror(error))
    os.fsync(dest)

if sys.argv[1]=='extract':
    extract(sys.argv[2],Path(sys.argv[3]))
elif sys.argv[1]=='commit':
    commit(*sys.argv[2:])
else:
    sys.exit(2)
