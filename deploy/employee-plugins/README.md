# Offline employee plugins for DSH

The release installs the `@hqzyai` employee workspaces into a new Web profile on an existing Linux DSH runtime. The installation guide lists all 26 package changes and the steps for the AgentOS employee launcher. [中文安装说明与插件清单](README.zh.md)

Build the workspace with `pnpm run build`, then run `node deploy/employee-plugins/pack.mjs /tmp/employee-release` from the repository root. Choose an empty output directory. Mount the resulting directory at `/kit` in a test container and run the following commands as the DSH runtime user.

```sh
export DSH_HOME=/tmp/hqzyai-dsh-check
node /kit/install.mjs hqzyai-web
node --import="$DSH_HOME/profiles/hqzyai-web/host-compat.mjs" /kit/verify.mjs hqzyai-web
NODE_OPTIONS="--import=$DSH_HOME/profiles/hqzyai-web/host-compat.mjs" \
  node /opt/dsh/lib/bin.js --profile hqzyai-web --no-open
```

Installation verifies package checksums and dependency versions and refuses an existing profile name. The base and Web bundle select the scoped Cordis entries. The Node preload lets existing Host consumers resolve the same file and model libraries as the new plugins. The browser Gateway provides the upstream client import for installed consumers. To return to the original deployment, restart with its original profile, home and Node options.
