import type { CalculatedRoom } from '../../types.ts';

/**
 * Room notes (#80). Two audiences:
 * - `internalNotes`: never leave the app (PDF, remote translation, email attachment).
 * - `clientNotes`: printed in the PDF under the room, but only when `clientNotesReviewed` is true.
 *
 * Legacy rule: before #80 the client note was labelled "visible only on screen" and was never exported.
 * A saved room with a client note and no `clientNotesReviewed` flag is therefore treated as internal
 * until the user opens the room and explicitly confirms publication. Notes written after #80 are
 * flagged as reviewed on save because the form states that they appear in the PDF.
 */
export const INTERNAL_NOTE_LABEL = 'Note interne — non vanno nel PDF';
export const CLIENT_NOTE_LABEL = 'Note per il cliente — compaiono nel PDF';
export const PENDING_NOTE_LABEL = 'Note da rivedere — non vanno nel PDF finché non confermate';

type RoomNotes = Pick<CalculatedRoom, 'clientNotes' | 'clientNotesReviewed'>;

export const hasPendingClientNote = (room: RoomNotes) =>
  Boolean(room.clientNotes?.trim()) && room.clientNotesReviewed !== true;

/** The only room note allowed into the PDF, its translation request and the emailed attachment. */
export const publicRoomNote = (room: RoomNotes): string =>
  room.clientNotesReviewed === true ? room.clientNotes?.trim() ?? '' : '';
