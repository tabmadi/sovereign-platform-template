"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { endOtherSessions, endSession } from "@/lib/auth/sessions";

async function cookie(): Promise<string> {
  return (await headers()).get("cookie") ?? "";
}

export async function endAction(formData: FormData): Promise<void> {
  const id = formData.get("id");
  if (typeof id === "string" && id) {
    await endSession(await cookie(), id);
  }
  redirect("/panel/sessions");
}

export async function endOthersAction(): Promise<void> {
  await endOtherSessions(await cookie());
  redirect("/panel/sessions");
}
