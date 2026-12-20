import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { CartProvider } from "@/components/CartProvider";
import { ConfirmProvider } from "@/components/ConfirmDialog";
import { FloatingCartBar } from "@/components/FloatingCartBar";
import { WhatsAppButton } from "@/components/WhatsAppButton";
import { WelcomeModal } from "@/components/WelcomeModal";
import { supabase } from "@/integrations/supabase/client";
import { Toaster } from "@/components/ui/sonner";
import {
  clearWelcomeState,
  consumeLoginPending,
  getWelcomedUid,
  resolveLoginGreeting,
  setWelcomedUid,
  type LoginGreeting,
} from "@/lib/welcome";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  useEffect(() => {
    console.error("Route error:", error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <Link
            to="/"
            search={{}}
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Maddx Wheels" },
      { name: "description", content: "Hot Wheels, die-cast and RC cars from Chennai." },
      { name: "author", content: "Maddx Wheels" },
      { property: "og:title", content: "Maddx Wheels" },
      { property: "og:description", content: "Hot Wheels, die-cast and RC cars from Chennai." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Anton&family=Inter+Tight:wght@400;500;600&display=swap",
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const wasSignedInRef = useRef<boolean | null>(null);
  const [greeting, setGreeting] = useState<LoginGreeting | null>(null);
  const closeGreeting = useCallback(() => setGreeting(null), []);

  useEffect(() => {
    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      // Defer Supabase/React Query work until the auth callback has finished.
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        if (cancelled) return;
        if (event === "SIGNED_OUT") {
          clearWelcomeState();
          wasSignedInRef.current = false;
          setGreeting(null);
          queryClient.cancelQueries();
          queryClient.clear();
          queryClient.setQueryData(["auth-session"], null);
        } else {
          queryClient.setQueryData(["auth-session"], session);
        }
        router.invalidate();
        if (event === "SIGNED_IN" || event === "USER_UPDATED") queryClient.invalidateQueries();

        if (!session?.user) {
          if (event === "INITIAL_SESSION") wasSignedInRef.current = false;
          return;
        }

        const loginPending = consumeLoginPending();
        const wasSignedOut = wasSignedInRef.current === false;
        wasSignedInRef.current = true;

        const alreadyWelcomed = getWelcomedUid() === session.user.id;
        const shouldGreet =
          !alreadyWelcomed &&
          (loginPending || (event === "SIGNED_IN" && wasSignedOut));

        if (!alreadyWelcomed) {
          setWelcomedUid(session.user.id);
        }

        if (shouldGreet) {
          const authUser = session.user;
          void (async () => {
            let profile = null;
            try {
              const { data } = await supabase
                .from("profiles")
                .select("full_name,phone,address,city,state,postal_code,created_at,updated_at")
                .eq("id", authUser.id)
                .maybeSingle();
              profile = data;
            } catch {
              // Still greet with auth metadata if profile lookup fails.
            }
            if (!cancelled) {
              setGreeting(resolveLoginGreeting(authUser, profile));
            }
          })();
        }
      }, 0);
    });
    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
      subscription.subscription.unsubscribe();
    };
  }, [queryClient, router]);

  return (
    <QueryClientProvider client={queryClient}>
      <CartProvider>
        <ConfirmProvider>
          {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
          <Outlet />
          <FloatingCartBar />
          <WhatsAppButton />
          {greeting && <WelcomeModal greeting={greeting} onClose={closeGreeting} />}
          <Toaster richColors closeButton />
        </ConfirmProvider>
      </CartProvider>
    </QueryClientProvider>
  );
}
