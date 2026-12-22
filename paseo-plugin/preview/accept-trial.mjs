import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';

const real = {};
for (const name of ['plan','learn','dev','council','review','docs']) {
  const path = 'docs/'+name+'/README.md';
  real[path] = await readFile(new URL('../../'+path,import.meta.url),'utf8');
}

async function mount(browser,{locale,theme,editor,pages=real,canEdit=true}) {
  const page = await browser.newPage({locale,colorScheme:theme,viewport:{width:1280,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);
  const bundle = await readFile(editor ?? new URL('../shared/editor.mjs',import.meta.url),'utf8');
  await page.evaluate(async ({bundle,pages,canEdit}) => {
    const url = URL.createObjectURL(new Blob([bundle],{type:'text/javascript'}));
    const {mountWorkflowEditor} = await import(url);
    URL.revokeObjectURL(url);
    document.body.style.cssText='height:100vh;margin:0';
    mountWorkflowEditor(document.body,{kind:'paseo',language:navigator.language,canEdit,
      snapshot:{pages,version:'1'}});
  },{bundle,pages,canEdit});
  return page;
}

async function capture(page,out,name) {
  if (!out) return;
  await mkdir(out,{recursive:true});
  await page.screenshot({path:join(out,'trial4-'+name+'.png')});
}

function densePages() {
  const pages = {};
  const targets = ['east','north','south'];
  for (const name of ['alpha','beta','gamma',...targets]) {
    const calls = targets.includes(name) ? [null] : [...targets].reverse();
    const steps = calls.map((to,i) => '    - name: step-'+i+(i?'':'\n      initial: true')+
      (to?'\n      calls: "'+to+'"\n      wait: false':'')).join('\n');
    pages['docs/'+name+'/README.md'] = '---\nentity-type: task\nstages:\n  states:\n'+steps+'\n    - name: done\n      terminal: true\n---\n# '+name+'\n';
  }
  return pages;
}

async function pointOn(page,path,distance,offset=0) {
  const point = await path.evaluate((el,d) => {
    const p = el.getPointAtLength(d<0?el.getTotalLength()+d:d).matrixTransform(el.getScreenCTM());
    return [p.x,p.y];
  },distance);
  await page.mouse.move(point[0]+offset,point[1]);
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
}

export async function walkTracing({browser,check,editor,out}) {
  for (const [locale,theme] of [['zh-TW','dark'],['en-US','light']]) {
    const page = await mount(browser,{locale,theme,editor});
    const f = page.frameLocator('iframe'), map = f.locator('.flows');
    const active = () => map.locator('.hand.hot').evaluateAll(els=>els.map(el=>el.dataset.source).sort().join(','));
    try {
      await f.locator('[data-act=all]').click();
      const paths = map.locator('.routes path');
      await pointOn(page,paths.first(),-40);
      check(await active()==='learn/closed,plan/filed',locale+' the shared trunk lights both incoming routes');
      await pointOn(page,paths.nth(1),50,4);
      check(await active()==='learn/closed' && await map.locator('.fstep.hot').count()===2 &&
        await map.locator('.routes .hot').evaluate(el=>parseFloat(getComputedStyle(el).strokeWidth)>=3) &&
        await paths.last().evaluate(el=>Number(getComputedStyle(el).opacity)<0.5),locale+' a branch lights only its own route and both endpoints');
      if (theme==='dark') await capture(page,out,'map-dark');
      await page.mouse.move(3,3);
      check(!await map.locator('.hot').count(),locale+' leaving the map restores every route');
      await map.locator('.fstep[data-arg="dev/scope"]').hover();
      check(await active()==='learn/closed,plan/filed,review/repair',locale+' destination hover includes both sides');
      await map.locator('.hand[data-source="dev/review"]').focus();
      check(await active()==='dev/review',locale+' focus follows the label');
      await map.locator('.hits path').first().focus();
      check(await active()==='plan/filed',locale+' keyboard focus follows a line');
      await page.setViewportSize({width:700,height:900});
      await f.locator('.flows:not(.mapped)').waitFor();
      await map.locator('.fstep[data-arg="plan/filed"]').hover();
      check(!await map.locator('.hot').count(),locale+' inline links do not dim');
    } finally { await page.close(); }

    const dense = await mount(browser,{locale,theme,editor,pages:densePages()});
    try {
      const frame = dense.frameLocator('iframe');
      await frame.locator('[data-act=all]').click();
      const paths = frame.locator('.routes path');
      check(await paths.count()===9,locale+' nine crossing hand-offs');
      await pointOn(dense,paths.first(),65);
      check(await frame.locator('.hand.hot').count()===1 && await frame.locator('.fstep.hot').count()===2,
        locale+' pointer isolates a branch on the dense map');
      await pointOn(dense,paths.first(),-35);
      check(await frame.locator('.hand.hot').count()===3,locale+' dense trunk shows all three sources');
    } finally { await dense.close(); }
  }
}
