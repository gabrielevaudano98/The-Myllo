// Shared between the customer page and the app (src/services/shareLinks.ts). Constants only.

/** localStorage key set on the device that creates links: the page never counts its opens (R-30). */
export const CREATOR_FLAG = 'myllo:share-creator';
/** Path of the customer page; the token goes in the fragment. */
export const CLIENT_PATH = '/c/';
