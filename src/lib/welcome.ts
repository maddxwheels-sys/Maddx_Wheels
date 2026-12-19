export type WelcomeUserInput = {
  created_at?: string | undefined;
  last_sign_in_at?: string | null | undefined;
  user_metadata?: Record<string, unknown> | null | undefined;
};

export type WelcomeProfileInput = {
  full_name?: string | null | undefined;
  phone?: string | null | undefined;
  address?: string | null | undefined;
  city?: string | null | undefined;
  state?: string | null | undefined;
  postal_code?: string | null | undefined;
  created_at?: string | undefined;
  updated_at?: string | undefined;
} | null;

export type LoginGreeting = {
  kind: "new" | "returning";
  name: string | null;
  title: string;
  subtitle: string;
  hasDeliveryDetails: boolean;
};

const LOGIN_PENDING_KEY = "maddx-login-pending";
const WELCOMED_UID_KEY = "maddx-welcomed-uid";

export function markLoginPending(): void {
  try {
    sessionStorage.setItem(LOGIN_PENDING_KEY, "1");
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
}

export function consumeLoginPending(): boolean {
  try {
    const pending = sessionStorage.getItem(LOGIN_PENDING_KEY) === "1";
    if (pending) sessionStorage.removeItem(LOGIN_PENDING_KEY);
    return pending;
  } catch {
    return false;
  }
}

export function getWelcomedUid(): string | null {
  try {
    return sessionStorage.getItem(WELCOMED_UID_KEY);
  } catch {
    return null;
  }
}

export function setWelcomedUid(uid: string): void {
  try {
    sessionStorage.setItem(WELCOMED_UID_KEY, uid);
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
}

export function clearWelcomeState(): void {
  try {
    sessionStorage.removeItem(LOGIN_PENDING_KEY);
    sessionStorage.removeItem(WELCOMED_UID_KEY);
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
}

export function resolveLoginGreeting(
  user: WelcomeUserInput,
  profile: WelcomeProfileInput,
): LoginGreeting {
  const accountName = profile?.full_name?.trim() || "";
  const rawMetaFull = user.user_metadata?.["full_name"];
  const rawMetaName = user.user_metadata?.["name"];
  const metaName =
    (typeof rawMetaFull === "string" && rawMetaFull.trim()) ||
    (typeof rawMetaName === "string" && rawMetaName.trim()) ||
    "";
  const name = accountName || metaName || null;

  const hasDeliveryDetails = Boolean(
    profile?.phone?.trim() ||
      profile?.address?.trim() ||
      profile?.city?.trim() ||
      profile?.state?.trim() ||
      profile?.postal_code?.trim(),
  );

  const profileEdited = Boolean(
    profile?.created_at &&
      profile?.updated_at &&
      Math.abs(Date.parse(profile.updated_at) - Date.parse(profile.created_at)) > 5_000,
  );

  const createdMs = user.created_at ? Date.parse(user.created_at) : NaN;
  const lastSignInMs = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : NaN;
  const returningSignIn =
    Number.isFinite(createdMs) &&
    Number.isFinite(lastSignInMs) &&
    lastSignInMs - createdMs > 60_000;

  const isExistingUser = hasDeliveryDetails || profileEdited || returningSignIn;

  if (isExistingUser) {
    return {
      kind: "returning",
      name,
      title: name ? `Welcome back, ${name}!` : "Welcome back!",
      subtitle: "Good to see you again. Your Maddx garage is ready for your next pick.",
      hasDeliveryDetails,
    };
  }

  return {
    kind: "new",
    name,
    title: name ? `Welcome, ${name}!` : "Welcome to Maddx Wheels!",
    subtitle:
      "Glad to have you in the garage. Save your delivery details so checkout is ready anytime.",
    hasDeliveryDetails,
  };
}
