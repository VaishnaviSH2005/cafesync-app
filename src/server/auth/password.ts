import { hash, verify } from "@node-rs/argon2";

// argon2id with OWASP-recommended minimums (19 MiB, t=2, p=1).
const OPTS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(plain: string): Promise<string> {
  return hash(plain, OPTS);
}

export async function verifyPassword(hashed: string, plain: string): Promise<boolean> {
  try {
    return await verify(hashed, plain);
  } catch {
    return false;
  }
}

// Verified against when the account doesn't exist, so response time doesn't reveal valid logins.
let dummy: Promise<string> | undefined;
export async function burnPasswordCheck(plain: string): Promise<void> {
  dummy ??= hashPassword("cafeos-timing-equalizer");
  await verifyPassword(await dummy, plain);
}
