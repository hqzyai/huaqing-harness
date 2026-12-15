# Huaqing workspace desktop client

English | [中文](README.zh.md)

Huaqing Workspace opens the deployed AgentOS employee Web application in a Windows or macOS window. On first launch of a generic installer, enter the full employee entry URL from the administrator, such as `https://agentos.example.com/app/client`. If the organization has a separate identity provider or workspace host, enter each additional origin that opens within the window under additional trusted addresses, such as `https://sso.example.com`. HTTPS uses the system certificate store. Both the employee entry and additional origins also accept HTTP on private IPv4 addresses (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), unique local IPv6 addresses (`fc00::/7`) and loopback (`localhost`, `127.0.0.1`, `[::1]`). For example, enter `http://192.168.1.10/app/client/login` for direct login or `http://192.168.1.10/app/client` for session recovery. Each additional origin must match the scheme, host and port used by the redirect.

AgentOS Web handles login, account binding, default employee Harness instance discovery and sign-out. Persistent cookies live in the current OS user's application data, in a separate browser session per employee entry origin. To switch accounts, sign out in the employee menu. A loading indicator covers delays until the page paints its first content. After six seconds, Retry opens the employee entry again. The application menu reopens the employee entry and, for generic installers, provides connection settings. Page features that require microphone or other device permissions are currently unavailable in the desktop client.

## Packaging and installation

Install dependencies from the lockfile and run from the repository root. Release packages use the target platform's [signing and release environment](../../apps/desktop/packaging/README.md). Choose `mac-arm64` or `mac-x64` for macOS and `win-x64` for Windows. Run the Windows installer, or open the macOS disk image and drag the application into Applications. Installation and connection setup work off the intranet. Login requires access to the employee entry.

```sh
node deploy/agentos-desktop/build.cjs mac-arm64
node deploy/agentos-desktop/build.cjs win-x64
```

Administrators can pass `--config deployment.json` to distribute a fixed entry in the installer. This opens the configured entry directly. Rebuild to change the address. The configuration contains Web addresses only. Keep accounts, tokens and cookies out of this file.

```json
{
  "entryUrl": "https://agentos.example.com/app/client",
  "trustedOrigins": ["https://sso.example.com"]
}
```

Use `--unsigned` for local testing. Output defaults to `.artifacts/agentos-desktop/<target>/<signing mode>` in the repository. Set `--output` to override the directory or `--dir` for an unpacked application. A macOS release requires Developer ID signing and notarization. A Windows release requires the repository's Authenticode signing credentials.

## Verification

```sh
node --test deploy/agentos-desktop/policy.test.cjs
node --test deploy/agentos-desktop/smoke.test.cjs
```

The desktop regression requires a graphical environment and an installed Electron executable, optionally supplied through `ELECTRON_EXECUTABLE`. It uses a disposable user directory and loopback services to exercise login redirects, an authenticated WebSocket, child windows, restart and switching deployments. For deployment acceptance, use a test employee with an assigned default instance to verify login, conversation, restart and sign-out followed by a fresh login on the target devices. Organizations using single sign-on must also verify that their identity provider allows embedded-browser login.
