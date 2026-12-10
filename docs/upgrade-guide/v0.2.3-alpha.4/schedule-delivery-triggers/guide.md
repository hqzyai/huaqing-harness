---
kind: upgrade-guide
description: "The upgraded Host stamps the Schedule store as version 4 on its first successful write."
---

# Schedule writes store version 4

English | [中文](guide.zh.md)

## Change

The Schedule Host reads stores stamped v1 through v3 and keeps their saved receipts. The first successful Schedule write stamps the store v4. Hosts that support at most v3 refuse to open that store. Existing rows outside that write retain their saved fields. SQLite keeps its physical schema version.

The Automation tasks page shows the trigger from each new delivery receipt. An older receipt with no trigger continues to show an unknown source. Records also show confirmed missing-target attempts. The Host keeps the existing receipt API and adds `schedule.runHistory` for the updated page. See the [stored format](../../../../packages/schedule/schedule/README.md#storage-format).

## Migration

1. Stop the old Host and back up the profile data. For JSON storage, preserve `<DSH_HOME>/storages/schedule.json`. For SQLite, back up the complete configured database using SQLite’s backup procedure.
2. Upgrade the Host and its Web client together. Start the upgraded Host on the existing profile and open Automation tasks. Confirm that old receipts still appear. Choose Run now and check that the new receipt shows Manual delivery.
3. To return to an older Host after a v4 write, stop the upgraded Host and restore the pre-upgrade data before starting the older version. The backup contains only the task state and receipts saved at backup time.
