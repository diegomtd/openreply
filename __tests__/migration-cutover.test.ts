import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { expect, it } from "vitest";

const docker = '#!/bin/bash\n' + String.raw`
set -eu
case "$1 $2" in
  "ps -qf")
    if [[ "$3" == *postgres ]]; then echo pg-id; else echo redis-id; fi ;;
  "service inspect")
    if [[ "$5" == *worker ]]; then echo 2; else echo 1; fi ;;
  "service scale") printf '%s\n' "$*" >> "$TEST_LOG" ;;
  "exec pg-id")
    echo "SELECT 1;"
    [[ "$SCENARIO" != postgres-fail ]] ;;
  "inspect -f") echo '["redis-server","--requirepass","dummy"] []' ;;
  "exec -e")
    if [[ "$SCENARIO" == redis-fail ]]; then echo ERR; else echo OK; fi ;;
  "cp redis-id:/data/dump.rdb") printf '%s' simulated-rdb > "$3" ;;
  *) exit 88 ;;
esac
`;

const scp = '#!/bin/bash\n' + String.raw`
set -eu
[[ "$1" == "-o" && "$2" == "StrictHostKeyChecking=yes" && "$5" == "tester@staging.invalid:/root/" ]]
test -s "$3" && test -s "$4"
gzip -t "$3"
echo "scp" >> "$TEST_LOG"
[[ "$SCENARIO" != scp-fail ]]
`;

it.skipIf(process.platform === "win32").each([
  ["success", 0, true],
  ["postgres-fail", 1, false],
  ["redis-fail", 1, false],
  ["scp-fail", 1, true],
])("virada: %s", (scenario, exitCode, transferred) => {
  const fixture = mkdtempSync(join(tmpdir(), "anzol-cutover-"));
  try {
    const bin = join(fixture, "bin");
    mkdirSync(bin);
    const log = join(fixture, "events");
    writeFileSync(log, "");
    writeFileSync(join(bin, "docker"), docker, { mode: 0o755 });
    writeFileSync(join(bin, "scp"), scp, { mode: 0o755 });
    writeFileSync(join(bin, "sleep"), "#!/bin/bash\nexit 0\n", { mode: 0o755 });

    const script = resolve("scripts/migracao/final-hostinger.sh");
    const result = spawnSync("bash", [script, "tester@staging.invalid"], {
      env: {
        ...process.env,
        PATH: bin + delimiter + (process.env.PATH ?? ""),
        TMPDIR: fixture,
        TEST_LOG: log,
        SCENARIO: scenario,
      },
      encoding: "utf8",
      timeout: 5000,
    });
    const events = readFileSync(log, "utf8");
    expect(result.status, result.stderr).toBe(exitCode);
    expect(events).toContain("scale -d openreply_worker=0 openreply_cron=0");
    expect(events.includes("scale -d openreply_worker=2 openreply_cron=1")).toBe(exitCode !== 0);
    expect(events.includes("scp")).toBe(transferred);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
