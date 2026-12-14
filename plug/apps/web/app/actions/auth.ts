"use server";
import { redirect } from "next/navigation";
import { z } from "zod/v4";
import { requestMagicLink } from "@/lib/accounts";
import { endSession } from "@/lib/session";
import { clientIp, cookieAttribution } from "@/lib/request";

export interface LinkState {
  status: "idle" | "sent" | "error";
  message?: string;
  field?: "email" | "age";
  email?: string;
}

const Input = z.object({
  email: z.string().trim().min(3).max(254),
  age18: z.boolean(),
  next: z.string().max(200).optional(),
});

export async function requestLinkAction(_prev: LinkState, form: FormData): Promise<LinkState> {
  const parsed = Input.safeParse({ email: form.get("email") ?? "", age18: form.get("age18") === "on", next: (form.get("next") as string) || undefined });
  if (!parsed.success) return { status: "error", field: "email", message: "Enter your school email." };
  const res = await requestMagicLink({ ...parsed.data, attribution: await cookieAttribution(), ip: await clientIp() });
  if (!res.ok) return { status: "error", message: res.error, field: res.field, email: parsed.data.email };
  return { status: "sent", email: parsed.data.email.toLowerCase() };
}

export async function signOutAction() {
  await endSession();
  redirect("/");
}
