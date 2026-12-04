import { NextRequest, NextResponse } from "next/server";
import { createExportToken, isExportConfigured, isExportKind } from "@/lib/export-token";
import { getCurrentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/export?kind=activities|food-log
 * Sends a signed-in user to the AWS export endpoint with a one-minute signed
 * token. That endpoint writes the CSV to S3 and redirects to a short-lived
 * download link.
 */
export async function GET(request: NextRequest) {
  const userId = await getCurrentUserId();

  if (!userId) {
    return NextResponse.json({ error: "Connect Strava to export your data." }, { status: 401 });
  }

  const kind = request.nextUrl.searchParams.get("kind");
  if (!isExportKind(kind)) {
    return NextResponse.json({ error: "Unknown export." }, { status: 400 });
  }

  if (!isExportConfigured()) {
    return NextResponse.json({ error: "Exports aren't set up yet." }, { status: 503 });
  }

  const target = new URL(process.env.EXPORT_API_URL!);
  target.searchParams.set("token", createExportToken(userId, kind, process.env.EXPORT_SIGNING_SECRET!));

  const response = NextResponse.redirect(target, { status: 303 });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
