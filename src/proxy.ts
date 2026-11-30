import { NextResponse, type NextRequest } from "next/server";

import { REQUEST_ID_HEADER } from "@/lib/request-id";

// Assigns a fresh request ID to every API request. A client-supplied value is
// always overwritten so it cannot be used to forge log correlation.
export function proxy(request: NextRequest) {
  const requestId = crypto.randomUUID();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

export const config = {
  matcher: ["/api/:path*"],
};
