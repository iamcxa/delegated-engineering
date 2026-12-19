const errorText = Object.freeze({
  INVITATION_OWNER_REQUIRED: 'Sign in as the briefing owner to manage co-writers.',
  INVITATION_CHANGED_RETRY: 'Invitations changed. Please try again.',
});

const actionStyles = `
.subspace-web-review-shell [data-co-writer-panel] button[data-review-outline-action] {
  font-weight: 550;
}
.subspace-web-review-shell [data-co-writer-panel] button[data-review-primary-action] {
  font-weight: 700;
}
`;

export function mountCoWriters(root, request, ownerName, presentation) {
  const section = root.querySelector('.subspace-web-rh-invite-section');
  const trigger = root.querySelector('.subspace-web-rh-share-btn');
  const sheet = section?.closest('[data-share]');
  if (!sheet || !trigger) return () => {};
  const document = root.ownerDocument;
  const win = document.defaultView;
  const controller = new AbortController();
  const listener = { signal: controller.signal };
  const element = (tag, words) => {
    const node = document.createElement(tag);
    if (words) node.textContent = words;
    return node;
  };
  const button = (words) => {
    const control = element('button', words);
    control.type = 'button';
    control.className = 'subspace-web-rh-btn';
    control.dataset.reviewOutlineAction = '';
    return control;
  };
  const invite = button('Invite to edit');
  const confirmLabel = 'Create & copy invitation';
  const confirm = button(confirmLabel);
  const cancel = button('Cancel');
  const confirmation = element('div');
  confirmation.className = 'review-share-invite-confirmation';
  confirmation.id = sheet.id + '-invite-confirmation';
  confirmation.hidden = true;
  invite.setAttribute('aria-controls', confirmation.id);
  invite.setAttribute('aria-expanded', 'false');
  const consequence = element('p', 'The first person to sign in and accept can edit workflows on this page and save new versions.');
  consequence.id = sheet.id + '-invite-consequence';
  consequence.tabIndex = -1;
  confirm.setAttribute('aria-describedby', consequence.id);
  const confirmationActions = element('div');
  confirmationActions.className = 'review-share-invite-actions';
  confirmationActions.append(cancel, confirm);
  confirmation.append(consequence, confirmationActions);
  const inviteFeedback = element('div');
  inviteFeedback.dataset.reviewCopyFeedback = 'invite';
  const status = element('p');
  status.className = 'review-share-status';
  status.setAttribute('role', 'status');
  const link = element('input');
  link.className = 'subspace-web-rh-link';
  link.type = 'url';
  link.readOnly = true;
  link.hidden = true;
  link.setAttribute('aria-label', 'Co-writer invitation link');
  link.addEventListener('focus', () => link.select(), listener);
  const people = element('ul');
  people.className = 'review-share-people';
  people.setAttribute('aria-label', 'People with edit access');
  const pending = element('ul');
  pending.className = 'review-share-people';
  pending.setAttribute('aria-label', 'Pending invitations');
  const pendingGroup = element('div');
  pendingGroup.className = 'review-share-pending';
  pendingGroup.append(element('h4', 'Pending invitations'), pending);
  pendingGroup.hidden = true;
  const editHead = element('div');
  editHead.className = 'review-share-heading';
  editHead.append(element('h3', 'Editing access'), invite);
  section.replaceChildren(element('style', actionStyles), editHead, confirmation, inviteFeedback, status, link, people, pendingGroup);

  const reading = sheet.querySelector('.subspace-web-rh-access-section');
  const readingHead = element('div');
  readingHead.className = 'review-share-heading';
  const readingTitle = element('h3', 'Viewing access');
  const readingScope = element('p', 'Anyone with this link can view this page and its files.');
  readingScope.id = sheet.id + '-viewing-access';
  readingScope.className = 'review-share-page-scope';
  const readingDeadline = element('p');
  readingDeadline.className = 'subspace-web-rh-access-until';
  const locale = document.documentElement.lang || undefined;
  const expiresAt = Date.parse(presentation?.linkExpiresAt);
  if (presentation?.lifetime === 'dated' && Number.isFinite(expiresAt)) {
    readingDeadline.textContent = 'Expires ' + new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(expiresAt);
  }
  const copy = sheet.querySelector('.subspace-web-rh-share-foot button:first-child');
  copy.querySelector('span').textContent = 'Copy page link';
  copy.setAttribute('aria-describedby', readingScope.id);
  copy.dataset.reviewOutlineAction = '';
  readingHead.append(readingTitle, copy);
  const manualPageLink = reading.querySelector('.subspace-web-rh-link');
  manualPageLink.hidden = true;
  const copyFeedback = sheet.querySelector('.subspace-web-rh-band');
  const briefingFeedback = element('div');
  briefingFeedback.dataset.reviewCopyFeedback = 'briefing';
  briefingFeedback.append(copyFeedback);
  reading.replaceChildren(readingHead, readingScope, readingDeadline, briefingFeedback, manualPageLink);
  sheet.querySelector('.subspace-web-rh-share-note').remove();
  section.before(reading);
  sheet.removeAttribute('aria-describedby');

  const comments = sheet.querySelector('.subspace-web-rh-comments');
  const commentsSettings = element('details');
  commentsSettings.className = 'review-share-comments';
  commentsSettings.append(element('summary', 'Comment visibility'), ...Array.from(comments.children).slice(1));
  comments.replaceChildren(commentsSettings);
  const done = sheet.querySelector('.subspace-web-rh-share-foot button');
  done.removeAttribute('data-primary');
  done.dataset.reviewOutlineAction = '';
  sheet.dataset.coWriterPanel = '';

  let rosterRequest = 0;
  let shareGeneration = 0;
  let creationId;
  const creationKey = 'compass-invite-creation:' + win.location.pathname;
  const expiry = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium', timeStyle: 'short',
  });

  function person(name, role, invitation) {
    const row = element('li');
    row.className = 'review-share-person';
    const mark = element('span', invitation?.state === 'pending' ? '↗' : Array.from(name)[0]?.toUpperCase());
    mark.className = 'review-share-avatar';
    mark.setAttribute('aria-hidden', 'true');
    const label = element('span', name);
    label.className = 'review-share-person-name';
    const roleLabel = element('span', role);
    roleLabel.className = 'review-share-role';
    const words = element('div');
    words.append(label, roleLabel);
    row.append(mark, words);
    if (invitation) {
      const isMember = invitation.state === 'accepted';
      const manage = element('details');
      manage.className = 'review-share-manage';
      manage.setAttribute('name', sheet.id + '-members');
      const more = element('summary', '⋯');
      more.setAttribute('aria-label', isMember ? 'Manage ' + name : 'Manage pending invitation');
      const remove = button(isMember ? 'Remove editing access' : 'Cancel invitation');
      remove.addEventListener('click', () => act(remove, async () => {
        const result = await request({ action: 'invite-remove', invitationId: invitation.id });
        if (result.status !== 200) throw new Error(errorText[result.body.code] ?? 'Could not remove this access.');
        link.hidden = true;
        link.value = '';
        status.textContent = isMember ? name + ' can no longer edit workflows.' : 'Invitation canceled.';
        await refresh();
        invite.focus();
      }), listener);
      manage.append(more, remove);
      row.append(manage);
    }
    return row;
  }

  async function refresh() {
    const requestNumber = ++rosterRequest;
    const { status: code, body } = await request({ action: 'invite-list' });
    if (controller.signal.aborted || requestNumber !== rosterRequest) return;
    if (code !== 200) throw new Error(errorText[body.code] ?? 'Could not read the co-writer list.');
    const accepted = body.invitations.filter(item => item.state === 'accepted');
    people.replaceChildren(person(ownerName?.() ?? 'You', 'Owner'),
      ...accepted.map(item => person(item.name, 'Co-writer', item)));
    const waiting = body.invitations.filter(item => item.state === 'pending').reverse();
    pendingGroup.hidden = waiting.length === 0;
    pending.replaceChildren(...waiting.map(item =>
      person('Edit invitation', 'Accept by ' + expiry.format(item.expires), item)));
  }

  async function act(control, operation) {
    control.disabled = true;
    try { await operation(); }
    catch (error) { status.textContent = error instanceof Error ? error.message : 'Try again.'; }
    finally { control.disabled = false; }
  }

  function openConfirmation(open) {
    confirmation.hidden = !open;
    invite.hidden = open;
    invite.setAttribute('aria-expanded', String(open));
    copy.toggleAttribute('data-review-primary-action', !open);
    confirm.toggleAttribute('data-review-primary-action', open);
  }
  invite.addEventListener('click', () => {
    openConfirmation(true);
    consequence.focus();
  }, listener);
  cancel.addEventListener('click', () => {
    openConfirmation(false);
    invite.focus();
  }, listener);

  function invitationOperation() {
    if (!creationId) {
      try { creationId = win.sessionStorage.getItem(creationKey); } catch {}
    }
    if (!creationId) {
      creationId = win.crypto.randomUUID();
      try { win.sessionStorage.setItem(creationKey, creationId); } catch {}
    }
    return creationId;
  }

  function clearInvitationOperation() {
    creationId = null;
    try { win.sessionStorage.removeItem(creationKey); } catch {}
  }

  confirm.addEventListener('click', async () => {
    if (copy.disabled) {
      status.textContent = 'Wait for the page link to finish copying.';
      return;
    }
    const generation = shareGeneration;
    const isCurrent = () => !controller.signal.aborted && generation === shareGeneration &&
      trigger.getAttribute('aria-expanded') === 'true';
    const confirmHadFocus = document.activeElement === confirm;
    let restoreFocus = false;
    copy.disabled = cancel.disabled = invite.disabled = true;
    confirm.textContent = 'Creating…';
    await act(confirm, async () => {
      const operationId = invitationOperation();
      const result = await request({ action: 'invite-create', operationId }).catch(() => {
        throw new Error('Could not confirm the invitation. Try again.');
      });
      if (controller.signal.aborted) return;
      if (result.status === 409 && result.body.code === 'INVITATION_ALREADY_CREATED') {
        await refresh();
        if (controller.signal.aborted) return;
        clearInvitationOperation();
        openConfirmation(false);
        status.textContent = 'This invitation was already created. Check Pending invitations before creating a new link.';
        if (isCurrent()) restoreFocus = true;
        return;
      }
      if (result.status !== 201) throw new Error(errorText[result.body.code] ?? 'Could not create the invitation.');
      clearInvitationOperation();
      openConfirmation(false);
      status.textContent = '';
      try {
        if (isCurrent()) {
          await win.navigator.clipboard.writeText(result.body.url);
          link.hidden = true;
          link.value = '';
          if (isCurrent()) {
            section.dispatchEvent(new Event('review-edit-invite-copied'));
            restoreFocus = true;
          }
        } else {
          showManualInvite(result.body.url);
        }
      } catch {
        showManualInvite(result.body.url);
        if (isCurrent()) link.focus();
      }
      await refresh();
    });
    copy.disabled = cancel.disabled = invite.disabled = false;
    confirm.textContent = confirmLabel;
    if (!isCurrent()) return;
    if (restoreFocus) invite.focus();
    else if (confirmHadFocus && !confirmation.hidden && document.activeElement === document.body) confirm.focus();
  }, listener);

  function showManualInvite(url) {
    link.value = url;
    link.hidden = false;
    status.textContent = 'Copy this edit invitation manually.';
  }

  function refreshIfOpen() {
    if (trigger.getAttribute('aria-expanded') !== 'true') {
      shareGeneration++;
      openConfirmation(false);
      for (const menu of sheet.querySelectorAll('.review-share-manage[open]')) menu.open = false;
      return;
    }
    if (!section.hidden) void refresh().catch(error => { status.textContent = error.message; });
  }
  const observer = new MutationObserver(refreshIfOpen);
  observer.observe(trigger, { attributes: true, attributeFilter: ['aria-expanded'] });
  openConfirmation(false);
  refreshIfOpen();
  return () => {
    observer.disconnect();
    controller.abort();
    delete trigger.dataset.coWriterShare;
  };
}
