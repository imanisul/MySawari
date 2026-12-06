// Invite links (https://app.mysawari.in/r/CODE, /ref, /qr, /share, mysawari://refer?code=…) have no screen of
// their own: without this the router opened "This screen doesn't exist". The code itself is read from the
// original URL by the Linking listener in app/_layout.tsx, so here the app only needs to land on Home.
const INVITE_PATH = /^\/?(?:r|ref|referral|invite|qr|qr-codes|share)(?:\/|$|\?)/i;

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    // https://host/r/CODE → "/r/CODE"; mysawari://r/CODE (the "r" sits where a host would) → "r/CODE"
    const noHost = path.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '');
    const noScheme = path.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
    const isInvite = (x: string) => INVITE_PATH.test(x) || /^\/?refer\?.*\bcode=/i.test(x);
    if (isInvite(noHost) || isInvite(noScheme)) return '/';
    return path;
  } catch {
    return '/';
  }
}
