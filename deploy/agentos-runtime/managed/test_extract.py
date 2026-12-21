import io
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from pathlib import Path


def run():
    with tempfile.TemporaryDirectory() as stage:
        base = Path(stage)
        for index, (name, ok, link) in enumerate(
            [
                ("package/index.js", True, False),
                ("../outside", False, False),
                ("/tmp/unexpected", False, False),
                ("package/link", False, True),
                ("package/../outside", False, False),
                ("nested/index.mjs", True, False),
            ]
        ):
            for suffix in ("zip", "tgz"):
                archive = base / f"{index}.{suffix}"
                dest = base / f"{index}-{suffix}"
                if suffix == "tgz":
                    with tarfile.open(archive, "w:gz") as f:
                        info = tarfile.TarInfo(name)
                        if link:
                            info.type = tarfile.SYMTYPE
                            info.linkname = "../outside"
                        info.size = 2
                        f.addfile(info, io.BytesIO(b"js"))
                else:
                    with zipfile.ZipFile(archive, "w") as f:
                        info = zipfile.ZipInfo(name)
                        if link:
                            info.external_attr = 0o120777 << 16
                        f.writestr(info, b"js")
                result = subprocess.run(
                    [sys.executable, "-B", Path(__file__).with_name("extract.py"), archive, dest],
                    capture_output=True,
                )
                assert (result.returncode == 0) == ok, (name, suffix, result.stderr)
                assert not (base / "outside").exists()
                if ok:
                    assert (dest / name.removeprefix("package/")).read_bytes() == b"js"
        print("12 ZIP and TGZ checks passed")


if __name__ == "__main__":
    run()
