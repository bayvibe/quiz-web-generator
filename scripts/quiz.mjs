#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url), skill=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const engine=require(path.join(skill,'assets/engine.js'));
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const now=()=>new Date().toISOString();
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8'));
function saveJson(file,value){const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(value,null,2)+'\n');fs.renameSync(tmp,file);}
function fail(message){throw new Error(message);}
function assert(test,message){if(!test)fail(message);}
const idPattern=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function plain(value,label,max=2000){assert(typeof value==='string'&&value.trim().length>0&&value.length<=max,`${label} 缺失或过长`);assert(!/<\/?[a-z][^>]*>/i.test(value),`${label} 应为纯文本`);}
function unique(values,label){assert(new Set(values).size===values.length,`${label} 不能重复`);}
function identity(items,label){items.forEach(x=>assert(typeof x.id==='string'&&idPattern.test(x.id),`${label} ID 不合法`));unique(items.map(x=>x.id),label+' ID');}
const cleanText=s=>s.normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase();
export function validate(config){
  assert(config&&config.schemaVersion===1,'schemaVersion 必须为 1');assert(typeof config.slug==='string'&&idPattern.test(config.slug),'slug 不合法');
  for(const key of ['title','subtitle','intro','brand','disclaimer'])plain(config[key],key,key==='title'?100:key==='brand'?20:1000);
  assert(Number.isInteger(config.minutes)&&config.minutes>=1&&config.minutes<=60,'minutes 应为 1–60 的整数');
  assert(Array.isArray(config.dimensions)&&config.dimensions.length>=2&&config.dimensions.length<=8,'需要 2–8 个维度');
  assert(Array.isArray(config.results)&&config.results.length>=2&&config.results.length<=40,'需要 2–40 种结果');
  assert(Array.isArray(config.questions)&&config.questions.length>=8&&config.questions.length<=120,'需要 8–120 道题');
  identity(config.dimensions,'维度');identity(config.results,'结果');identity(config.questions,'题目');
  const dims=config.dimensions.map(d=>d.id).sort(),coverage=Object.fromEntries(dims.map(d=>[d,0]));
  config.dimensions.forEach(d=>{for(const k of ['label','low','high'])plain(d[k],d.id+'.'+k,30);});
  config.results.forEach(r=>{
    for(const k of ['name','emoji','tagline','description','blindspot','advice'])plain(r[k],r.id+'.'+k,k==='emoji'?20:k==='name'?60:2000);
    for(const [key,min,max] of [['tags',1,4],['strengths',2,4]]){assert(Array.isArray(r[key])&&r[key].length>=min&&r[key].length<=max,r.id+'.'+key+' 数量不合法');r[key].forEach(x=>plain(x,r.id+'.'+key,key==='tags'?20:300));}
    assert(r.profile&&JSON.stringify(Object.keys(r.profile).sort())===JSON.stringify(dims),r.id+' 的 profile 必须包含全部维度');
    Object.values(r.profile).forEach(x=>assert(Number.isFinite(x)&&x>=0&&x<=100,r.id+' 的维度分值应在 0–100'));
  });
  unique(config.results.map(r=>dims.map(d=>r.profile[d]).join(',')),'结果向量');unique(config.results.map(r=>cleanText(r.name)),'结果名称');
  config.questions.forEach(q=>{
    plain(q.text,q.id+' 题干',400);assert(Array.isArray(q.options)&&q.options.length===4,q.id+' 必须有四个选项');
    let keys;
    q.options.forEach(o=>{plain(o.text,q.id+' 选项',250);assert(o.weights&&typeof o.weights==='object'&&!Array.isArray(o.weights),q.id+' 选项缺少 weights');const current=Object.keys(o.weights).sort();assert(current.length>0&&current.every(k=>dims.includes(k)),q.id+' 使用未知维度');if(!keys)keys=current;assert(JSON.stringify(keys)===JSON.stringify(current),q.id+' 的四个选项必须覆盖相同维度');Object.values(o.weights).forEach(x=>assert(Number.isFinite(x)&&x>=0&&x<=100,q.id+' 选项分值应在 0–100'));});
    unique(q.options.map(o=>cleanText(o.text)),q.id+' 选项');assert(keys.some(k=>new Set(q.options.map(o=>o.weights[k])).size>1),q.id+' 的选项没有计分区别');keys.forEach(k=>coverage[k]++);
  });
  unique(config.questions.map(q=>cleanText(q.text)),'题干');Object.entries(coverage).forEach(([k,v])=>assert(v>=2,k+' 至少需要两道题覆盖'));
  if(config.sources!==undefined){assert(Array.isArray(config.sources),'sources 应为数组');config.sources.forEach(s=>{plain(s.title,'来源标题',300);assert(typeof s.url==='string'&&/^https?:\/\//.test(s.url),'来源需要有效 URL');});}
  return coverage;
}
function files(project){return {config:path.join(project,'quiz.json'),manifest:path.join(project,'manifest.json'),report:path.join(project,'check-report.json')};}
function load(project){return readJson(files(project).manifest);}
function readDelivery(project){
  const file=path.join(project,'delivery.json');assert(fs.existsSync(file),'请先询问用户只要 HTML 还是协助上线，并用 set-delivery 记录选择');
  const choice=readJson(file);assert(choice.schemaVersion===1&&['html-only','html-and-publish'].includes(choice.mode),'交付范围记录无效，请根据用户明确选择重新记录');plain(choice.answer,'用户交付范围选择',4000);return choice;
}
export function setDelivery(project,mode,answer){
  assert(['html-only','html-and-publish'].includes(mode),'交付范围应为 html-only 或 html-and-publish');plain(answer,'用户交付范围选择',4000);fs.mkdirSync(project,{recursive:true});
  const file=path.join(project,'delivery.json'),previous=fs.existsSync(file)?readDelivery(project):null,m=fs.existsSync(files(project).manifest)?load(project):null;
  const choice=previous?.mode===mode?previous:{schemaVersion:1,mode,answer,selectedAt:now()};
  if(previous?.mode===mode&&(!m||JSON.stringify(m.delivery)===JSON.stringify(choice)))return {mode,status:m?.status||'delivery_selected',unchanged:true};
  saveJson(file,choice);
  if(m){m.delivery=choice;delete m.approval;if(m.browserReview&&m.check&&!['published','publishing','publish_uncertain','pending_review','awaiting_verification'].includes(m.status))m.status=mode==='html-only'?'complete_html':'awaiting_confirmation';saveJson(files(project).manifest,m);}
  return {mode,status:m?.status||'delivery_selected'};
}
const escapeHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function reviewText(c){
  let s=`# ${c.title}\n\n${c.subtitle}\n\n${c.questions.length} 道题 · ${c.results.length} 种结果 · ${c.dimensions.map(d=>d.label).join(' / ')}\n\n`;
  for(const r of c.results)s+=`## ${r.emoji} ${r.name}\n\n${r.tagline}\n\n${r.description}\n\n优势：${r.strengths.join('；')}\n\n盲点：${r.blindspot}\n\n建议：${r.advice}\n\n`;
  s+='## 完整题目与计分\n\n';c.questions.forEach((q,i)=>{s+=`${i+1}. ${q.text}\n\n`;q.options.forEach((o,j)=>{s+=`   ${'ABCD'[j]}. ${o.text} — ${Object.entries(o.weights).map(([k,v])=>c.dimensions.find(d=>d.id===k).label+':'+v).join('，')}\n`;});s+='\n';});
  if(c.sources?.length)s+='## 参考来源\n\n'+c.sources.map(x=>`- [${x.title}](${x.url})`).join('\n')+'\n';
  return s;
}
export function build(project){
  const delivery=readDelivery(project),f=files(project),raw=fs.readFileSync(f.config,'utf8'),config=JSON.parse(raw);validate(config);
  const template=fs.readFileSync(path.join(skill,'assets/template.html'),'utf8'),engineText=fs.readFileSync(path.join(skill,'assets/engine.js'),'utf8');
  const buildId=sha(raw+'\0'+template+'\0'+engineText),old=fs.existsSync(f.manifest)?load(project):null;
  assert(!old||old.slug===config.slug,'这个目录属于另一份测试，请为新主题使用独立目录');
  if(old&&old.buildId!==buildId){const archive=path.join(project,'revisions',old.buildId);fs.mkdirSync(archive,{recursive:true});for(const name of ['index.html','preview.html','content-review.md','build-input.json','manifest.json','check-report.json'])if(fs.existsSync(path.join(project,name)))fs.copyFileSync(path.join(project,name),path.join(archive,name));}
  const json=JSON.stringify(config).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  const render=preview=>template.replace(/__(QUIZ_BUILD|DESCRIPTION|TITLE|QUIZ_CONFIG|QUIZ_ENGINE|PREVIEW_MODE)__/g,(_,key)=>({QUIZ_BUILD:buildId,DESCRIPTION:escapeHtml(config.subtitle),TITLE:escapeHtml(config.title),QUIZ_CONFIG:json,QUIZ_ENGINE:engineText,PREVIEW_MODE:String(preview)})[key]);
  const artifacts={'index.html':render(false),'preview.html':render(true),'content-review.md':reviewText(config)};
  Object.entries(artifacts).forEach(([name,text])=>fs.writeFileSync(path.join(project,name),text));saveJson(path.join(project,'build-input.json'),config);
  const m={schemaVersion:1,slug:config.slug,buildId,revision:old?(old.buildId===buildId?old.revision:old.revision+1):1,createdAt:now(),status:'built',inputs:{configHash:sha(raw),templateHash:sha(template),engineHash:sha(engineText)},artifacts:Object.fromEntries(Object.entries(artifacts).map(([name,text])=>[name,sha(text)])),deployment:old?.deployment||null};
  m.delivery=delivery;
  const unresolved=old?.unresolvedRequest||(['publishing','publish_uncertain'].includes(old?.status)?old.request:null);if(unresolved)m.unresolvedRequest=unresolved;
  saveJson(f.manifest,m);return {status:m.status,revision:m.revision,buildId,preview:path.join(project,'preview.html')};
}
function intact(project,m){
  assert(JSON.stringify(readDelivery(project))===JSON.stringify(m.delivery),'交付选项已变化，请用 set-delivery 记录真实选择后重新确认');
  const f=files(project);assert(sha(fs.readFileSync(f.config))===m.inputs.configHash,'配置已经变化，请重新 build、check 并交付测试版');
  for(const [name,hash] of Object.entries(m.artifacts))assert(sha(fs.readFileSync(path.join(project,name)))===hash,name+' 已变化，请重新构建并确认');
  assert(sha(fs.readFileSync(path.join(skill,'assets/template.html')))===m.inputs.templateHash&&sha(fs.readFileSync(path.join(skill,'assets/engine.js')))===m.inputs.engineHash,'模板或计分程序已变化，请重新构建');
}
function rng(seed){return ()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};}
function witness(c,r,random){
  const error=a=>{const s=engine.score(c,a);if(s.resultId===r.id)return -1e12;const own=s.ranked.find(x=>x.id===r.id).distance;return own-Math.min(...s.ranked.filter(x=>x.id!==r.id).map(x=>x.distance));};
  for(let restart=0;restart<10;restart++){
    let a=c.questions.map(q=>restart?Math.floor(random()*4):q.options.map((o,i)=>({i,d:Object.entries(o.weights).reduce((s,[k,v])=>s+(v-r.profile[k])**2,0)})).sort((x,y)=>x.d-y.d)[0].i);
    if(engine.score(c,a).resultId===r.id)return a;
    for(let pass=0;pass<8;pass++){let changed=false;for(let i=0;i<a.length;i++){let best=a[i],min=error(a);for(let j=0;j<4;j++){const candidate=a.slice();candidate[i]=j;const e=error(candidate);if(e<min-1e-9){min=e;best=j;}}if(a[i]!==best){a[i]=best;changed=true;}if(engine.score(c,a).resultId===r.id)return a;}if(!changed)break;}
  }return null;
}
export function check(project){
  const f=files(project),m=load(project);intact(project,m);const c=readJson(f.config),coverage=validate(c),random=rng(13027),witnesses={},warnings=[];
  c.results.forEach(r=>{const a=witness(c,r,random);assert(a,'未找到 '+r.name+' 的匹配路径，请调整题目或结果向量');witnesses[r.id]=a;});
  const histogram=Object.fromEntries(c.results.map(r=>[r.id,0])),runs=2400;for(let n=0;n<runs;n++){const answers=c.questions.map(()=>Math.floor(random()*4));histogram[engine.score(c,answers).resultId]++;}
  for(const [id,n] of Object.entries(histogram))if(n===0)warnings.push(id+' 在随机答题中未出现，但已找到可达路径；需要结合题意审阅');
  if(Math.max(...Object.values(histogram))/runs>.65)warnings.push('随机答题有超过 65% 集中于同一类型，请审阅维度和结果分布');
  const report={buildId:m.buildId,checkedAt:now(),passed:true,questionCount:c.questions.length,resultCount:c.results.length,coverage,simulationRuns:runs,histogram,witnesses,warnings,note:'构造路径与随机分布只验证实现，不代表真实人群分布或心理测量效度。'};
  saveJson(f.report,report);m.check={hash:sha(fs.readFileSync(f.report)),at:report.checkedAt};m.status='self_checked';delete m.browserReview;delete m.approval;saveJson(f.manifest,m);return {status:m.status,questions:c.questions.length,results:c.results.length,warnings};
}
function checked(project,m){intact(project,m);assert(m.check,'请先完成 check');assert(sha(fs.readFileSync(files(project).report))===m.check.hash,'自查报告变化，请重新检查');}
export function review(project,note){const m=load(project);checked(project,m);plain(note,'浏览器自查记录',4000);assert(note.trim().length>=12,'请记录实际浏览器检查和截图');m.browserReview={note,at:now(),buildId:m.buildId};m.status=m.delivery.mode==='html-only'?'complete_html':'awaiting_confirmation';delete m.approval;saveJson(files(project).manifest,m);return {status:m.status,buildId:m.buildId};}
function fingerprint(m){return sha(JSON.stringify({buildId:m.buildId,delivery:m.delivery,artifacts:m.artifacts,check:m.check,browserReview:m.browserReview}));}
function publishingAllowed(project,m){assert(readDelivery(project).mode==='html-and-publish'&&m.delivery?.mode==='html-and-publish','用户选择了只交付 HTML，不能进入发布；需要用户明确改选协助上线');}
export function approve(project,confirmation){const m=load(project);publishingAllowed(project,m);checked(project,m);assert(m.status==='awaiting_confirmation'&&m.browserReview?.buildId===m.buildId,'请先完成浏览器自查并交付当前测试版');plain(confirmation,'用户发布确认',4000);m.approval={at:now(),confirmation,fingerprint:fingerprint(m)};m.status='approved';saveJson(files(project).manifest,m);return {status:m.status,buildId:m.buildId};}
function approved(project){const m=load(project);publishingAllowed(project,m);checked(project,m);assert(m.approval&&m.approval.fingerprint===fingerprint(m),'当前版本尚未获得用户明确发布确认');return m;}
const base='https://html2.link';
function apiError(p,status){return p?.data?.reason||p?.msg||p?.statusMessage||p?.message||`HTTP ${status}`;}
function pending(data){return data?.requiresReview===true||data?.published===false||['pending','reviewing','pending_review'].includes(data?.auditStatus);}
function rejected(data){return data?.auditRejected===true||['rejected','failed'].includes(data?.auditStatus);}
function validUrl(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}}
async function request(fetchImpl,token,route,options={}){
  const response=await fetchImpl(base+route,{...options,headers:{'Authorization':'Bearer '+token,...(options.body?{'Content-Type':'application/json; charset=utf-8'}:{}),...options.headers},signal:AbortSignal.timeout(45000)});
  const body=await response.json();assert(response.ok&&body.code===0,apiError(body,response.status));return body.data;
}
async function rawPage(fetchImpl,token,id){const response=await fetchImpl(base+'/api/pages/'+encodeURIComponent(id)+'/raw-html',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});assert(response.ok,'无法读取原页面，HTTP '+response.status);const type=response.headers.get('content-type')||'';if(type.includes('json')){const p=await response.json();assert(p.code===0,apiError(p,response.status));const d=p.data;const html=typeof d==='string'?d:d?.html||d?.content;assert(typeof html==='string','页面原文响应不符合预期，请核对官方文档');return html;}return response.text();}
function marker(html){return html.match(/<meta\s+name=["']quiz-build["']\s+content=["']([a-f0-9]{64})["']/i)?.[1];}
export async function verify(project,options={},deps={}){
  const m=approved(project),f=files(project),fetchImpl=deps.fetchImpl||fetch,token=(deps.env||process.env).HTML2LINK_TOKEN;assert(token,'缺少 HTML2LINK_TOKEN；请在官方页面配置发布凭据');
  const id=options['page-id']||m.deployment?.pageId,url=options.url||m.deployment?.url;assert(id&&validUrl(url),'需要已核实的页面编号和 HTTPS 正式链接');
  const data=await request(fetchImpl,token,'/api/pages/'+encodeURIComponent(id));
  if(rejected(data)){m.status='audit_rejected';saveJson(f.manifest,m);fail(data.reason||'审核未通过');}
  if(pending(data)){m.status='pending_review';m.deployment={...(m.deployment||{}),pageId:id,url};saveJson(f.manifest,m);return {status:m.status,url};}
  const response=await fetchImpl(url,{signal:AbortSignal.timeout(30000),cache:'no-store'});assert(response.ok,'正式链接暂时不可访问');const html=await response.text(),expectedBuild=m.unresolvedRequest?.buildId||m.buildId;assert(marker(html)===expectedBuild,'正式链接尚未显示已确认版本，请保留记录后稍后核对，勿重新创建');
  if(m.unresolvedRequest&&expectedBuild!==m.buildId){m.deployment={pageId:id,url,buildId:expectedBuild,verifiedAt:now(),renewMode:m.unresolvedRequest.mode};delete m.unresolvedRequest;m.status='approved';saveJson(f.manifest,m);return {status:'previous_request_reconciled',pageId:id,url,next:'可按当前确认版本原址更新'};}
  delete m.unresolvedRequest;
  m.status='published';m.deployment={pageId:id,url,buildId:m.buildId,verifiedAt:now(),renewMode:m.request?.mode||m.deployment?.renewMode||null};saveJson(f.manifest,m);return {status:m.status,url,pageId:id,buildId:m.buildId};
}
export async function publish(project,options={},deps={}){
  const m=approved(project),f=files(project),fetchImpl=deps.fetchImpl||fetch,token=(deps.env||process.env).HTML2LINK_TOKEN;
  assert(!m.unresolvedRequest,'之前有结果不明的发布请求，请先核对原请求，重新构建不能解除此限制');
  if(m.status==='published'&&m.deployment?.buildId===m.buildId)return {status:'published',url:m.deployment.url,alreadyPublished:true};
  assert(!['publishing','publish_uncertain','pending_review','awaiting_verification'].includes(m.status),'前次请求仍待核对，请用 verify 或核对自己的页面列表，不得重复发布');
  assert(token,'缺少 HTML2LINK_TOKEN；本地测试版已保留，请在官方页面配置发布凭据');
  const mode=options.mode||'auto',days=Number(options.days||7),maxCredits=Number(options['max-credits']??1);assert(['auto','fixed'].includes(mode),'mode 应为 auto 或 fixed');assert(Number.isFinite(maxCredits)&&maxCredits>=0,'max-credits 不合法');assert(mode!=='fixed'||(Number.isInteger(days)&&days>=1&&days<=365),'fixed 天数应为 1–365');
  const config=readJson(f.config),html=fs.readFileSync(path.join(project,'index.html'),'utf8'),id=m.deployment?.pageId,expected=id?0:mode==='fixed'?days:1;assert(expected<=maxCredits,'预计消耗超出 max-credits，请核对用户已授权预算');
  const me=await request(fetchImpl,token,'/api/user/me');const credits=me?.totalCredits??me?.credits;assert(Number.isFinite(credits),'未取得账号积分，请核对当前接口');assert(credits>=expected,'当前账号积分不足');
  if(id){const current=await rawPage(fetchImpl,token,id);assert(marker(current)===m.deployment.buildId,'线上页面已被其他版本修改，先核对内容，不能自动覆盖');}
  const body=id?{html,title:config.title}:{html,title:config.title,renewMode:mode,...(mode==='fixed'?{expireDays:days}:{})};
  m.status='publishing';m.request={startedAt:now(),buildId:m.buildId,pageId:id||null,mode,expectedCredits:expected};saveJson(f.manifest,m);
  let response,payload;
  try{response=await fetchImpl(base+(id?'/api/pages/'+encodeURIComponent(id):'/api/pages/ai'),{method:id?'PATCH':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json; charset=utf-8'},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});payload=await response.json();}
  catch{m.status='publish_uncertain';saveJson(f.manifest,m);fail('发布请求结果不明，先查询页面列表及原文核对本次版本，禁止直接重发');}
  if(!response.ok||payload.code!==0){m.status=response.status>=500?'publish_uncertain':'publish_failed';m.lastError=String(apiError(payload,response.status));saveJson(f.manifest,m);fail(m.lastError);}
  const data=payload.data||{};m.deployment={...(m.deployment||{}),pageId:data.id||id||null,url:data.url||m.deployment?.url||null};
  if(rejected(data)){m.status='audit_rejected';saveJson(f.manifest,m);fail(data.reason||'内容审核未通过');}
  if(pending(data)){m.status='pending_review';saveJson(f.manifest,m);return {status:m.status,pageId:m.deployment.pageId,url:m.deployment.url};}
  m.status='awaiting_verification';saveJson(f.manifest,m);assert(m.deployment.pageId&&validUrl(m.deployment.url),'尚未取得有效页面编号与链接，请核对平台返回结果，禁止重复创建');
  return verify(project,{},deps);
}
export async function main(args=process.argv.slice(2),deps={}){
  const command=args.shift(),options={};for(let i=0;i<args.length;i+=2){assert(args[i].startsWith('--')&&args[i+1]!==undefined,'参数应为 --名称 值');options[args[i].slice(2)]=args[i+1];}
  assert(options.project,'需要 --project 作品目录');const project=path.resolve(options.project);
  const commands={'set-delivery':()=>setDelivery(project,options.mode,options.answer),build:()=>build(project),check:()=>check(project),review:()=>review(project,options.note),approve:()=>approve(project,options.confirmation),status:()=>load(project),publish:()=>publish(project,options,deps),verify:()=>verify(project,options,deps)};
  assert(commands[command],'命令：set-delivery / build / check / review / approve / publish / verify / status');return commands[command]();
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error.message);process.exitCode=1;});
