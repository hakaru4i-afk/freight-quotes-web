import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync}from'node:fs';import{chromium}from'playwright';
const script=readFileSync('test/ved-single-workspace-20261108.js','utf8');
test('VED label changes preserve React-owned navigation nodes during route updates',async()=>{
 const browser=await chromium.launch({headless:true});try{
  const page=await browser.newPage();await page.setContent('<main id="root"><div class="cabinet-app" data-cabinet-role="logistic"><div class="cabinet-role">Кабинет ВЭД</div><aside class="cabinet-sidebar"><nav><a href="#overview">Главная</a><a href="#approved-shipments"><span aria-hidden="true">⌖</span>Мои перевозки<b>›</b></a></nav></aside><section class="cabinet-panel" data-section="overview"></section></div></main>');
  await page.evaluate(()=>{const link=document.querySelector('a[href="#approved-shipments"]');window.owned={link,icon:link.querySelector('span'),label:[...link.childNodes].find(n=>n.nodeType===3),arrow:link.querySelector('b')};});
  await page.evaluate(()=>{window.freightAccess={role:'logistic',addressedOnly:false,permissions:['workspace.read','execution.review','chats.read']};});
  await page.addScriptTag({content:script});await page.waitForFunction(()=>document.querySelector('.cabinet-app').dataset.vedWorkspace==='active-shipments-20261108');
  const result=await page.evaluate(()=>{const{link,icon,label,arrow}=window.owned;return{iconRetained:icon.parentNode===link,labelRetained:label.parentNode===link,arrowRetained:arrow.parentNode===link,icon:icon.textContent,label:label.data};});
  assert.deepEqual(result,{iconRetained:true,labelRetained:true,arrowRetained:true,icon:'⌖',label:'Активные перевозки'});
  // React may remove its active-route marker when a different route is selected.
  await page.evaluate(()=>window.owned.link.removeChild(window.owned.arrow));await page.waitForTimeout(50);assert.equal(await page.locator('.cabinet-sidebar nav a[href="#approved-shipments"]').count(),1);
 }finally{await browser.close();}
});

test('localized VED route discovery uses granted scope and removes chat for addressed logistics',async()=>{
 const browser=await chromium.launch({headless:true});
 const chat=readFileSync('test/lw-ved-shared-chat-20261109.js','utf8');
 try {
  for(const [lang,title,active,docs,chats] of [
   ['en','Trade operations account','Active shipments','Document requests','Shipment chats'],
   ['zh-CN','外贸工作台','在途运输','文件请求','询价聊天'],
  ]){
   const page=await browser.newPage();
   try {
    await page.setContent(`<html lang="${lang}"><main id="root"><div class="cabinet-app" data-cabinet-role="logistic"><div class="cabinet-role">${title}</div><aside class="cabinet-sidebar"><nav><a href="#overview">Home</a><a href="#portal-feedback">Feedback</a></nav></aside><section class="cabinet-panel" data-section="overview"></section></div></main></html>`);
    await page.addScriptTag({content:script});
    await page.addScriptTag({content:chat});
    const chatLink=page.locator('.cabinet-sidebar a[href="#chats"]');
    assert.equal(await chatLink.count(),0,'Unverified scope must not expose a chat link');
    await page.evaluate(()=>{
     window.freightAccess={role:'logistic',addressedOnly:false,permissions:['workspace.read','execution.review','chats.read']};
     window.dispatchEvent(new Event('freight-access-updated'));
    });
    await chatLink.waitFor({state:'visible'});
    assert.equal(await chatLink.textContent(),chats);
    const activeLink=page.locator('.cabinet-sidebar a[href="#approved-shipments"]');
    assert.equal(await activeLink.getAttribute('aria-label'),active);
    assert.equal(await page.locator('.cabinet-sidebar a[href="#portal-feedback"]').isVisible(),true);
    await page.evaluate(()=>{
     window.freightAccess={role:'logistic',addressedOnly:true,permissions:['workspace.read']};
     window.dispatchEvent(new Event('freight-access-updated'));
    });
    await chatLink.waitFor({state:'detached'});
    assert.equal(await page.locator('#lw-ved-chat-page').count(),0);
    assert.equal(await activeLink.getAttribute('aria-label'),docs);
   } finally { await page.close(); }
  }
 } finally { await browser.close(); }
});
