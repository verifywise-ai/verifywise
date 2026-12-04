import { store } from "../redux/store";

/**
 * Headers for the public AI Trust Centre requests. A signed-in user's token is
 * sent along so the organization's own people can preview a trust centre that
 * is hidden from the public; anonymous visitors send nothing.
 */
export const trustCentreAuthHeaders = (): Record<string, string> => {
  const token = store.getState()?.auth?.authToken;
  return token ? { Authorization: `Bearer ${token}` } : {};
};
