import { useSession } from '../contexts/SessionContext';

export const useAuth = () => {
  const { session, isLoading, userId, workspaceId } = useSession();
  // A verified session, or (offline cold start) the last identity verified on this device opening
  // its own local archive. Every remote operation still verifies the session first.
  const isAuthenticated = !!userId;

  return {
    isAuthenticated,
    isLoading,
    userId,
    workspaceId,
    session,
  };
};