import { authDestination, authDestinationCookie, loginHref } from "@/lib/auth-navigation";
import { NextResponse, type NextRequest } from "next/server";
import { database } from "@/lib/supabase";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token_hash");
  const code = request.nextUrl.searchParams.get("code");
  const destination = authDestination(request.cookies.get(authDestinationCookie)?.value);
  const db = await database();
  if (db && (token || code)) {
    const { error } = token
      ? await db.auth.verifyOtp({ token_hash: token, type: "email" })
      : await db.auth.exchangeCodeForSession(code!);
    if (!error) {
      const response = NextResponse.redirect(new URL(destination, request.url));
      response.cookies.delete(authDestinationCookie);
      return response;
    }
  }
  return NextResponse.redirect(
    new URL(loginHref(destination, "erro", "confirmacao"), request.url),
  );
}
