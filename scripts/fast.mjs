// `npm run fast`: build once, then serve. Pages open much quicker than with `npm run dev`,
// but code changes need a restart. Verification codes stay on screen on a local address only.
import { spawnSync } from "node:child_process";

const env = { ...process.env, OTP_DEV_ECHO: "local" };
for (const command of ["build", "start"]) {
  const { status } = spawnSync(process.execPath, ["node_modules/next/dist/bin/next", command], { stdio: "inherit", env });
  if (status) process.exit(status);
}
