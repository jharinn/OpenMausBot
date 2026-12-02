// Start the built fork on the current computer with its own data and personal call policy.
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.env.TZ ??= "Asia/Seoul";
process.env.OMB_DATA_DIR ??= join(homedir(), ".hachi", "workspace");
process.env.OMB_STATIC_DIR ??= fileURLToPath(new URL("../../dist/", import.meta.url));
process.env.OMB_PORT ??= "18879";
process.env.OMB_WEBHOOK_PORT ??= "18880";
process.env.HACHI_PERSONAL_SERVER = "1";
process.env.HACHI_SCREEN_APPROVALS = "1";
process.env.HACHI_VOICE_LANGUAGE = "ko";
await import("../../dist-server/index.js");
