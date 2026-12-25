import { execFileSync } from "node:child_process";
import { cp, mkdir, rm } from "node:fs/promises";

/**
 * Zips `dist` for people to install. Neither name has the version in it: the zip so that one link always
 * leads to the latest, and the folder because Chrome keeps an unpacked extension's settings by its path.
 */
const NAME = "record-to-markdown";

await rm("release", { recursive: true, force: true });
await mkdir("release");
await cp("dist", `release/${NAME}`, { recursive: true, filter: (path) => !path.endsWith(".DS_Store") });
await cp("LICENSE", `release/${NAME}/LICENSE`);
await cp("THIRD_PARTY_NOTICES", `release/${NAME}/THIRD_PARTY_NOTICES`);
execFileSync("zip", ["-qrX", `${NAME}.zip`, NAME], { cwd: "release", stdio: "inherit" });
console.log(`release/${NAME}.zip`);
