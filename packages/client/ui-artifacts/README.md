---
description: "Browse immutable files published from Sessions in a dedicated AgentOS employee Runtime."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-artifacts

English | [中文](README.zh.md)

## Summary

Open **Artifacts** to browse files explicitly published by a Session in your AgentOS workspace. Filter by file type or publication time and use **Refresh** to load new publications. Each row shows the filename, size, and publication time. Download the version saved at publication or return to the source Session. Preview plain-text, Markdown, CSV, TSV, log, and JSON files up to 1 MiB as text. For a PDF up to 16 MiB, the preview opens the sealed bytes and renders one page at a time. DOC, DOCX, XLS, XLSX, PPT, and PPTX files within the same size limit preview as PDF through the shared Office Kit provider.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)

<a id="use-this-package"></a>
## Use this package

The [AgentOS Runtime](../../../deploy/agentos-runtime/README.md) enables this plugin for an identified employee instance with private Session storage. Its standard and PTC presets seal files in the instance workspace through the [present tool](../../deliverables/tool-present/README.md). The browser connects as the Runtime owner. Publications from before sealing was enabled remain accessible from their source conversations.

<a id="understand-the-implementation"></a>
## Understand the implementation

The Host rebuilds the catalogue from durable Session events on its first request. It reads one Session at a time in batches and advances the index only for Sessions that announce new sealed publications. Forks contribute their own published events. An unavailable scan fails the request, and a retry resumes from the last indexed position. JSONL may decode a full Session internally on its first read. Memory for the catalogue grows with the number of sealed files and Sessions in the instance.

The Remote applies filename-family and publication-time filters before selecting up to 100 rows per page, newest first. The cursor identifies the last returned row. A receipt identifies a version by its publishing Session, event sequence, and file index. The owner-only `GET api/artifacts.download` route resolves that receipt under the current instance Web mount. It verifies the sealed bytes before sending them as a private, uncached response. Each instance serves one verbatim read at a time. The owner-only `GET api/artifacts.officePreview` route separately admits one conversion. It verifies the sealed Office attachment after Office Kit grants input capacity and returns a private PDF up to 16 MiB. `officePreviewTimeoutMs` defaults to 10 seconds, including time waiting for Office Kit. Keep the BFF proxy timeout above this value. The original download preserves the sealed format and bytes.

<a id="model-experience"></a>
## Model Experience

None, as cataloguing existing publications does not affect model requests or tool behavior.

#### KV Cache effect

Catalogue reads leave model inputs and Session events unchanged.
