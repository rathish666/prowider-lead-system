import { NextResponse } from "next/server";
import { DuplicateEnquiryError, submitEnquiry } from "@/lib/allocation";
import { ensureSeededOnce } from "@/lib/seed";
import { enquirySchema, zodMessage } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = enquirySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: zodMessage(parsed.error) }, { status: 400 });
  }

  try {
    await ensureSeededOnce();
    const { result, notification } = await submitEnquiry(parsed.data);

    if (result.status === "ASSIGNED") {
      return NextResponse.json(
        {
          ok: true,
          message: "Enquiry submitted and distributed to 3 providers.",
          enquiryId: result.enquiryId,
          status: result.status,
          assignedTo: result.assignments,
          notification,
        },
        { status: 201 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        message: "Enquiry saved, but it is pending allocation.",
        enquiryId: result.enquiryId,
        status: result.status,
        pendingReason: result.reason,
      },
      { status: 201 }
    );
  } catch (e) {
    if (e instanceof DuplicateEnquiryError) {
      return NextResponse.json({ ok: false, error: e.message, code: "DUPLICATE_ENQUIRY" }, { status: 409 });
    }
    console.error("POST /api/enquiries failed", e);
    return NextResponse.json({ ok: false, error: "Internal server error" }, { status: 500 });
  }
}
