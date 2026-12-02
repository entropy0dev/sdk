import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const actionPath = path.resolve(__dirname, "../../../action/action.yml");
const action = readFileSync(actionPath, "utf8");

describe("GitHub Action", () => {
  it("runs the check CLI from this repo and fails closed on deny", () => {
    assert.match(action, /using:\s*composite/);
    assert.match(action, /run-check\.ts/);
    assert.match(action, /ENTROPY0_API_KEY/);
    assert.match(action, /--fail-on/);
    assert.match(action, /default:\s*deny/);
    assert.match(action, /does not launch or connect/i);
    assert.doesNotMatch(action, /child_process|spawn\(/);
  });
});
