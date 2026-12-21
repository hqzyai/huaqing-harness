window.__ModuleLoader__.load({id:'@agentos/dsh-drop-install',factory:()=>{
/** Hosted Web drop entry. Ordinary attachments stay with the composer. */
const inject=['locale'];
const copy={
 zh:{title:'安装到当前实例',checking:'正在检查文件…',install:'确认安装',cancel:'取消',attach:'仅作附件',close:'关闭',
 skill:'技能',plugin:'插件',trust:'技能会影响助手的行为。请确认文件来源可信。',code:'插件可以运行代码并访问实例数据。请只安装可信插件，重启此实例后生效。',progress:'正在安装…',
 done:'技能已安装，刷新技能列表后可用',restart:'插件已安装，重启此实例后加载',INVALID:'无法识别安装包，请检查技能文件头或插件入口',EXISTS:'已有同名项目，未覆盖原文件',SIZE:'文件为空或超过 32 MiB',EXPIRED:'确认已过期，请重新拖入',BUSY:'正在处理其他文件，请稍后重试',WRITE:'写入未确认，请检查目录与剩余空间',FAILED:'无法确认安装状态，请检查目录后重试'},
 en:{title:'Install in this instance',checking:'Checking file…',install:'Install',cancel:'Cancel',attach:'Attach only',close:'Close',skill:'Skill',plugin:'Plugin',trust:'Skills influence the assistant. Check that you trust this file.',code:'Plugins can run code and access instance data. Install trusted plugins only. Restart this instance to load.',progress:'Installing…',done:'Skill installed. Refresh the skill list to use it.',restart:'Plugin installed. Restart this instance to load it.',INVALID:'Check the skill front matter or plugin entry point.',EXISTS:'Already installed. No files overwritten.',SIZE:'Empty file or larger than 32 MiB.',EXPIRED:'Confirmation expired. Drop the file again.',BUSY:'Busy. Try again shortly.',WRITE:'Check directory permissions and free space.',FAILED:'Check the installation directory before retrying.'}
};
const ns='agentos.drop';
function apply(ctx){
 ctx.effect(()=>ctx.locale.register(ns,copy),'agentos-drop: locale');
 const t=ctx.locale.bind(ns);
 ctx.effect(()=>listen(t),'agentos-drop: files');
}
function listen(t){
 let dialog,dispose;

 function drop(event){
  const files=event.dataTransfer?.files;
  if(files?.length!==1||dialog)return;
  const file=files[0];
  if(!/^(?:skill\.md|.+\.(?:zip|tgz|tar\.gz|m?js))$/i.test(file.name))return;
  if(event.dataTransfer.items[0]?.webkitGetAsEntry?.()?.isDirectory)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  document.dispatchEvent(new Event('dragend',{bubbles:true}));
  const card=event.target?.closest?.('[data-composer-card]')??document.querySelector('[data-composer-card]');
  const attachment=()=>card?.querySelector('input[type=file]:not([disabled])');
  const modal=dialog=document.createElement('dialog');
  modal.dataset.agentosInstall='true';
  modal.setAttribute('aria-label',t('title'));
  modal.style.cssText='box-sizing:border-box;max-width:calc(100vw - 32px);width:420px;max-height:85dvh;overflow:auto;padding:22px;border:1px solid #8885;border-radius:16px;color:CanvasText;background:Canvas;color-scheme:light dark;box-shadow:0 14px 60px #0003;margin:auto;font:14px/1.55 system-ui;overflow-wrap:anywhere';
  function line(tag,value){
   const el=document.createElement(tag);
   el.textContent=value;modal.append(el);return el;
  }
  line('strong',t('title')).style.fontSize='17px';
  line('p',file.name).dir='auto';
  const detail=line('div','');
  const status=line('p',t('checking'));
  status.setAttribute('role','status');
  const actions=line('div','');
  actions.style.cssText='display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end';
  let ticket,writing=false;
  const controller=new AbortController();
  async function send(action){
   const headers={'content-type':'application/octet-stream','x-agentos-install':'1'};
   if(action==='preview')headers['x-agentos-filename']=encodeURIComponent(file.name);
   else headers['x-agentos-ticket']=ticket;
   const res=await fetch(new URL('api/agentos-drop/'+action,document.baseURI),{method:'POST',mode:'same-origin',credentials:'same-origin',redirect:'error',headers,body:action==='preview'?file:null,signal:action==='cancel'?undefined:AbortSignal.any([controller.signal,AbortSignal.timeout(45000)])});
   const value=await res.json();
   if(!res.ok||value.error)throw Error(value.error||'FAILED');
   return value;
  }
  function button(key,fn,primary=false){
   const el=document.createElement('button');
   el.type='button';el.textContent=t(key);
   el.style.cssText='cursor:pointer;padding:8px 14px;min-height:36px;font:inherit;border:1px solid #8886;border-radius:9px;'+(primary?'background:CanvasText;color:Canvas':'background:transparent;color:inherit');
   el.onclick=fn;actions.append(el);return el;
  }
  function close(){
   if(ticket&&!writing)void send('cancel').catch(()=>undefined);
   controller.abort();
   modal.close();modal.remove();dialog=dispose=undefined;
  }
  dispose=close;
  function attach(){
   const input=attachment();
   if(!input){choices();return}
   const data=new DataTransfer();data.items.add(file);
   close();
   input.files=data.files;
   input.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function choices(){
   actions.replaceChildren();if(attachment())button('attach',attach);button('cancel',close).focus();
  }
  function failure(error){
   if(controller.signal.aborted)return;
   writing=false;
   status.textContent=t(Object.hasOwn(copy.zh,error.message)?error.message:'FAILED');
   choices();
  }
  async function commit(){
   writing=true;
   actions.replaceChildren();status.textContent=t('progress');
   try{
    const result=await send('install');
    if(!result.installed)throw Error('FAILED');
    ticket=undefined;writing=false;
    status.textContent=t(result.kind==='skills'?'done':'restart');
    button('close',close,true).focus();
   }catch(error){failure(error)}
  }
  modal.oncancel=e=>{e.preventDefault();if(!writing)close()};
  modal.onclick=e=>{if(e.target!==modal||writing)return;const b=modal.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close()};
  document.body.append(modal);modal.showModal();choices();
  if(!file.size||file.size>32*1024*1024){failure(Error('SIZE'));return}
  send('preview').then(value=>{
   if(controller.signal.aborted)return;
   if(!value.ticket||!['skills','plugins'].includes(value.kind))throw Error('FAILED');
   ticket=value.ticket;
   const skill=value.kind==='skills';
   detail.textContent=t(skill?'skill':'plugin')+' · .agentos/'+value.kind+'/'+value.key+'/';
   status.textContent=t(skill?'trust':'code');
   button('install',commit,true);
  }).catch(failure);
 }
 window.addEventListener('drop',drop,true);
 return ()=>{window.removeEventListener('drop',drop,true);dispose?.()};
}
return {apply,inject};
}});
