import { useSession } from '../contexts/SessionContext';

export const useAuth = () => {
  const { session, isLoading, userId, workspaceId } = useSession();
  const isAuthenticated = !!session;

  return {
    isAuthenticated,
    isLoading,
    userId,
    workspaceId,
    session,
  };
};