import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {extname} from 'node:path';
import {digest, frontendPlan, qaFunction, qaProject, qaRun, stagingUrl} from './locked-release.mjs';
import {stagingFiles} from './locked-pages-assets.mjs';
import {createStagingPair,stagingIdentityAssets,stagingPairBytes,stagingPairFile} from './locked-qa-runtime.mjs';

const labels = {
  ru: ['Вход в кабинет', 'Логин', 'Пароль', 'Войти в кабинет', 'Поддержка', 'Стать партнёром'],
  en: ['Sign in', 'Username', 'Password', 'Sign in', 'Support', 'Become a partner'],
  zh: ['登录工作台', '用户名', '密码', '登录工作台', '支持', '成为合作伙伴']
};
const widths = [390, 1440];
const locales = Object.keys(labels);
const staging = new URL(stagingUrl);
const api = 'https://' + qaProject + '.supabase.co/functions/v1/' + qaFunction;
const mime = {'.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css',
  '.jpg':'image/jpeg', '.png':'image/png', '.webp':'image/webp', '.svg':'image/svg+xml', '.json':'application/json'};

async function contrast(locator) {
  const value = await locator.evaluate(node => {
    const luminance = rgb => rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255)
      .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
      .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const ink = luminance(getComputedStyle(node).color);
    for (let el=node;el;el=el.parentElement) {
      const style = getComputedStyle(el);
      let fills = style.backgroundImage.match(/rgba?\([^)]+\)/g) ?? [];
      if (!fills.length && !style.backgroundColor.endsWith(', 0)')) fills = [style.backgroundColor];
      if (fills.length) return Math.min(...fills.map(fill=>{
        const bg=luminance(fill);
        return (Math.max(ink,bg)+.05)/(Math.min(ink,bg)+.05);
      }));
    }
    return 0;
  });
  assert.ok(Number.isFinite(value) && value>=4.5, 'UI_BROWSER_CONTRAST');
  return value;
}

async function checkLogin(page, locale) {
  const [title,user,password,login,support,partner] = labels[locale];
  const form = page.locator('.auth-card form');
  const submit = form.locator(':scope > .btn');
  const help = page.locator('#public-support-entry');
  const partnerLink = page.locator('.lw-partner-cta');
  await page.locator('.auth-card h2').getByText(title,{exact:true}).or(
    page.getByRole('heading',{name:title,exact:true})).first().waitFor();
  assert.equal(await form.getByLabel(user,{exact:true}).count(),1);
  assert.equal(await form.getByLabel(password,{exact:true}).count(),1);
  assert.equal(await submit.innerText(),login+' →');
  assert.equal(await help.innerText(),support);
  assert.equal(await partnerLink.innerText(),partner);
  assert.equal(await submit.isEnabled(),true);
  assert.equal(await form.locator('[name=login]').evaluate(input=>input.validity.valueMissing),true);
  assert.equal(await form.locator('[name=password]').getAttribute('type'),'password');
  assert.ok(await page.evaluate(()=>{
    const rect = selector=>document.querySelector(selector).getBoundingClientRect();
    const support=rect('#public-support-entry'), faq=rect('.help-login a');
    const pass=rect('[name=password]'), submit=rect('.auth-card form > .btn');
    return document.documentElement.scrollWidth<=innerWidth && faq.top>support.bottom &&
      submit.top>pass.bottom && [support,faq,pass,submit].every(r=>r.width>0&&r.height>0&&r.left>=0&&r.right<=innerWidth+1);
  }),'UI_BROWSER_LAYOUT');
  let minimum=Infinity;
  for (const control of [submit,help,partnerLink,page.locator('.auth-reset-help summary'),page.locator('.help-login a')]) {
    minimum=Math.min(minimum,await contrast(control));
    await control.hover();
    minimum=Math.min(minimum,await contrast(control));
  }
  await page.mouse.move(0,0);
  await form.locator('[name=login]').focus();
  for (const selector of ['[name=password]','.p001-reveal','form > .btn','.auth-reset-help summary','#public-support-entry']) {
    await page.keyboard.press('Tab');
    assert.ok(await page.locator(':focus').evaluate((el,sel)=>el.matches(sel)&&getComputedStyle(el).outlineStyle==='solid',selector),
      'UI_BROWSER_KEYBOARD');
  }
  await page.locator('.auth-reset-help summary').press('Enter');
  await form.locator('.section .btn').waitFor();
  await page.locator('.auth-reset-help summary').press('Enter');
  await help.press('Enter');
  const dialog=page.locator('dialog.public-support[open]');
  await dialog.locator('#public-support-form').waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await partnerLink.press('Enter');
  assert.equal(new URL(page.url()).hash,'#lw-partners');
  await page.locator('#lw-contact-form').waitFor();
  await page.locator('.help-login a').click();
  await page.locator('.help-main').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('page'),'help');
  await page.goBack();
  await help.waitFor();
  return minimum;
}

