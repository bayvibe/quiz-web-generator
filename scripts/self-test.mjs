#!/usr/bin/env node
// Runs in temporary folders with an injected network stub. Never contacts the live service.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {setDelivery,build,check,review,approve,publish,verify,validate} from './quiz.mjs';
const skill=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),require=createRequire(import.meta.url),engine=require(path.join(skill,'assets/engine.js'));
const sample=JSON.parse(fs.readFileSync(path.join(skill,'assets/sample-quiz.json'),'utf8')),temp=fs.mkdtempSync(path.join(os.tmpdir(),'quiz-skill-test-'));
let count=0;
function clone(){return structuredClone(sample);}
function project(name,mode='html-and-publish'){const p=path.join(temp,name);fs.mkdirSync(p);fs.writeFileSync(path.join(p,'quiz.json'),JSON.stringify(sample));if(mode)setDelivery(p,mode,'TEST FIXTURE ONLY: simulated delivery-scope choice.');return p;}
function ready(p){build(p);check(p);review(p,'Isolated automated browser-review fixture, not a user review of a real project.');approve(p,'TEST FIXTURE ONLY: simulated confirmation for a mock service.');}
const getManifest=p=>JSON.parse(fs.readFileSync(path.join(p,'manifest.json'),'utf8'));
const response=(data,status=200)=>new Response(JSON.stringify({code:0,data}),{status,headers:{'Content-Type':'application/json'}});
try{
  assert.equal(sample.questions.length,16,'Bundled default example must contain 16 questions');assert.equal(sample.minutes,3);const defaultCoverage=validate(sample);assert.equal(sample.dimensions.length,4);assert.ok(Object.values(defaultCoverage).every(n=>n===4),'Default example must cover each dimension with four questions');count++;
  const c=clone();c.results[1].profile={...c.results[0].profile};assert.throws(()=>validate(c),/向量/);count++;
  const missing=clone();delete missing.results[0].profile.action;assert.throws(()=>validate(missing),/profile/);count++;
  const weights=clone();weights.questions[0].options[0].weights={explore:30};assert.throws(()=>validate(weights),/相同维度/);count++;
  const duplicate=clone();duplicate.questions[1].text=duplicate.questions[0].text;assert.throws(()=>validate(duplicate),/题干/);count++;
  assert.throws(()=>engine.score(sample,Array(sample.questions.length).fill(null)),/完成/);count++;
  const p=project('approval');build(p);check(p);const report=JSON.parse(fs.readFileSync(path.join(p,'check-report.json'),'utf8'));
  const builtHtml=fs.readFileSync(path.join(p,'index.html'),'utf8'),embeddedConfig=JSON.parse(builtHtml.match(/<script id="quizConfig" type="application\/json">([\s\S]*?)<\/script>/)[1]);assert.equal(embeddedConfig.questions.length,16);assert.equal(report.questionCount,16);assert.ok(Object.values(report.coverage).every(n=>n===4));count++;
  Object.entries(report.witnesses).forEach(([id,answers])=>assert.equal(engine.score(sample,answers).resultId,id));assert.equal(Object.keys(report.witnesses).length,8);count++;
  let network=0;const never=async()=>{network++;throw new Error('Network must not be reached');};
  const beforeContent=path.join(temp,'before-content');assert.equal(setDelivery(beforeContent,'html-only','TEST FIXTURE ONLY: choose local HTML before generating content.').status,'delivery_selected');assert.ok(fs.existsSync(path.join(beforeContent,'delivery.json')));assert.equal(fs.existsSync(path.join(beforeContent,'quiz.json')),false);count++;
  const unselected=project('unselected',null);assert.throws(()=>build(unselected),/先询问用户/);count++;
  const htmlOnly=project('html-only','html-only');build(htmlOnly);check(htmlOnly);assert.equal(review(htmlOnly,'Isolated fixture records a completed local HTML review.').status,'complete_html');count++;
  assert.throws(()=>approve(htmlOnly,'fixture'),/只交付 HTML/);await assert.rejects(()=>publish(htmlOnly,{}, {fetchImpl:never,env:{HTML2LINK_TOKEN:'fixture'}}),/只交付 HTML/);await assert.rejects(()=>verify(htmlOnly,{}, {fetchImpl:never,env:{HTML2LINK_TOKEN:'fixture'}}),/只交付 HTML/);assert.equal(network,0);count++;
  assert.equal(setDelivery(htmlOnly,'html-and-publish','TEST FIXTURE ONLY: now include publishing.').status,'awaiting_confirmation');await assert.rejects(()=>publish(htmlOnly,{}, {fetchImpl:never,env:{HTML2LINK_TOKEN:'fixture'}}),/用户明确发布确认/);assert.equal(network,0);count++;
  approve(htmlOnly,'TEST FIXTURE ONLY: approve current preview.');assert.equal(setDelivery(htmlOnly,'html-and-publish','TEST FIXTURE ONLY: repeated same choice.').unchanged,true);assert.ok(getManifest(htmlOnly).approval);count++;
  assert.equal(setDelivery(htmlOnly,'html-only','TEST FIXTURE ONLY: local HTML only.').status,'complete_html');assert.equal(getManifest(htmlOnly).approval,undefined);await assert.rejects(()=>publish(htmlOnly,{}, {fetchImpl:never,env:{HTML2LINK_TOKEN:'fixture'}}),/只交付 HTML/);assert.equal(network,0);count++;
  const changedChoice=project('changed-choice');ready(changedChoice);const choice=JSON.parse(fs.readFileSync(path.join(changedChoice,'delivery.json'),'utf8'));choice.answer='Tampered fixture evidence';fs.writeFileSync(path.join(changedChoice,'delivery.json'),JSON.stringify(choice));await assert.rejects(()=>publish(changedChoice,{}, {fetchImpl:never,env:{HTML2LINK_TOKEN:'fixture'}}),/交付选项已变化/);assert.equal(network,0);count++;
  await assert.rejects(()=>publish(p,{}, {fetchImpl:never,env:{HTML2LINK_TOKEN:'fixture'}}),/用户明确发布确认/);assert.equal(network,0);count++;
  assert.throws(()=>approve(p,'fixture'),/浏览器自查/);count++;
  review(p,'Automated test fixture records browser-review state for this temporary project.');approve(p,'TEST FIXTURE ONLY: simulated approval');
  fs.appendFileSync(path.join(p,'index.html'),'\n<!-- edited -->');await assert.rejects(()=>publish(p,{}, {fetchImpl:never,env:{HTML2LINK_TOKEN:'fixture'}}),/已变化/);assert.equal(network,0);count++;
  build(p);assert.equal(getManifest(p).status,'built');assert.equal(getManifest(p).approval,undefined);count++;
  const ok=project('publish');ready(ok);let posts=0,updates=0,liveBuild=getManifest(ok).buildId;
  const fake=async(url,options={})=>{
    if(url.endsWith('/api/user/me'))return response({totalCredits:100});
    if(url.endsWith('/api/pages/ai')||options.method==='PATCH'){
      const body=JSON.parse(options.body);assert.ok(body.html.includes('__PREVIEW_MODE__')===false);assert.ok(body.html.includes('preview = false'));assert.ok(!body.html.includes('fixture-token'));
      assert.equal(body.html,fs.readFileSync(path.join(ok,'index.html'),'utf8'));
      liveBuild=getManifest(ok).buildId;if(options.method==='PATCH')updates++;else posts++;
      return response({id:'fixture-page',url:'https://fixture.html2.link'});
    }
    if(url.endsWith('/raw-html'))return new Response(`<meta name="quiz-build" content="${liveBuild}">`,{headers:{'Content-Type':'text/html'}});
    if(url.endsWith('/api/pages/fixture-page'))return response({id:'fixture-page',published:true,auditStatus:'passed'});
    if(url==='https://fixture.html2.link')return new Response(`<meta name="quiz-build" content="${liveBuild}">`);
    throw new Error('Unexpected mocked URL '+url);
  };
  const deps={fetchImpl:fake,env:{HTML2LINK_TOKEN:'fixture-token'}};
  assert.equal((await publish(ok,{},deps)).status,'published');assert.equal(posts,1);count++;
  assert.equal((await publish(ok,{},deps)).alreadyPublished,true);assert.equal(posts,1);count++;
  const next=clone();next.title+=' 新版';fs.writeFileSync(path.join(ok,'quiz.json'),JSON.stringify(next));ready(ok);assert.equal((await publish(ok,{},deps)).status,'published');assert.equal(posts,1);assert.equal(updates,1);count++;
  const pending=project('pending');ready(pending);let pendingPosts=0;
  const pendingDeps={env:{HTML2LINK_TOKEN:'fixture'},fetchImpl:async(url)=>url.endsWith('/api/user/me')?response({totalCredits:100}):(pendingPosts++,response({id:'pending-id',url:'https://pending.html2.link',requiresReview:true}))};
  assert.equal((await publish(pending,{},pendingDeps)).status,'pending_review');await assert.rejects(()=>publish(pending,{},pendingDeps),/前次请求/);assert.equal(pendingPosts,1);count++;
  const uncertain=project('uncertain');ready(uncertain);let uncertainPosts=0;
  const lost={env:{HTML2LINK_TOKEN:'fixture'},fetchImpl:async(url)=>{if(url.endsWith('/api/user/me'))return response({totalCredits:100});uncertainPosts++;throw new Error('simulated connection loss');}};
  await assert.rejects(()=>publish(uncertain,{},lost),/结果不明/);await assert.rejects(()=>publish(uncertain,{},lost),/前次请求/);assert.equal(uncertainPosts,1);count++;
  ready(uncertain);await assert.rejects(()=>publish(uncertain,{},lost),/原请求/);assert.equal(uncertainPosts,1);count++;
  const budget=project('budget');ready(budget);await assert.rejects(()=>publish(budget,{mode:'fixed',days:'7'}, {fetchImpl:never,env:{HTML2LINK_TOKEN:'fixture'}}),/预算/);assert.equal(network,0);count++;
  const mismatch=project('mismatch');ready(mismatch);const mm=getManifest(mismatch);mm.deployment={pageId:'fixture-page',url:'https://fixture.html2.link'};fs.writeFileSync(path.join(mismatch,'manifest.json'),JSON.stringify(mm));
  await assert.rejects(()=>verify(mismatch,{}, {env:{HTML2LINK_TOKEN:'fixture'},fetchImpl:async(url)=>url.includes('/api/pages/')?response({published:true,auditStatus:'passed'}):new Response('<html>old build</html>')}),/尚未显示已确认版本/);count++;
  const injection=project('escaping');const escaped=clone();escaped.intro='纯文本中也要正确显示 </script>，不能注入页面。';fs.writeFileSync(path.join(injection,'quiz.json'),JSON.stringify(escaped));assert.throws(()=>build(injection),/纯文本/);count++;
  console.log(JSON.stringify({passed:true,checks:count,liveNetworkRequests:0,note:'All API interactions used local in-memory fixtures.'},null,2));
}finally{fs.rmSync(temp,{recursive:true,force:true});}
