import assert from "node:assert/strict";
import { labosOwnsDevice } from "../routes/labos.js";

const labosAdmin = "ComponentInfo{com.openlab.labos.core/com.openlab.labos.core.AdminReceiver}";

assert.equal(labosOwnsDevice([
  "Current Device Policy Manager state:",
  "  Device Owner: ",
  `    admin=${labosAdmin}`,
  "    package=com.openlab.labos.core",
  "    User ID: 0",
].join("\r\n")), true);

assert.equal(labosOwnsDevice([
  "  Device Owner:",
  "    admin=ComponentInfo{example.other/example.other.AdminReceiver}",
  "  Profile Owner (User 10):",
  `    admin=${labosAdmin}`,
].join("\n")), false);

assert.equal(labosOwnsDevice([
  "  Enabled Device Admins (User 0):",
  "    com.openlab.labos.core/.AdminReceiver:",
].join("\n")), false);
