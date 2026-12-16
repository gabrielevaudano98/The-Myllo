import { useSession } from '../contexts/SessionContext';

export const useAuth = () => {
  const { session, isLoading, userId } = useSession();
  const isAuthenticated = !!session;

  return {
    isAuthenticated,
    isLoading,
    userId,
    session,
  };
};