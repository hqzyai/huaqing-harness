"""Create a rollout with the pinned BFF and in-memory object storage."""
import base64
import hashlib
import io
import json
import zipfile
import sys

if len(sys.argv) == 2:
    sys.path.insert(0, sys.argv[1])
from agentos_bff.asset_packages import read_skill


class Blobs(dict):
    def get_bytes(self, key):
        return self[key]

key, version = "central-test", "1.2.3"
buffer = io.BytesIO()
with zipfile.ZipFile(buffer, "w") as archive:
    archive.writestr("demo/SKILL.md", "---\nname: central-test\n---\n\nRollout fixture.\n")
    archive.writestr("demo/references/guide.txt", "分发附件\n")
    archive.writestr("demo/assets/icon.bin", bytes(range(256)))
raw = buffer.getvalue()
prefix = f"packages/{key}/{version}"
blobs = Blobs()
blobs[prefix + ".zip"] = raw
blobs[prefix + ".manifest.json"] = json.dumps({
    "skill_key": key, "version": version, "sha256": hashlib.sha256(raw).hexdigest(), "size": len(raw),
}).encode()
target = {}
read_skill(blobs, key, version, "Synthetic central skill", source=target)
assert target["description"] == "Synthetic central skill"
print(json.dumps({"target": target, "archive": base64.b64encode(raw).decode()}))
