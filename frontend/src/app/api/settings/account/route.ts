import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { deleteSession } from "@/lib/auth/session-cookie";

export async function DELETE(request: Request) {
  const token = (await cookies()).get("ib_session")?.value;
  if (!token) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!process.env.BACKEND_URL) return NextResponse.json({ error: "Backend unavailable" }, { status: 503 });
  try {
    const body = await request.json();
    if (body?.confirm !== "DELETE") return NextResponse.json({ error: "Deletion must be confirmed." }, { status: 400 });
    const response = await fetch(`${process.env.BACKEND_URL}/me/account`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: "DELETE" }),
      cache: "no-store",
    });
    const data = await response.json();
    if (response.ok) await deleteSession();
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ error: "Unable to finish account deletion. Please retry." }, { status: 503 });
  }
}
