import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export async function PATCH(request: Request) {
  const token = (await cookies()).get("ib_session")?.value;
  if (!token) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!process.env.BACKEND_URL) return NextResponse.json({ error: "Backend unavailable" }, { status: 503 });
  try {
    const body = await request.json();
    const response = await fetch(`${process.env.BACKEND_URL}/me/subscription/demo`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    return NextResponse.json(await response.json(), { status: response.status });
  } catch {
    return NextResponse.json({ error: "Unable to update your plan. Please retry." }, { status: 503 });
  }
}
