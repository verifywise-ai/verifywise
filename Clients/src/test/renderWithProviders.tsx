/**
 * Test utility that wraps components in all required providers:
 * Redux store, React Router, MUI ThemeProvider, React Query.
 *
 * Usage:
 *   import { renderWithProviders } from "@/test/renderWithProviders";
 *   renderWithProviders(<MyComponent />, { route: "/vendors" });
 */
import React, { type PropsWithChildren } from "react";
import { render, type RenderOptions } from "@testing-library/react";
import { configureStore, combineReducers } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter, parsePath } from "react-router";
import { ThemeProvider } from "@mui/material/styles";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { light } from "../presentation/themes";
import authReducer, { type SessionClaims } from "../application/redux/auth/authSlice";
import uiSlice from "../application/redux/ui/uiSlice";
import fileReducer from "../application/redux/file/fileSlice";
import { ExtensionsProvider } from "../application/contexts/Extensions.context";

// ---- Types ----

interface PreloadedAuthState {
  isLoading?: boolean;
  session?: SessionClaims | null;
  isSessionChecked?: boolean;
  isSuperAdmin?: boolean;
  user?: string;
  userExists?: boolean;
  success?: boolean | null;
  message?: string | null;
  expirationDate?: number | null;
  onboardingStatus?: string;
  isOrgCreator?: boolean;
}

interface ExtendedRenderOptions extends Omit<RenderOptions, "queries"> {
  /** Initial route for MemoryRouter (default: "/") */
  route?: string;
  /** History state for the initial route, as navigate(route, { state }) would set */
  routeState?: unknown;
  /** Partial auth state to pre-populate */
  preloadedAuth?: PreloadedAuthState;
  /** Full preloaded state for the store */
  preloadedState?: Record<string, unknown>;
  /** Query client to render with, e.g. one seeded with cached data (default: a fresh one) */
  queryClient?: QueryClient;
}

// ---- Helpers ----

const defaultAuth: PreloadedAuthState = {
  isLoading: false,
  session: null,
  isSessionChecked: true,
  isSuperAdmin: false,
  user: "",
  userExists: false,
  success: null,
  message: null,
  expirationDate: null,
  onboardingStatus: "completed",
  isOrgCreator: false,
};

function createTestStore(preloadedAuth?: PreloadedAuthState) {
  return configureStore({
    reducer: combineReducers({
      ui: uiSlice,
      auth: authReducer,
      files: fileReducer,
    }),
    preloadedState: {
      auth: { ...defaultAuth, ...preloadedAuth } as ReturnType<typeof authReducer>,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });
}

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

// ---- Main export ----

export function renderWithProviders(
  ui: React.ReactElement,
  {
    route = "/",
    routeState,
    preloadedAuth,
    queryClient = createTestQueryClient(),
    ...renderOptions
  }: ExtendedRenderOptions = {},
) {
  const store = createTestStore(preloadedAuth);

  function Wrapper({ children }: PropsWithChildren) {
    return (
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider theme={light}>
            {/* ExtensionsProvider is safe with no auth — its effect guards
                on `isAuthenticated && organizationId` and skips the fetch
                when either is missing. Components under test that call
                `useExtensions()` (e.g. ModelInventoryTable's
                ViewLifecycleButton gate) get an empty extensions list,
                which is the correct render for the default no-auth
                test store. */}
            <ExtensionsProvider>
              <MemoryRouter
                initialEntries={[
                  routeState === undefined ? route : { ...parsePath(route), state: routeState },
                ]}
              >
                {children}
              </MemoryRouter>
            </ExtensionsProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </Provider>
    );
  }

  return {
    store,
    queryClient,
    ...render(ui, { wrapper: Wrapper, ...renderOptions }),
  };
}
