import { createContext, useContext } from 'react';

/**
 * «Stati e richiami» in Impostazioni: false hides next steps, reminders and quote states in the whole app.
 * It only hides: sends, versions and states are recorded as always, and come back when it is turned on.
 */
export const CrmContext = createContext(true);
export const useCrm = () => useContext(CrmContext);
