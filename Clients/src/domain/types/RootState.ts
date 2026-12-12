// Define the RootState type
export type RootState = {
  auth: {
    authToken: string;
    user: string;
    userExists: boolean;
    isLoading: boolean;
    success: boolean | null;
    message: string | null;
    expirationDate: number | null;
  };
  ui: unknown;
  files: unknown;
};
