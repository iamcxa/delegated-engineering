export const part = (frame, key) => frame.locator('.side [data-act=part][data-arg="' + key + '"]');
export async function openPart(frame, key) {
  // The incoming step slides into place before its controls are stationary.
  await frame.locator('body').evaluate(el => Promise.allSettled(el.ownerDocument.getAnimations().map(a => a.finished)));
  const popup = frame.locator('.part-card');
  if ((await popup.count()) && (await popup.getAttribute('data-open')) !== key)
    await popup.locator('[data-act=dismiss]').click();
  if (['describe', 'title'].includes(key)) await part(frame, 'menu').click();
  await part(frame, key).click();
}

export async function editInstructions(frame) {
  await frame.locator('[data-act=read][data-arg=how]').click();
  await frame
    .locator('[data-section^=body] [data-act=edit-text],[data-section=intro] [data-act=edit-text]')
    .first()
    .click();
  return frame.locator('.reader textarea');
}
