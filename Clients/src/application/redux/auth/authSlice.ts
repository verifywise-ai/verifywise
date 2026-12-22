import { createAsyncThunk, createSlice, PayloadAction } from "@reduxjs/toolkit";

/**
 * Claims of the authenticated browser session, returned by GET /v1/auth/session.
 * The raw access JWT lives only in an httpOnly cookie and is never stored in
 * Redux or localStorage.
 */
export interface SessionClaims {
  id: number;
  roleName: string;
  organizationId: number | null;
  tenantId: string | null;
  isSuperAdmin: boolean;
  onboardingStatus?: string;
  isOrgCreator?: boolean;
  /** For when the API is on another hostname and its cookie is unreadable here. */
  csrfToken?: string | null;
}

const initialState = {
  isLoading: false,
  session: null as SessionClaims | null,
  isSessionChecked: false,
  user: "",
  userExists: false,
  success: null as boolean | null,
  message: null as string | null,
  expirationDate: null as number | null,
  onboardingStatus: "completed" as string,
  isOrgCreator: false as boolean,
  isSuperAdmin: false as boolean,
};

export const register = createAsyncThunk("user/register", async (_form, _thunkApi) => {});

export const login = createAsyncThunk("user/login", async (_form, _thunkApi) => {});

export const update = createAsyncThunk("user/update", async (_form, _thunkApi) => {});

export const remove = createAsyncThunk("user/delete", async (_form, _thunkApi) => {});

export const forgotPassword = createAsyncThunk(
  "user/forgotPassword",
  async (_form, _thunkApi) => {},
);

export const setNewPassword = createAsyncThunk(
  "user/setNewPassword",
  async (_form, _thunkApi) => {},
);

const handleAuthFulfilled = (state: any, action: any) => {
  state.isLoading = false;
  state.success = action.payload.success;
  state.message = action.payload.message;
  state.user = action.payload.data.user;
};

const handleAuthRejected = (state: any, action: any) => {
  state.isLoading = false;
  state.success = false;
  state.message = action.payload
    ? action.payload.message
    : "An error occurred. Please try again later";
};

const handleUpdateFulfilled = (state: any, action: any) => {
  state.isLoading = false;
  state.success = action.payload.success;
  state.message = action.payload.message;
  state.user = action.payload.data;
};

const handleUpdateRejected = (state: any, action: any) => {
  state.isLoading = false;
  state.success = false;
  state.message = action.payload
    ? action.payload.message
    : "An error occurred. Please try again later";
};

const handleRemoveFulfilled = (state: any, action: any) => {
  state.isLoading = false;
  state.success = action.payload.success;
  state.message = action.payload.message;
};

const handleRemoveRejected = (state: any, action: any) => {
  state.isLoading = false;
  state.success = false;
  state.message = action.payload
    ? action.payload.message
    : "An error occurred. Please try again later";
};

const handleForgotPasswordFulfilled = (state: any, action: any) => {
  state.isLoading = false;
  state.success = action.payload.success;
  state.message = action.payload.message;
};

const handleForgotPasswordRejected = (state: any, action: any) => {
  state.isLoading = false;
  state.success = false;
  state.message = action.payload
    ? action.payload.message
    : "An error occurred. Please try again later";
};

const handleNewPasswordRejected = (state: any, action: any) => {
  state.isLoading = false;
  state.success = false;
  state.message = action.payload
    ? action.payload.message
    : "An error occurred. Please try again later";
};

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    clearAuthState: (state) => {
      state.session = null;
      state.isSessionChecked = true;
      state.userExists = true;
      state.user = "";
      state.isLoading = false;
      state.success = true;
      state.message = "Logged out successfully";
      state.expirationDate = null;
      state.onboardingStatus = "completed";
      state.isOrgCreator = false;
      state.isSuperAdmin = false;
    },
    setSession: (state, action: PayloadAction<SessionClaims | null>) => {
      state.session = action.payload;
      state.isSessionChecked = true;
      state.isSuperAdmin = action.payload?.isSuperAdmin ?? false;
      if (action.payload?.onboardingStatus !== undefined) {
        state.onboardingStatus = action.payload.onboardingStatus;
      }
      state.isOrgCreator = action.payload?.isOrgCreator ?? false;
    },
    setExpiration: (state, action: PayloadAction<number | null>) => {
      state.expirationDate = action.payload;
    },
    setUserExists: (state, action: PayloadAction<boolean>) => {
      state.userExists = action.payload;
    },
    setOnboardingStatus: (state, action: PayloadAction<string>) => {
      state.onboardingStatus = action.payload;
    },
    setIsOrgCreator: (state, action: PayloadAction<boolean>) => {
      state.isOrgCreator = action.payload;
    },
    setIsSuperAdmin: (state, action: PayloadAction<boolean>) => {
      state.isSuperAdmin = action.payload;
      if (state.session) {
        state.session.isSuperAdmin = action.payload;
      }
    },
  },
  extraReducers(builder) {
    // Register thunk
    builder
      .addCase(register.pending, (state) => {
        state.isLoading = true;
      })
      .addCase(register.fulfilled, (state, action) => {
        handleAuthFulfilled(state, action);
        state.userExists = true; // Set userExists to true after registration
      })
      .addCase(register.rejected, handleAuthRejected);

    // Login thunk
    builder
      .addCase(login.pending, (state) => {
        state.isLoading = true;
      })
      .addCase(login.fulfilled, handleAuthFulfilled)
      .addCase(login.rejected, handleAuthFulfilled);

    // Update thunk
    builder
      .addCase(update.pending, (state) => {
        state.isLoading = true;
      })
      .addCase(update.fulfilled, handleUpdateFulfilled)
      .addCase(update.rejected, handleUpdateRejected);

    // Remove thunk
    builder
      .addCase(remove.pending, (state) => {
        state.isLoading = true;
      })
      .addCase(remove.fulfilled, handleRemoveFulfilled)
      .addCase(remove.rejected, handleRemoveRejected);

    // Forgot password thunk
    builder
      .addCase(forgotPassword.pending, (state) => {
        state.isLoading = true;
      })
      .addCase(forgotPassword.fulfilled, handleForgotPasswordFulfilled)
      .addCase(forgotPassword.rejected, handleForgotPasswordRejected);

    // set new password
    builder
      .addCase(setNewPassword.pending, (state) => {
        state.isLoading = true;
      })
      .addCase(setNewPassword.fulfilled, handleAuthFulfilled)
      .addCase(setNewPassword.rejected, handleNewPasswordRejected);
  },
});

export const {
  clearAuthState,
  setSession,
  setUserExists,
  setExpiration,
  setOnboardingStatus,
  setIsOrgCreator,
  setIsSuperAdmin,
} = authSlice.actions;
export default authSlice.reducer;
