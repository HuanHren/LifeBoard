/** Capacity shared by local creation, document validation, and portable import limits. */
export const durableLimits = Object.freeze({
  tasks: 10_000,
  countdowns: 2_000,
  bookmarks: 10_000,
  favoriteCities: 500,
})

export const durableLimitMessages = Object.freeze({
  tasks: 'The task limit was reached. Permanently delete an old task before adding a new one.',
  countdowns: 'The countdown limit was reached. Remove an old countdown before adding a new one.',
  bookmarks: 'The bookmark limit was reached. Remove an old bookmark before adding a new one.',
})
