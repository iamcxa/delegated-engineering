export const part=(frame,key)=>frame.locator('.side [data-act=part][data-arg="'+key+'"]');
export async function openPart(frame,key){
  if(['describe','title'].includes(key))await part(frame,'menu').click();
  await part(frame,key).click();
}
