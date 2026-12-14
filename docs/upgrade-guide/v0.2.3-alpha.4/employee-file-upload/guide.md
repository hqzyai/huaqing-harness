---
kind: upgrade-guide
description: "Employee Web profiles use scoped upload and attachment plugins and a configured file size limit."
---

# Update employee Web upload plugins

English | [中文](guide.zh.md)

## Change

The employee profile loads `@hqzyai/dsh-client-file-upload` and `@hqzyai/dsh-client-ui-attachment`. Its Node Web client uploads large generic files in parts and enforces a default 512 MiB limit per chunked file.

## Migration

1. Install the matching employee Web bundle, upload, attachment and conversation plugins together. Custom profiles should keep the `file-upload` and `ui-attachment` row IDs and replace the corresponding `@deepseek-ai/` package names with `@hqzyai/`. [Profile installation](../../../../deploy/employee-plugins/README.md)
2. Mount persistent, instance-local space for the staging cache and final attachments. Set the file limit and reservations in the `file-upload` row. [Upload settings](../../../../packages/client/file-upload/README.md)
3. Pick a PDF larger than 25 MiB in the composer, interrupt the transfer and click the retry control. Check that only missing parts upload and the card becomes ready.
