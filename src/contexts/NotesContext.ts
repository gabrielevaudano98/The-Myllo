import { createContext, useContext } from 'react';

/** «Note e attività» in Impostazioni: false hides notes and tasks in the whole app. Nothing is deleted. */
export const NotesContext = createContext(true);
export const useNotesShown = () => useContext(NotesContext);
