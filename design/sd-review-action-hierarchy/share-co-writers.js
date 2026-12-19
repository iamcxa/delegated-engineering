const errorText = Object.freeze({
  INVITATION_OWNER_REQUIRED: 'Sign in as the briefing owner to manage co-writers.',
  INVITATION_CHANGED_RETRY: 'Invitations changed. Please try again.',
});

const COPY_CONFIRMATION_MS = 2000;
const POINTER_EXIT_MS = 350;

const actionStyles = `
@media (min-width: 801px) {
  .subspace-web-review-shell:has(.subspace-web-rh-sheet[data-co-writer-panel]:not([hidden])) .subspace-web-artifact-frame { pointer-events: none; }
}
.subspace-web-review-shell .subspace-web-rh-sheet[data-co-writer-panel] .subspace-web-rh-sheet-head { padding-bottom: 8px; }
.subspace-web-review-shell .subspace-web-rh-sheet[data-co-writer-panel] .review-share-copy-status { padding: 0 18px 6px; min-height: 30px; flex: none; }
.subspace-web-review-shell .subspace-web-rh-sheet[data-co-writer-panel] .review-share-copy-status > .subspace-web-rh-band {
  margin: 0; padding: 0; gap: 7px; min-height: 24px; background: transparent;
}
.subspace-web-review-shell .subspace-web-rh-sheet[data-co-writer-panel] .review-share-copy-status .subspace-web-rh-band strong { color: var(--fg); font-size: 13px; }
.subspace-web-review-shell .subspace-web-rh-sheet[data-co-writer-panel] .review-share-copy-status .subspace-web-rh-band-mark {
  width: 20px; height: 20px; color: var(--accent-strong); background: transparent;
}
.subspace-web-review-shell .subspace-web-rh-sheet[data-co-writer-panel] .review-share-copy-status [data-state="failed"] .subspace-web-rh-band-mark { color: var(--reject); }
.subspace-web-review-shell .review-share-copy-status .subspace-web-rh-band-words span { display: none; }
.subspace-web-review-shell .review-share-copy-status .subspace-web-rh-band-flip { animation-name: review-share-copy-flip; }
@keyframes review-share-copy-flip {
  0%, 100% { transform: rotateX(0); }
  48% { transform: rotateX(88deg); }
  52% { transform: rotateX(-88deg); }
  78% { transform: rotateX(8deg); }
}
.subspace-web-review-shell .subspace-web-rh-sheet[data-co-writer-panel] .subspace-web-rh-sheet-body > section { padding: 8px 18px 12px; }
.subspace-web-review-shell [data-co-writer-panel] .review-share-action-row {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px;
}
.subspace-web-review-shell [data-co-writer-panel] .review-share-action-row button { min-height: 44px; min-width: 0; padding-inline: 10px; }
.subspace-web-review-shell [data-co-writer-panel] .review-share-action-row button[data-review-copy-page] {
  display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 550;
}
.subspace-web-review-shell [data-co-writer-panel] .review-share-action-row button[data-review-copy-page] svg { width: 13px; height: 13px; flex: none; }
.subspace-web-review-shell [data-co-writer-panel] .review-share-action-row button[data-review-primary-action] { font-weight: 700; }
.subspace-web-review-shell [data-co-writer-panel] .review-share-page-info { display: grid; gap: 3px; }
.subspace-web-review-shell [data-co-writer-panel] .review-share-page-info .subspace-web-rh-access-until:empty { display: none; }
.subspace-web-review-shell [data-co-writer-panel] .review-share-invitation-scope { margin-top: 3px; }
.subspace-web-review-shell .subspace-web-rh-sheet[data-co-writer-panel] .subspace-web-rh-sheet-body > .review-share-settings { padding-block: 3px; }
.subspace-web-review-shell [data-co-writer-panel] .review-share-settings-label { display: flex; flex-wrap: wrap; align-items: baseline; gap: 1px 8px; }
.subspace-web-review-shell [data-co-writer-panel] .review-share-settings-count { color: var(--fg-dim); font-size: 12px; }
.subspace-web-review-shell [data-co-writer-panel] .review-share-settings-count:empty { display: none; }
.subspace-web-review-shell [data-co-writer-panel] .review-share-settings > details[open] > summary { border-bottom: 1px solid var(--line-soft); }
.subspace-web-review-shell [data-co-writer-panel] .review-share-settings h3 { margin-top: 9px; }
.subspace-web-review-shell [data-co-writer-panel] .review-share-settings .subspace-web-rh-comments {
  border-block-start: 1px solid var(--line-soft); margin-block-start: 8px; padding: 8px 0 0;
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
  const inviteLabel = 'Create & copy';
  const invite = button(inviteLabel);
  invite.dataset.reviewPrimaryAction = '';
  invite.setAttribute('aria-label', 'Create & copy edit invitation');
  const consequence = element('p', 'The first signed-in person to accept can edit workflows and save new versions.');
  consequence.className = 'review-share-page-scope review-share-invitation-scope';
  consequence.id = sheet.id + '-invite-consequence';
  invite.setAttribute('aria-describedby', consequence.id);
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
  editHead.className = 'review-share-action-row';
  editHead.append(element('h3', 'Edit invitation'), invite);
  section.replaceChildren(element('style', actionStyles), editHead, consequence, status, link);

  const reading = sheet.querySelector('.subspace-web-rh-access-section');
  const readingRow = element('div');
  readingRow.className = 'review-share-action-row';
  const readingInfo = element('div');
  readingInfo.className = 'review-share-page-info';
  const readingScope = element('p', 'Anyone with the page link can view this briefing and its files.');
  readingScope.id = sheet.id + '-viewing-access';
  readingScope.className = 'review-share-page-scope';
  const readingDeadline = element('p');
  readingDeadline.className = 'subspace-web-rh-access-until';
  const locale = document.documentElement.lang || undefined;
  const expiresAt = Date.parse(presentation?.linkExpiresAt);
  if (presentation?.lifetime === 'dated' && Number.isFinite(expiresAt)) {
    readingDeadline.textContent = 'Expires ' + new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(expiresAt);
  }
  const footer = sheet.querySelector('.subspace-web-rh-share-foot');
  const copy = footer.querySelector('button:first-child');
  copy.querySelector('span').textContent = 'Copy page link';
  copy.setAttribute('aria-describedby', readingScope.id);
  copy.dataset.reviewOutlineAction = '';
  copy.dataset.reviewCopyPage = '';
  readingInfo.append(readingScope, readingDeadline);
  readingRow.append(readingInfo, copy);
  const manualPageLink = reading.querySelector('.subspace-web-rh-link');
  manualPageLink.hidden = true;
  const copyFeedback = sheet.querySelector('.subspace-web-rh-band');
  const copyResult = element('div');
  copyResult.className = 'review-share-copy-status';
  copyResult.append(copyFeedback);
  sheet.querySelector('.subspace-web-rh-sheet-body').before(copyResult);
  reading.replaceChildren(readingRow, manualPageLink);
  footer.remove();
  sheet.querySelector('.subspace-web-rh-share-note').remove();
  section.before(reading);
  sheet.removeAttribute('aria-describedby');

  const comments = sheet.querySelector('.subspace-web-rh-comments');
  comments.firstElementChild?.remove();
  const settings = element('section');
  settings.className = 'review-share-settings';
  const settingsDetails = element('details');
  settingsDetails.className = 'review-share-comments';
  const settingsSummary = element('summary');
  const settingsLabel = element('span');
  settingsLabel.className = 'review-share-settings-label';
  const settingsCount = element('span');
  settingsCount.className = 'review-share-settings-count';
  settingsLabel.append(element('strong', 'Manage sharing'), settingsCount);
  settingsSummary.append(settingsLabel);
  settingsDetails.append(settingsSummary, element('h3', 'Editing access'), people, pendingGroup, comments);
  settings.append(settingsDetails);
  section.after(settings);
  const syncSettingsVisibility = () => {
    settings.hidden = section.hidden;
    if (settings.hidden) settingsDetails.open = false;
  };
  const visibilityObserver = new MutationObserver(syncSettingsVisibility);
  visibilityObserver.observe(section, { attributes: true, attributeFilter: ['hidden'] });
  syncSettingsVisibility();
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
        settingsSummary.focus({ preventScroll: true });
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
    settingsCount.textContent = [
      accepted.length ? accepted.length + (accepted.length === 1 ? ' co-writer' : ' co-writers') : '',
      waiting.length ? waiting.length + ' pending' : '',
    ].filter(Boolean).join(' · ');
  }

  async function act(control, operation) {
    control.disabled = true;
    try { await operation(); }
    catch (error) { status.textContent = error instanceof Error ? error.message : 'Try again.'; }
    finally { control.disabled = false; }
  }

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

  invite.addEventListener('click', async () => {
    if (copy.disabled) {
      status.textContent = 'Wait for the page link to finish copying.';
      return;
    }
    const generation = shareGeneration;
    const isCurrent = () => !controller.signal.aborted && generation === shareGeneration &&
      trigger.getAttribute('aria-expanded') === 'true';
    const hadFocus = document.activeElement === invite;
    copy.disabled = true;
    invite.textContent = 'Creating…';
    await act(invite, async () => {
      const operationId = invitationOperation();
      const result = await request({ action: 'invite-create', operationId }).catch(() => {
        throw new Error('Could not create the invitation. Try again.');
      });
      if (controller.signal.aborted) return;
      if (result.status === 409 && result.body.code === 'INVITATION_ALREADY_CREATED') {
        await refresh();
        if (controller.signal.aborted) return;
        clearInvitationOperation();
        status.textContent = 'This invitation was already created. Check Pending invitations before creating a new link.';
        return;
      }
      if (result.status !== 201) throw new Error(errorText[result.body.code] ?? 'Could not create the invitation.');
      clearInvitationOperation();
      status.textContent = '';
      try {
        if (isCurrent()) {
          await win.navigator.clipboard.writeText(result.body.url);
          link.hidden = true;
          link.value = '';
          if (isCurrent()) {
            section.dispatchEvent(new Event('review-edit-invite-copied'));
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
    copy.disabled = false;
    invite.textContent = inviteLabel;
    if (isCurrent() && hadFocus && document.activeElement === document.body) invite.focus();
  }, listener);

  function showManualInvite(url) {
    link.value = url;
    link.hidden = false;
    status.textContent = 'Copy this edit invitation manually.';
  }

  let mouseOpened = false;
  let pointerType;
  let mousePoint;
  let overSheet = false;
  let overTrigger = false;
  let entered = false;
  let dismissTimer;
  const isOpen = () => trigger.getAttribute('aria-expanded') === 'true';
  function clearDismiss() {
    win.clearTimeout(dismissTimer);
  }
  function canDismiss() {
    const active = document.activeElement;
    const keyboardFocus = active !== sheet && sheet.contains(active) && active.matches(':focus-visible');
    return mouseOpened && isOpen() && !keyboardFocus && !overSheet &&
      (!entered || !overTrigger) && copyFeedback.dataset.state === 'copied' &&
      !copyFeedback.classList.contains('subspace-web-rh-band-flip') && !settingsDetails.open &&
      !copy.disabled && !invite.disabled && manualPageLink.hidden && link.hidden && !status.textContent;
  }
  function scheduleDismiss() {
    clearDismiss();
    if (!canDismiss()) return;
    dismissTimer = win.setTimeout(() => {
      if (canDismiss()) sheet.dispatchEvent(new Event('review-share-auto-dismiss'));
    }, entered ? POINTER_EXIT_MS : COPY_CONFIRMATION_MS);
  }
  function pointerIsOver(element) {
    if (!mousePoint) return false;
    const { left, top, right, bottom } = element.getBoundingClientRect();
    return mousePoint.x >= left && mousePoint.x < right && mousePoint.y >= top && mousePoint.y < bottom;
  }
  function refreshPointer() {
    if (!mouseOpened || !isOpen()) return;
    const inSheet = pointerIsOver(sheet);
    const inTrigger = pointerIsOver(trigger);
    if (inSheet === overSheet && inTrigger === overTrigger) return;
    overSheet = inSheet;
    overTrigger = inTrigger;
    entered ||= inSheet;
    scheduleDismiss();
  }
  trigger.addEventListener('pointerdown', event => { pointerType = event.pointerType; }, listener);
  trigger.addEventListener('click', event => {
    if (!isOpen()) {
      mouseOpened = event.detail > 0 && (event.pointerType || pointerType) === 'mouse';
      mousePoint = mouseOpened ? { x: event.clientX, y: event.clientY } : undefined;
      entered = false;
    }
    pointerType = undefined;
  }, { ...listener, capture: true });
  sheet.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse') entered = true;
    else mouseOpened = false;
    clearDismiss();
  }, listener);
  sheet.addEventListener('keydown', () => {
    mouseOpened = false;
    clearDismiss();
  }, { ...listener, capture: true });
  document.addEventListener('pointermove', event => {
    if (!mouseOpened || event.pointerType !== 'mouse') return;
    mousePoint = { x: event.clientX, y: event.clientY };
    refreshPointer();
  }, { ...listener, capture: true });
  document.addEventListener('pointerout', event => {
    if (!mouseOpened || event.pointerType !== 'mouse' || event.relatedTarget) return;
    mousePoint = undefined;
    refreshPointer();
  }, { ...listener, capture: true });

  function refreshIfOpen() {
    if (!isOpen()) {
      shareGeneration++;
      mouseOpened = false;
      overSheet = overTrigger = false;
      clearDismiss();
      settingsDetails.open = false;
      for (const menu of sheet.querySelectorAll('.review-share-manage[open]')) menu.open = false;
      if (link.hidden) status.textContent = '';
      return;
    }
    refreshPointer();
    scheduleDismiss();
    if (!section.hidden) void refresh().catch(error => { status.textContent = error.message; });
  }
  const observer = new MutationObserver(refreshIfOpen);
  observer.observe(trigger, { attributes: true, attributeFilter: ['aria-expanded'] });
  const dismissObserver = new MutationObserver(scheduleDismiss);
  dismissObserver.observe(copyFeedback, { attributes: true, attributeFilter: ['data-state', 'class'] });
  dismissObserver.observe(settingsDetails, { attributes: true, attributeFilter: ['open'] });
  for (const control of [copy, invite, manualPageLink, link]) {
    dismissObserver.observe(control, { attributes: true, attributeFilter: ['disabled', 'hidden'] });
  }
  dismissObserver.observe(status, { childList: true });
  refreshIfOpen();
  return () => {
    clearDismiss();
    observer.disconnect();
    dismissObserver.disconnect();
    visibilityObserver.disconnect();
    controller.abort();
    delete trigger.dataset.coWriterShare;
  };
}
