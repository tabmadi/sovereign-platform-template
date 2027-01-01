"use server";

import { redirect } from "next/navigation";
import { requestCookie } from "@/lib/auth/request-cookie";
import { endOtherSessions, endSession } from "@/lib/auth/sessions";

export async function endAction(formData: FormData): Promise<void> {
  const id = formData.get("id");
  if (typeof id === "string" && id) {
    await endSession(await requestCookie(), id);
  }
  redirect("/panel/sessions");
}

export async function endOthersAction(): Promise<void> {
  await endOtherSessions(await requestCookie());
  redirect("/panel/sessions");
}
