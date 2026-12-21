// The largest attachment the program writes or reads back as a data URL. Shared by main,
// which enforces it, and the window, which refuses a larger drop before reading its bytes
// (review 2026-12-21: a dropped multi-gigabyte model would otherwise be read whole first).
export const MAX_ATTACHMENT_BYTES = 32 * 1024 * 1024