// Use direct GET reads of deployed bytes. The browser cannot submit forms,
// acquire cookies or call any other API. Local test callers may supply a fetch fixture.
export async function verifyOrdinaryBrowser({frontend,lock,plan,read=fetch}) {
  const reviewed=frontendPlan(lock);
  assert.ok(reviewed,'UI_BROWSER_REVIEW_REQUIRED');
  assert.deepEqual(plan,reviewed,'UI_BROWSER_PLAN_MISMATCH');
  const files=stagingFiles(frontend);
  files.set('test/'+stagingPairFile,stagingPairBytes(createStagingPair(lock,plan.qa,stagingIdentityAssets(frontend))));
  const apiDeploymentId=[qaProject,plan.qa.id,plan.qa.version].join('_');
  const cache=new Map();
  async function get(url,expected=200) {
    const res=await read(url,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
    assert.equal(res.status,expected,'UI_BROWSER_READBACK_FAILED');
    return res;
  }
  function asset(name) {
    if (!cache.has(name)) cache.set(name,(async()=>{
      const existing=files.get('test/'+name);
      assert.ok(existing,'UI_BROWSER_UNEXPECTED_ASSET:'+name);
      const url=new URL(name,staging);
      url.searchParams.set('locked-ui',String(Date.now()));
      const bytes=Buffer.from(await (await get(url)).arrayBuffer());
      assert.ok(bytes.equals(existing),'UI_BROWSER_ASSET_CHANGED:'+name);
      if (Object.hasOwn(plan.stage,name)) assert.equal(digest(bytes),plan.stage[name],'UI_BROWSER_HASH_CHANGED:'+name);
      return bytes;
    })());
    return cache.get(name);
  }
  const names=Object.keys(plan.stage);
  const hashes=Object.fromEntries(await Promise.all(names.map(async name=>[name,digest(await asset(name))])));
  const {chromium}=createRequire(import.meta.url)('playwright');
  const browser=await chromium.launch({headless:true,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  let minimum=Infinity;
  try {
    for(const width of widths) for(const locale of locales) {
      const context=await browser.newContext({viewport:{width,height:width===390?844:960},isMobile:width===390,
        hasTouch:width===390,serviceWorkers:'block',reducedMotion:'reduce'});
      const errors=[], observed=new Set();
      try {
        await context.addInitScript(lang=>localStorage.setItem('freight-language',lang),locale);
        await context.routeWebSocket('**/*',socket=>{errors.push('UI_BROWSER_WEBSOCKET');socket.close();});
        await context.route('**/*',async route=>{
          try {
            const req=route.request(), url=new URL(req.url());
            assert.equal(req.method(),'GET','UI_BROWSER_WRITE_BLOCKED');
            assert.ok(!req.headers().authorization&&!req.headers().cookie,'UI_BROWSER_CREDENTIAL_BLOCKED');
            if (url.origin===staging.origin && url.pathname.startsWith(staging.pathname)) {
              const name=url.pathname.slice(staging.pathname.length)||'index.html';
              assert.ok(Object.hasOwn(mime,extname(name)),'UI_BROWSER_ASSET_TYPE');
              return await route.fulfill({body:await asset(name),contentType:mime[extname(name)]});
            }
            assert.ok([api+'/health',api+'/api/session',api+'/api/access'].includes(url.origin+url.pathname) &&
              url.searchParams.get('forceFunctionRegion')==='eu-central-1','UI_BROWSER_ROUTE_BLOCKED:'+url.pathname);
            const denied=url.pathname.endsWith('/api/access');
            const response=await get(url,denied?403:200);
            const data=await response.json();
            if(url.pathname.endsWith('/health')) {
              assert.ok(data.ok===true&&data.environment==='staging'&&data.projectRef===qaProject&&data.qaRun===qaRun&&
                data.deploymentId===apiDeploymentId&&data.backendSha===lock.backendSha,'UI_BROWSER_API_IDENTITY');
              observed.add('health');
            } else if (!denied) {
              assert.ok(data.authenticated===false&&data.role==null&&!data.sessionToken,'UI_BROWSER_SESSION');
              observed.add('session');
            } else observed.add('denied');
            const origin=response.headers.get('access-control-allow-origin');
            assert.ok(origin===staging.origin||origin==='*','UI_BROWSER_CORS');
            await route.fulfill({status:response.status,json:data,headers:{'access-control-allow-origin':origin}});
          } catch(error) {
            errors.push(error.message);
            await route.abort();
          }
        });
        const page=await context.newPage();
        page.on('pageerror',()=>errors.push('UI_BROWSER_PAGE_ERROR'));
        page.setDefaultTimeout(6000);
        await page.goto(stagingUrl,{waitUntil:'domcontentloaded'});
        await page.locator('[data-p001] #public-support-entry').waitFor();
        minimum=Math.min(minimum,await checkLogin(page,locale));
        assert.ok(observed.has('health')&&observed.has('session')&&observed.has('denied'),'UI_BROWSER_API_INCOMPLETE');
        assert.deepEqual(errors,[]);
      } catch(error) {
        if (errors.length) throw Error('UI_BROWSER_REQUEST_FAILED:'+errors[0]);
        throw error;
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  return {kind:'ordinary-interface-only-browser',status:'PASS',...lock,apiDeploymentId,assets:hashes,
    locales,widths,minimumContrast:Math.floor(minimum*100)/100,anonymousSession:true,loginForm:true,navigation:true,
    observedAt:new Date().toISOString()};
}
