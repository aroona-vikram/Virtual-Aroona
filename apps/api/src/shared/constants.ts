/**
 * Similarity score below this threshold is considered "low confidence".
 * Used by both the analytics controller (for reporting) and the chat service
 * (for handoff triggering) — single source of truth.
 */
export const LOW_CONFIDENCE_THRESHOLD = 0.4;

/**
 * Keywords/phrases that indicate the user wants to contact Aroona directly.
 * Lowercased for case-insensitive matching.
 */
export const HANDOFF_PHRASES = [
  'talk to the real',
  'talk to aroona',
  'speak to aroona',
  'contact her',
  'contact aroona',
  'reach her',
  'reach aroona',
  'speak to a human',
  'talk to a human',
  'talk to a person',
  'speak to a person',
  'get in touch',
  'connect with her',
  'connect with aroona',
  'i want to reach',
  'how do i contact',
  'email aroona',
  'email her',
  'message aroona',
  'message her directly',
  'leave my details',
  'leave my contact',
];
