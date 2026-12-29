// Length limits (characters) for free text that users write at length. They
// bound request and email size, not the database: these columns are `text`.
// The request body limit in main.ts must stay well above the sum of a form's
// limits.

/** Pages a merchant writes: descriptions, lesson text, store policies, and the instructions sent after purchase. */
export const LONG_CONTENT_MAX_LENGTH = 50_000;

/** Teaching text: questions, answer keys, learners' essay answers, mentor feedback, discussion topics. */
export const TEACHING_TEXT_MAX_LENGTH = 20_000;

/** Replies in class discussions and the community, and FAQ answers. */
export const REPLY_MAX_LENGTH = 10_000;

/** Shorter prose: bios, reviews, class prerequisites, voucher terms. */
export const PROFILE_TEXT_MAX_LENGTH = 5_000;
