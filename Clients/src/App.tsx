import { Routes } from "react-router";
import "./App.css";
import { ThemeProvider } from "@emotion/react";
import light from "./presentation/themes/light";
import { CssBaseline } from "@mui/material";
import { useCallback, useMemo, useState, useEffect, Suspense } from "react";
import { Provider, useDispatch, useSelector } from "react-redux";
import { PersistGate } from "redux-persist/integration/react";
import { store, persistor } from "./application/redux/store";
import { useAuth } from "./application/hooks/useAuth";
import { CookiesProvider } from "react-cookie";
import { createRoutes } from "./application/config/routes";
import { AlertProps } from "./presentation/types/alert.types";
import { setShowAlertCallback } from "./infrastructure/api/customAxios";
import {
  storageService,
  type UserPreferences as StoredPreferences,
} from "./infrastructure/storage";
import Alert from "./presentation/components/Alert";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { useLocation, useNavigate } from "react-router";
import { ensureI18nModulesForPath } from "./i18n/domTranslator";
import { clearChunkReloadFlag, lazyWithRetry } from "./application/utils/deploymentHelpers";
import ChunkErrorBoundary from "./presentation/components/ChunkErrorBoundary";
import CommandPaletteErrorBoundary from "./presentation/components/CommandPalette/ErrorBoundary";
import useCommandPalette from "./application/hooks/useCommandPalette";
import useUserPreferences from "./application/hooks/useUserPreferences";
import { SetupModal, useOnboarding } from "./presentation/components/Onboarding";
import { SETUP_MODAL_ROUTES } from "./application/hooks/useOnboarding";
import { selectSetupModalOpen, setSetupModalOpen } from "./application/redux/ui/uiSlice";
import { isClassicUi } from "./presentation/themes/uiStyle";
import { lazyRoute } from "./application/utils/lazyRoute";
import {
  UserGuideSidebarProvider,
  useUserGuideSidebarContext,
} from "./presentation/components/UserGuide/UserGuideSidebarContext";

// The help/advisor sidebar carries the full user-guide content bundle and the
// advisor chat stack (assistant-ui, AI SDK, markdown rendering). Load it off
// the critical path; the rail renders as soon as the chunk arrives.
const SidebarWrapper = lazyRoute(
  () => import("./presentation/components/UserGuide/SidebarWrapper"),
);
import { AdvisorConversationProvider } from "./application/contexts/AdvisorConversation.context";
import { ExtensionsProvider } from "./application/contexts/Extensions.context";
import { SmartPromptProvider } from "./application/contexts/SmartPrompt.context";

// Bundle diet (verifywise#4647 item 2): both widgets stay out of the entry
// chunk. The command palette additionally mounts only on first open, since
// it renders nothing visible while closed. lazyWithRetry (not raw React.lazy)
// so a stale deploy's missing chunk triggers the app's reload-and-recover
// path instead of unmounting the tree.
const SmartPrompt = lazyWithRetry(() => import("./presentation/components/SmartPrompt"));
const CommandPalette = lazyWithRetry(() =>
  import("./presentation/components/CommandPalette").then((m) => ({
    default: m.CommandPalette,
  })),
);
// SSE notifications disabled for now - can be re-enabled later if needed
// import { useNotifications } from "./application/hooks/useNotifications";

// Auth routes where the helper sidebar should not be shown
const AUTH_ROUTES = [
  "/login",
  "/admin-reg",
  "/user-reg",
  "/join",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/set-new-password",
  "/reset-password-continue",
];

// Public route patterns where the sidebar should not be shown
const PUBLIC_ROUTE_PATTERNS = [
  /\/use-case-form-intake/, // Public intake forms (new & legacy)
  /^\/intake\//, // Legacy intake form routes
  /^\/shared\//, // Share link views
  /\/aiTrustCentre\//, // Public AI Trust Centre
  /^\/vendor-portal/, // Vendor portal (vendor assessments extension)
];

// Component for User Guide Sidebar that uses the context
const UserGuideSidebarContainer = () => {
  const location = useLocation();
  const userGuideSidebar = useUserGuideSidebarContext();

  // Don't show the helper sidebar on auth or public pages
  const isAuthPage = AUTH_ROUTES.some((route) => location.pathname === route);
  const isPublicPage = PUBLIC_ROUTE_PATTERNS.some((pattern) => pattern.test(location.pathname));
  if (isAuthPage || isPublicPage) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <SidebarWrapper
        isOpen={userGuideSidebar.isOpen}
        onClose={userGuideSidebar.close}
        onOpen={userGuideSidebar.open}
        initialPath={userGuideSidebar.currentPath}
      />
    </Suspense>
  );
};

// Component to conditionally apply theme based on route
const ConditionalThemeWrapper = ({ children }: { children: React.ReactNode }) => {
  const location = useLocation();
  const isAITrustCentreRoute = location.pathname.includes("/aiTrustCentre");

  // For aiTrustCentre routes, don't apply theme (like /public route)
  if (isAITrustCentreRoute) {
    return (
      <>
        <CssBaseline />
        {children}
      </>
    );
  }

  // For other routes, apply light theme
  return (
    <ThemeProvider theme={light}>
      <CssBaseline />
      {children}
    </ThemeProvider>
  );
};

