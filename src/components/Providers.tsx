"use client";

import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { createContext, useContext, useMemo, type ReactNode } from "react";

const EnvReadyContext = createContext(false);

export function useEnvReady(): boolean {
  return useContext(EnvReadyContext);
}

export function Providers({ children }: { children: ReactNode }) {
  const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;

  const isConfigured = Boolean(
    publishableKey &&
      convexUrl &&
      !publishableKey.includes("replace_me") &&
      !convexUrl.includes("your-deployment")
  );

  const convexClient = useMemo(() => {
    if (!convexUrl || convexUrl.includes("your-deployment")) {
      return null;
    }
    return new ConvexReactClient(convexUrl);
  }, [convexUrl]);

  if (!isConfigured || !convexClient || !publishableKey) {
    return (
      <EnvReadyContext.Provider value={false}>
        {children}
      </EnvReadyContext.Provider>
    );
  }

  return (
    <EnvReadyContext.Provider value={true}>
      <ClerkProvider publishableKey={publishableKey}>
        <ConvexProviderWithClerk client={convexClient} useAuth={useAuth}>
          {children}
        </ConvexProviderWithClerk>
      </ClerkProvider>
    </EnvReadyContext.Provider>
  );
}
