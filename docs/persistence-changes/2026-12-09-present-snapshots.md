---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-09-present-snapshots

English | [中文](2026-12-09-present-snapshots.zh.md)

## Summary

Add optional attachment references for the immutable bytes saved by an explicit file delivery.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-09-present-snapshots
baseline: false
changes:
  - root: "event:deliverables/presented"
    previous: "2026-09-11-initial"
    after: "540849e4b3d2194b0a05d25aab91835740774857cab5c3b741659dd3678d4cea"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Earlier declarations have no snapshot and continue to refer to the source path. Earlier readers use the existing turn, call identity, and file list and ignore the added snapshots field. Snapshot-aware consumers must treat its absence as a source-path declaration. The event and header versions are unchanged.

<a id="verification"></a>
## Verification

The focused present and local filesystem suites passed 104 tests with two platform skips. They cover unchanged default declarations, a same-path substitution during a versioned read, the combined byte cap, and reading the originally delivered bytes after replacing the source contents.

<a id="dev-note"></a>
## Dev Note

None.
