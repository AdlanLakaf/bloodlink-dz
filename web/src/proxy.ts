import { NextResponse, type NextRequest } from 'next/server';

// No session cookie: go to the login page before any page renders.
// This is only the fast path; the API still checks the session on every call
// (an expired cookie is caught there and also lands on /login).
export function proxy(request: NextRequest) {
  if (!request.cookies.has('bl_session')) {
    const url = new URL('/login', request.url);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Everything except the login page, Next's own files and the favicon.
  matcher: ['/((?!login|_next/static|_next/image|favicon.ico).*)'],
};
