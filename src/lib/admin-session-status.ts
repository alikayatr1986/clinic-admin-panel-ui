import { createContext, useContext } from 'react';

export const AdminSessionSuspendedContext = createContext(false);

export function useAdminSessionSuspended(): boolean {
  return useContext(AdminSessionSuspendedContext);
}
