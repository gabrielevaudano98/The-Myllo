export * from './defaults';

// Re-export shared constants defined at project root (constants.ts)
// so code importing from 'src/constants' (../constants) can access them.
export { ROOM_PRESETS, DEFAULT_HEIGHT, PAINT_TYPES } from '../../constants';