export const part=(frame,key)=>frame.locator('.side [data-act=part][data-arg="'+key+'"]');
export async function openPart(frame,key){
  if(['describe','title'].includes(key))await part(frame,'menu').click();
  await part(frame,key).click();
}

export async function editInstructions(frame){
  await frame.locator('[data-act=read][data-arg=how]').click();
  await frame.locator('[data-section^=body] [data-act=edit-text],[data-section=intro] [data-act=edit-text]').first().click();
  return frame.locator('.reader textarea');
}
