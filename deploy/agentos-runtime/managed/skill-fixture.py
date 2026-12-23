"""Create a rollout with the pinned BFF and in-memory object storage."""
import base64
import hashlib
import io
import json
import zipfile
from types import SimpleNamespace

from agentos_bff.asset_rollouts import read_skill
from agentos_bff.asset_runtime import project_state


class Blobs(dict):
    def get_bytes(self, key):
        return self[key]

    def put_bytes(self, key, data, *, content_type):
        assert content_type == "application/zip"
        self[key] = data

    def presigned_asset_url(self, key):
        assert key in self
        return "http://127.0.0.1:0/asset"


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
entry = read_skill(blobs, key, version, "Synthetic central skill")
package = blobs[entry["object_key"]]
assert package != raw  # Missing description requires the BFF to repack.
owner = SimpleNamespace(skill_blob_store=blobs, get_instance=lambda _: SimpleNamespace(id="test"),
                        _is_harness_image=lambda image: image == "harness")
profile = SimpleNamespace(id="test-profile", runtime_image="harness")
env = {}
project_state(owner, profile, env, {"entries": {"skill:" + key: entry}})
print(json.dumps({"snapshot": json.loads(env["AGENTOS_ASSET_SNAPSHOT"]),
                  "archive": base64.b64encode(package).decode()}))
