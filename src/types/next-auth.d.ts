import type { Role } from "@/generated/prisma/enums";
import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: { id: string; name: string; email: string; role: Role; cafeId: string | null };
    /** Token version, checked against the DB so password resets/suspensions revoke sessions. */
    tv: number;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    tv?: number;
    role?: Role;
    cafeId?: string | null;
  }
}