function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const { token, userId } = useAuth();
  const [alert, setAlert] = useState<AlertProps | null>(null);
  const { userPreferences } = useUserPreferences();
  const commandPalette = useCommandPalette();
  // The lazy palette chunk is only fetched after the first open — it renders
  // nothing while closed, so mounting on first use is behavior-neutral.
  const [paletteMounted, setPaletteMounted] = useState(false);
  useEffect(() => {
    if (commandPalette.isOpen) setPaletteMounted(true);
  }, [commandPalette.isOpen]);
  const { completeOnboarding, state } = useOnboarding();

  // SSE notifications disabled for now - can be re-enabled later if needed
  // useNotifications({
  //   enabled: !!token, // Only enable notifications when user is authenticated
  //   autoReconnect: true,
  //   reconnectDelay: 3000,
  // });

  // Onboarding should show on the dashboard (/), Home or the start-here page
  const isOnboardingRoute = SETUP_MODAL_ROUTES.includes(location.pathname);

  // Derive modal visibility from onboarding state and current route
  // Only show modal if:
  // 1. User is authenticated (has token and userId)
  // 2. Onboarding is not complete (first login)
  // 3. Currently on the dashboard, Home or start-here route
  const showModal = useMemo(
    () => token && userId && !state.isComplete && isOnboardingRoute,
    [token, userId, state.isComplete, isOnboardingRoute],
  );

  // Once open, the modal stays mounted until it calls back, even after it saves
  // "completed" to Redux itself: the demo loader saves it as soon as the data
  // is in, then waits for "Explore the demo".
  const dispatch = useDispatch();
  const setupModalOpen = useSelector(selectSetupModalOpen);
  useEffect(() => {
    if (showModal && !setupModalOpen) dispatch(setSetupModalOpen(true));
    else if (!token && setupModalOpen) dispatch(setSetupModalOpen(false));
  }, [dispatch, showModal, setupModalOpen, token]);

  const handleOnboardingDone = useCallback(() => {
    dispatch(setSetupModalOpen(false));
    completeOnboarding();
    // The new look keeps Start here as Home's Get started tab.
    navigate(isClassicUi() ? "/start-here" : "/home?tab=get-started");
  }, [completeOnboarding, dispatch, navigate]);

  useEffect(() => {
    setShowAlertCallback((alertProps: AlertProps) => {
      setAlert(alertProps);
      setTimeout(() => setAlert(null), 5000);
    });

    // App loaded successfully — clear the chunk reload guard so future
    // chunk errors can trigger a reload again
    clearChunkReloadFlag();

    return () => {
      setShowAlertCallback(() => {});
    };
  }, []);

  // Non-English languages load only the dictionary modules for this route
  // (plus shared chrome). English needs no dictionary chunks.
  useEffect(() => {
    void ensureI18nModulesForPath(location.pathname);
  }, [location.pathname]);

  useEffect(() => {
    if (userPreferences) {
      storageService.set("preferences", userPreferences as StoredPreferences);
    }
  }, [userPreferences]);

  const [triggerSidebar, setTriggerSidebar] = useState(false);

  const triggerSidebarReload = () => {
    setTriggerSidebar((prev) => !prev);
  };

  return (
    <CookiesProvider>
      <Provider store={store}>
        <PersistGate loading={null} persistor={persistor}>
          <ExtensionsProvider>
            <UserGuideSidebarProvider>
              <SmartPromptProvider>
                <ConditionalThemeWrapper>
                  {alert && (
                    <Alert
                      variant={alert.variant}
                      title={alert.title}
                      body={alert.body}
                      isToast={true}
                      onClick={() => setAlert(null)}
                    />
                  )}
                  <ChunkErrorBoundary>
                    <Suspense fallback={null}>
                      <SmartPrompt />
                    </Suspense>
                  </ChunkErrorBoundary>
                  {paletteMounted && (
                    <Suspense fallback={null}>
                      <CommandPaletteErrorBoundary>
                        <CommandPalette
                          open={commandPalette.isOpen}
                          onOpenChange={commandPalette.close}
                        />
                      </CommandPaletteErrorBoundary>
                    </Suspense>
                  )}
                  {Boolean(token && userId) && (showModal || setupModalOpen) && (
                    <SetupModal onComplete={handleOnboardingDone} onSkip={handleOnboardingDone} />
                  )}
                  <ChunkErrorBoundary>
                    <Routes>{createRoutes(triggerSidebar, triggerSidebarReload)}</Routes>
                  </ChunkErrorBoundary>

                  {/* User Guide Sidebar with Advisor Conversation persistence */}
                  <AdvisorConversationProvider>
                    <UserGuideSidebarContainer />
                  </AdvisorConversationProvider>
                </ConditionalThemeWrapper>
              </SmartPromptProvider>
            </UserGuideSidebarProvider>
          </ExtensionsProvider>
        </PersistGate>
      </Provider>

      {/* React Query DevTools - Only in development */}
      {import.meta.env.DEV && <ReactQueryDevtools initialIsOpen={false} />}
    </CookiesProvider>
  );
}

export default App;
