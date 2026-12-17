import type { NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { loginSchema } from "@/schemas/auth";
import { normalizeIndianPhone } from "@/lib/phone";
import { adminDb } from "@/server/db/client";
import { rateLimit, resetRateLimit } from "@/server/security/rate-limit";
import { burnPasswordCheck, verifyPassword } from "./password";

const SESSION_MAX_AGE = 60 * 60 * 12; // 12h shift-length sessions

function clientIp(req: Request | undefined): string {
  const fwd = req?.headers.get("x-forwarded-for");
  return fwd?.split(",")[0]?.trim() || "unknown";
}

export const authConfig = {
  session: { strategy: "jwt", maxAge: SESSION_MAX_AGE },
  pages: { signIn: "/login" },
  trustHost: true,
  providers: [
    Credentials({
      name: "Email or phone",
      credentials: { identifier: {}, password: {} },
      async authorize(raw, req) {
        const parsed = loginSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { identifier, password } = parsed.data;

        const isEmail = identifier.includes("@");
        const email = isEmail ? identifier.toLowerCase() : null;
        const phone = isEmail ? null : normalizeIndianPhone(identifier);
        if (!email && !phone) return null;

        // Throttle per account and per IP to blunt credential stuffing.
        const acctKey = `login:acct:${email ?? phone}`;
        const ipKey = `login:ip:${clientIp(req)}`;
        if (!rateLimit(acctKey, 8, 15 * 60).ok || !rateLimit(ipKey, 40, 15 * 60).ok) return null;

        const user = await adminDb.user.findFirst({
          where: { deletedAt: null, ...(email ? { email } : { phone }) },
          include: { cafe: { select: { status: true, deletedAt: true } } },
        });

        if (!user) {
          await burnPasswordCheck(password);
          return null;
        }
        if (!(await verifyPassword(user.passwordHash, password))) return null;
        if (!user.isActive) return null;
        // Suspended / deleted cafes cannot log in. PENDING & REJECTED may, to see status / fix & resubmit.
        if (user.role !== "SUPER_ADMIN" && (!user.cafe || user.cafe.deletedAt || user.cafe.status === "SUSPENDED")) {
          return null;
        }

        resetRateLimit(acctKey);
        await adminDb.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          cafeId: user.cafeId,
          tv: user.tokenVersion,
        };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        const u = user as typeof user & { role: NonNullable<typeof token.role>; cafeId: string | null; tv: number };
        token.uid = u.id;
        token.role = u.role;
        token.cafeId = u.cafeId;
        token.tv = u.tv;
      }
      return token;
    },
    session({ session, token }) {
      if (token.uid) {
        session.user.id = token.uid;
        session.user.role = token.role!;
        session.user.cafeId = token.cafeId ?? null;
        session.tv = token.tv ?? 0;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
