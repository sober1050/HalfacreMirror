import {
  changePassword,
  login,
  logout,
  recoverSession,
  revokeOwnSession,
} from './session-coordinator';
export const authenticationApi = {
  me: () => recoverSession(),
  login,
  logout,
  changePassword,
  revokeSession: (id: string) => revokeOwnSession(id),
  logoutAll: () => revokeOwnSession(),
};
