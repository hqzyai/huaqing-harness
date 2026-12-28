---
description: "Browse immutable files published from Sessions in a dedicated AgentOS employee Runtime."
kind: "package-reference"
---

# @hqzyai/dsh-client-ui-artifacts

English | [中文](README.zh.md)

## Summary

Open **Artifacts** to search by filename or source conversation title, filter by file type or publication date, and refresh the list. Each row shows the file name, size, publication time, and the current source conversation title when available. Select the source to open the conversation when the Workspace catalog is ready. An unavailable source keeps the Artifacts page open and shows a notice. Preview supported files or download the sealed version. Sealed files remain available when the source is archived. Restore the Session in Workspace before opening it from Artifacts.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## Use this package

The [AgentOS Runtime](../../../deploy/agentos-runtime/README.md) enables this plugin for an identified employee instance with private Session storage. Its standard and PTC presets seal files in the instance workspace through the [present tool](../../deliverables/tool-present/README.md). The browser connects as the Runtime owner.

Each sealed file also has a download button on its delivery card below the conversation reply. The card downloads the version published in that turn, including after the conversation is reopened. Hover over the download button for the browser’s file-specific hint. If the download fails, select **Retry** on the same card.

Preview plain text, Markdown, CSV, TSV, log, and JSON files up to 1 MiB. Sealed PDF, PNG, JPEG, GIF, and WebP files up to 16 MiB can be previewed. PDFs render page by page. Office Kit converts DOC, DOCX, XLS, XLSX, PPT, and PPTX files within the same limit to PDF for preview.

The file list and the preview on its right scroll independently. Select Preview on another row to switch files. In a narrow panel the preview fills the Artifacts page. Closing a preview returns keyboard focus to its Preview button. If the row is no longer visible, focus moves to the Artifacts heading.

<a id="understand-the-implementation"></a>
## Understand the implementation

The Host rebuilds the catalogue from durable Session events on its first request. It reads one Session at a time in batches and advances the index only for Sessions that announce new sealed publications. Forks contribute their own published events. An unavailable scan fails the request, and a retry resumes from the last indexed position. JSONL may decode a full Session internally on its first read. Memory for the catalogue grows with the number of sealed files and Sessions in the instance. The Notifications Host can count authorized version receipts directly in this index without forming catalogue pages.

The Remote applies file type, publication time, and case-insensitive filename or Session title search before selecting up to 100 rows per page, newest first. Title search uses the Session Query provider to read unique authorized source Sessions in one batch. The search term is limited to 128 UTF-16 code units. The cursor identifies the last returned row. A receipt identifies a version by its publishing Session, event sequence, and file index. The owner-only `GET api/artifacts.download` route resolves that receipt under the current instance Web mount. It verifies the sealed bytes before sending them as a private, uncached response. Downloads and Office previews disable compression so clients can verify the original byte count against `Content-Length`. Each instance serves one verbatim read at a time. The owner-only `GET api/artifacts.officePreview` route separately admits one conversion. It verifies the sealed Office attachment after Office Kit grants input capacity and returns a private PDF up to 16 MiB. `officePreviewTimeoutMs` defaults to 10 seconds, including time waiting for Office Kit. Keep the BFF proxy timeout above this value. The original download preserves the sealed format and bytes.

The Web panel sends `includeSourceTitles: true` to `artifacts.list`. For an unfiltered page, the Host looks up only the distinct authorized Sessions on that page. A title search reuses the titles already read during filtering. The Host checks access again before returning the page. An unavailable title leaves the sealed file and its general source action available. Refresh the list to fetch renamed titles.

<a id="model-experience"></a>
## Model Experience

None, as cataloguing existing publications does not affect model requests or tool behavior.

#### KV Cache effect

Catalogue reads leave model inputs and Session events unchanged.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

Publication history and preview availability depend on the retained Session events and the configured preview providers.

- Publications from before sealing was enabled remain accessible from their source conversations. [File publication and storage](../../../docs/subsystems/deliverables.md)
- If an Office conversion fails or times out, use **Download** to retrieve the sealed original. [Office preview tests](tests/office-preview.host.spec.ts)

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

When changing previews, use the [Chromium artifact scenario](../../../apps/web/tests/agentos-artifacts.e2e.ts) to check the sealed original, PDF paging, and Office conversion together.

</details>
