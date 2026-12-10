// Sign-out, per DSK-008. Desk forgets the tokens. The forge session of the person stays.
import type { NextResponse } from "next/server";
import { config } from "@/lib/server";
import { signOutResponse } from "@/lib/sign-out";

export const dynamic = "force-dynamic";

export function POST(): NextResponse {
  return signOutResponse(config().origin);
}
