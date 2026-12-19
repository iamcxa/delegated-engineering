const bannerCss = `
.subspace-web-review-shell .review-edit-invite {
  flex: none; display: grid; grid-template-columns: minmax(0, 1fr) auto 36px; align-items: center; gap: 10px 12px;
  margin: 0 calc(-1 * clamp(20px, 2vw, 24px)); padding: 10px 14px 10px 18px;
  border-bottom: 1px solid var(--line); background: color-mix(in oklab, var(--accent) 10%, var(--bg-raise));
  color: var(--fg); font: 13px/18px var(--font-read);
}
.review-edit-invite p { margin: 0; overflow-wrap: anywhere; }
.review-edit-invite .review-edit-invite-title { font-weight: 700; font-size: 15px; line-height: 20px; }
.review-edit-invite .review-edit-invite-detail, .review-edit-invite .review-edit-invite-expiry { color: var(--fg-dim); }
.review-edit-invite .review-edit-invite-expiry { font-size: 12px; }
.review-edit-invite .review-edit-invite-identity { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin-top: 6px; }
.review-edit-invite .review-edit-invite-identity p { color: var(--fg-dim); }
.subspace-web-review-shell .review-edit-invite-identity .subspace-web-rh-btn { font-weight: 550; }
.review-edit-invite .review-edit-invite-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
.subspace-web-review-shell .review-edit-invite .subspace-web-rh-btn[data-review-primary-action] { font-weight: 700; }
.subspace-web-review-shell .review-edit-invite .review-edit-invite-close {
  display: grid; place-items: center; width: 36px; height: 36px;
  padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--fg-dim); font-size: 22px;
}
.subspace-web-review-shell .review-edit-invite .review-edit-invite-close:hover { background: var(--bg-inset); color: var(--fg); }
.review-edit-invite [hidden] { display: none; }
@media (max-width: 800px) {
  .subspace-web-review-shell .review-edit-invite {
    grid-template-columns: minmax(0, 1fr) 44px; gap: 6px 8px; margin: 0; padding: 8px 12px;
  }
  .review-edit-invite .review-edit-invite-actions { grid-row: 2; grid-column: 1 / -1; }
  .subspace-web-review-shell .review-edit-invite .review-edit-invite-close {
    grid-row: 1; grid-column: 2; align-self: start; width: 44px; height: 44px;
  }
  .subspace-web-review-shell .review-edit-invite .subspace-web-rh-btn { min-height: 44px; }
}
`;

const notices = {
  INVITATION_NOT_FOUND: 'Ask the owner for a complete edit invitation.',
  INVITATION_USED: 'Another account already accepted this invitation. Ask the owner for a new link.',
  INVITATION_REMOVED: 'The owner removed this invitation or its access.',
  INVITATION_EXPIRED: 'This invitation expired. Ask the owner for a new link.',
  BRIEFING_UNAVAILABLE: 'This briefing is no longer available.',
  INVITATION_CHANGED_RETRY: 'The invitation changed while you were accepting it. Try again.',
};

export function createEditInvitation(code, { forget, signIn, switchAccount, onAccepted }) {
  const room = location.pathname;
  const node = (tag, className, text = '') => {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  };
  const button = (label, className = 'subspace-web-rh-btn') => {
    const control = node('button', className, label);
    control.type = 'button';
    return control;
  };
  const banner = node('section', 'review-edit-invite');
  banner.setAttribute('aria-label', 'Edit invitation');
  const style = node('style', '', bannerCss);
  const words = node('div', 'review-edit-invite-words');
  const title = node('p', 'review-edit-invite-title', 'Edit invitation');
  const detail = node('p', 'review-edit-invite-detail', 'Checking invitation…');
  detail.setAttribute('role', 'status');
  const expiry = node('p', 'review-edit-invite-expiry');
  expiry.hidden = true;
  const identity = node('div', 'review-edit-invite-identity');
  identity.hidden = true;
  const signedIn = node('p', 'review-edit-invite-account');
  const switcher = button('Switch account');
  switcher.dataset.reviewOutlineAction = '';
  switcher.addEventListener('click', switchAccount);
  identity.append(signedIn, switcher);
  words.append(title, detail, expiry, identity);
  const actions = node('div', 'review-edit-invite-actions');
  actions.hidden = true;
  const primary = button('');
  primary.dataset.reviewOutlineAction = '';
  primary.dataset.reviewPrimaryAction = '';
  actions.append(primary);
  const close = button('×', 'review-edit-invite-close');
  close.setAttribute('aria-label', 'Dismiss edit invitation');

  // The banner sits in the Room's layout below its header, beside the readable briefing.
  banner.append(style, words, actions, close);
  let dismissed = false;
  function dismiss() {
    dismissed = true;
    forget();
    const header = banner.previousElementSibling;
    const hadFocus = banner.contains(document.activeElement);
    banner.remove();
    if (hadFocus) header?.querySelector('.subspace-web-rh-share-btn')?.focus({ preventScroll: true });
  }
  close.addEventListener('click', dismiss);

  async function request(action) {
    const response = await fetch(room + '/invite', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, code }),
    });
    return { status: response.status, body: await response.json() };
  }

  function setAction(label, onClick) {
    primary.textContent = label;
    primary.onclick = onClick;
    actions.hidden = false;
  }

  function showAccount(name) {
    signedIn.textContent = name ? 'Signed in as ' + name + '.' : '';
    identity.hidden = !name;
  }

  function showUnavailable(code) {
    title.textContent = 'Edit invitation unavailable';
    detail.textContent = notices[code] ?? 'The invitation could not be checked.';
    expiry.hidden = true;
    showAccount(null);
    actions.hidden = true;
    if (code === 'INVITATION_USED') setAction('Switch account', switchAccount);
  }

  async function accept() {
    primary.disabled = switcher.disabled = close.disabled = true;
    try {
      const { status, body } = await request('accept');
      if (status === 200 && body.room === room) {
        dismiss();
        await onAccepted();
      } else if (status === 401) {
        detail.textContent = 'Sign in again to accept this invitation.';
        showAccount(null);
        setAction('Sign in to accept', signIn);
      } else if (status === 410 || body.code === 'INVITATION_USED') {
        showUnavailable(body.code);
      } else {
        detail.textContent = notices[body.code] ?? 'The invitation could not be accepted. Try again.';
      }
    } catch {
      detail.textContent = 'The invitation could not be accepted. Try again.';
    } finally {
      primary.disabled = switcher.disabled = close.disabled = false;
    }
  }

  async function load() {
    primary.disabled = true;
    try {
      const { status, body } = await request('preview');
      if (dismissed) return;
      if (status !== 200) {
        showUnavailable(body.code);
      } else if (body.canOpen) {
        dismiss();
      } else {
        title.textContent = body.inviter + ' invited you to edit';
        detail.textContent = 'Accept to edit workflows and save new versions.';
        showAccount(body.accountName);
        if (!body.claimed && Number.isFinite(body.expires)) {
          expiry.textContent = 'Accept by ' + new Intl.DateTimeFormat(document.documentElement.lang, {
            dateStyle: 'medium', timeStyle: 'short',
          }).format(body.expires);
          expiry.hidden = false;
        }
        if (body.accountName) setAction('Accept invitation', accept);
        else setAction('Sign in to accept', signIn);
      }
    } catch {
      if (dismissed) return;
      detail.textContent = 'The invitation could not be loaded.';
      setAction('Try again', load);
    } finally {
      primary.disabled = false;
    }
  }

  void load();
  return {
    attach(root) {
      if (!dismissed) root.querySelector('.subspace-web-rh')?.after(banner);
    },
  };
}
