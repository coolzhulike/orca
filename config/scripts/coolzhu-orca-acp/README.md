# CoolzhuAgent Bot (P0)

CoolzhuAgent has its own provider identity in the Orca fork. This dependency-free ACP bridge
runs the existing JSON one-shot CLI. It does not change CoolzhuAgent or its desktop chat
sessions. The bridge uses the legacy CLI backend deliberately: the current shared-chat
entry point rejects local permission overrides. This P0 uses a configured legacy CLI model,
read-only mode, and an explicit read/search tool allowlist. Orca does not inject Bot MCP tools
or offer a model picker for this provider. Each prompt is a new CLI turn; no history import,
native conversation continuation, usage meter, or mobile changes are included.

## Try on Windows

1. Install Node.js 22+ and an executable `coolzhu-cli.exe` that supports
   `--legacy-runtime --permission-mode=read-only --output-format=json`. Configure its model on
   the host and verify a read-only prompt in a disposable test repository. The legacy CLI uses
   its own configuration, not the CoolzhuAgent desktop model selection.
2. From the Orca fork root, run `npm install -g ./config/scripts/coolzhu-orca-acp`. Put both
   executables on the host's PATH, or set `ORCA_COOLZHU_CLI` to the absolute path of the
   trusted `coolzhu-cli.exe`. Restart the fork desktop so it sees the environment.
   `coolzhu-orca-acp --version` checks the shim; it does not call the model.
3. In the fork's Bots sidebar, create a Bot using **CoolzhuAgent** and give it the name
   **coolzhu**. Add it to a Bot Group with another local Bot. From the group, send
   `@coolzhu Summarize the README of this test workspace`. Confirm the result is shown under
   CoolzhuAgent's identity, then exercise member-to-member mentions and Stop.
4. For a scope isolation check, verify the Bot's actual working directory, and try a
   write request in a disposable workspace. It must not create a file. Repeat with a
   slow request and verify Stop terminates the CLI process.

Run the bridge contract tests on Linux or macOS using
`node --test config/scripts/coolzhu-orca-acp/bridge.test.mjs`. They exercise the wire
protocol with a fake CLI, not the installed Windows runtime.
