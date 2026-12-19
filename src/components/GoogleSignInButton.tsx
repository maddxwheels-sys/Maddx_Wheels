import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { markLoginPending } from "@/lib/welcome";

export function GoogleSignInButton({ next }: { next?: "cart" | undefined }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  async function signIn() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    let redirecting = false;
    try {
      const redirectTo = next === "cart" ? `${window.location.origin}/account?next=cart` : `${window.location.origin}/account`;
      const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
          queryParams: { prompt: "select_account" },
        },
      });
      if (oauthError) {
        console.error("Google sign-in could not be started:", oauthError);
        setError("Google sign-in could not be started. Please try again.");
        return;
      }
      if (!data?.url) {
        setError("Google sign-in could not be started. Please try again.");
        return;
      }
      redirecting = true;
      markLoginPending();
      // If navigation never happens (blocked redirect / back-cache restore), re-enable.
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => {
        timeoutRef.current = null;
        busyRef.current = false;
        setBusy(false);
      }, 5000);
    } catch (err) {
      console.error("Google sign-in could not be started:", err);
      setError("Google sign-in could not be started. Please try again.");
    } finally {
      if (!redirecting) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={signIn}
        disabled={busy}
        className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-full border border-[#8E918F] bg-[#131314] px-3 py-2 text-sm font-medium leading-5 text-[#E3E3E3] disabled:opacity-60"
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>
        {busy ? "Opening Google…" : "Continue with Google"}
      </button>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    </div>
  );
}
