// UI state shared by the Settings cards. It lives outside every card so a
// repaint keeps a half-typed form, and each card edits only its own fields.

export const ui = {
  accountEdit: null,
  // A new account's draft lives here so changing the type (which repaints the
  // card) does not wipe the name, code or balance already typed.
  accountDraft: null,
  customDraft: { class: 'asset', name: '', error: '' },
  identityId: null,
  error: '',
  notice: '',
  // A save is in flight: a second click must not commit the row twice.
  saving: false,
  month: '',
  connectionTest: null,
  audit: null,
  starterNotice: '',
  // The recode card repaints after a prefix changes, so its fields live here.
  recodeDraft: null,
  // A category being edited, and a new one's draft; both survive a repaint so
  // a validation message does not clear what was typed.
  categoryEdit: null,
  categoryDraft: null,
  // How many local rows a switch back to a server would queue.
  queuePlan: null,
  routeQuery: '',
};
