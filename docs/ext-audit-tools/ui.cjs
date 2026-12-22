const { chromium } = require('/Users/gorkemcetin/verifywise/Clients/node_modules/playwright');
const U='http://localhost:5173';
async function session(browser,email){ const ctx=await browser.newContext({viewport:{width:1440,height:900}}); const p=await ctx.newPage();
  await p.goto(U+'/login'); await p.locator('input[type="email"], input[name="email"]').first().fill(email); await p.locator('input[type="password"]').first().fill('Verifywise#1');
  await p.keyboard.press('Enter'); await p.waitForURL(u=>!u.toString().includes('/login'),{timeout:20000}); await p.waitForTimeout(2500); return p; }
(async()=>{ const b=await chromium.launch();
  const log=(...a)=>console.log(...a);
  // H5: org1 admin, model-lifecycle disabled
  let p=await session(b,'gorkem.cetin@verifywise.ai');
  for (const k of Object.keys(await p.evaluate(()=>sessionStorage))) {}
  await p.evaluate(()=>{for(const k of Object.keys(sessionStorage)) if(k.startsWith('vw-change-notice')) {} });
  await p.goto(U+'/model-inventory/models/11'); await p.waitForTimeout(3000);
  log('H5 main text length:', (await p.locator('main').innerText().catch(()=>'' )).trim().length, '| url', p.url());
  await p.screenshot({path:'shots/h5-model-page-lifecycle-off.png'});
  await p.context().close();
  // org B admin
  p=await session(b,'ext-adminb@audit.test');
  await p.goto(U+'/extensions'); await p.waitForTimeout(2500); await p.screenshot({path:'shots/catalog-adminb.png', fullPage:true});
  await p.goto(U+'/extensions/jira-assets/settings'); await p.waitForTimeout(3000);
  const btns=p.getByRole('button',{name:/test connection/i}); log('jira-assets test buttons:', await btns.count());
  if (await btns.count()) { await btns.last().click(); await p.waitForTimeout(2500); }
  await p.screenshot({path:'shots/m2-jira-assets-test.png', fullPage:true});
  await p.goto(U+'/extensions/mlflow/settings'); await p.waitForTimeout(2500); await p.screenshot({path:'shots/m1-mlflow-reenable.png', fullPage:true});
  const en=p.getByRole('button',{name:/^enable$/i}); log('mlflow enable buttons', await en.count()); if (await en.count()) { await en.first().click(); await p.waitForTimeout(2000); await p.screenshot({path:'shots/m1-mlflow-reenable-after.png', fullPage:true}); }
  await p.context().close();
  // auditor B lifecycle page
  p=await session(b,'ext-auditorb@audit.test');
  await p.goto(U+'/model-inventory/models/15'); await p.waitForTimeout(3500); await p.screenshot({path:'shots/h3-auditor-lifecycle.png', fullPage:true});
  log('auditor sees approve/reject buttons:', await p.locator('[aria-label*="pprove" i], [aria-label*="eject" i], button:has-text("Approve")').count());
  await b.close(); })().catch(e=>{console.error('ERR',e.message); process.exit(1);});
