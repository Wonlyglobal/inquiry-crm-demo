const mobileHost=host=>!!host.closest?.('#grace-mobile');
const activeTurns=new WeakMap();
export function currentQuestionWindow(host){const active=activeTurns.get(host);if(active&&host.contains(active))return active;activeTurns.delete(host);return host.querySelector('.question-window[open]')||(host.dataset?.newQuestion!=='true'?host.lastElementChild:null)}
// Keep original message nodes and file buttons: no HTML interpretation or cloned handlers.
export function appendQuestionMessage(host,role,text,{card:target=null,newWindow=false,historical=false}={}){
 const node=document.createElement('div');node.className=`ai-message ${role}`;node.textContent=text;
 let card=target||currentQuestionWindow(host);
 const fresh=host.dataset.newQuestion==='true';
 // A follow-up keeps its model context, but gets its own question/answer card.
 // Only an explicit target (e.g. revealing a pending answer) reuses a card.
 if((role==='user'&&(!target||fresh||newWindow||card?.dataset?.historyOnly==='true'||!card?.querySelector('.ai-message.user')))||!card?.classList.contains('question-window')){
  if(role==='user'&&!historical)delete host.dataset.newQuestion;
  if(!mobileHost(host))for(const old of host.querySelectorAll('.question-window'))old.open=false;
  card=document.createElement('details');card.className='question-window';card.open=true;
  const title=document.createElement('summary');title.textContent=role==='user'?text:'智能体回复';card.append(title);
  const body=document.createElement('div');body.className='question-window-body';card.append(body);host.append(card);
  updateHistory(host);
  card.addEventListener('toggle',()=>{if(card.open&&!mobileHost(host))for(const other of host.querySelectorAll('.question-window'))if(other!==card)other.open=false});
 }
 if(role==='user'){if(!historical)activeTurns.set(host,card);if(card.querySelector('.ai-message.user'))node.classList.add('follow-up');card.open=true}
 card.hidden=false;card.querySelector('.question-window-body').append(node);
 if(role==='assistant')openQuestionWindow(host,card,{viewOnly:historical||!!target});
 host.scrollTop=0;const body=card.querySelector('.question-window-body');body.scrollTop=Math.max(0,body.scrollTop+node.getBoundingClientRect().top-body.getBoundingClientRect().top);
 return node;
}
export function appendQuestionMaterials(host,list){(currentQuestionWindow(host)?.querySelector('.question-window-body')||host).append(list)}

export function startNewQuestion(host){
 host.dataset.newQuestion='true';activeTurns.delete(host);
 for(const card of host.querySelectorAll('.question-window')){card.dataset.previousDemand='true';card.hidden=true;card.open=false}
 host.dispatchEvent?.(new Event('grace:new-question',{bubbles:true}));
}

const archived=card=>card.dataset?.previousDemand==='true';
function updateHistory(host){
 if(!host.parentElement.querySelector('.question-new')){const fresh=document.createElement('button');fresh.type='button';fresh.className='question-new';fresh.textContent='新需求';fresh.onclick=()=>startNewQuestion(host);host.before(fresh)}
 if(mobileHost(host)){for(const c of host.querySelectorAll('.question-window')){c.hidden=archived(c);c.open=!c.hidden}return}
 let nav=host.parentElement.querySelector('.question-history');
 if(!nav){nav=document.createElement('select');nav.className='question-history';nav.setAttribute('aria-label','查看历史问题');host.before(nav);nav.onchange=()=>{const cards=[...host.querySelectorAll('.question-window')],chosen=cards[Number(nav.value)];for(const card of cards){card.hidden=card!==chosen&&card!==cards.at(-1);card.open=card===chosen}host.scrollTop=0};}
 const cards=[...host.querySelectorAll('.question-window')];nav.replaceChildren();
 cards.forEach((card,index)=>{const option=document.createElement('option');option.value=String(index);option.textContent=`${index+1}. ${card.querySelector('summary').textContent.slice(0,65)}`;nav.append(option);card.hidden=archived(card)||index<cards.length-2});
 nav.value=String(cards.length-1);nav.hidden=cards.length<3;
}

export function openQuestionWindow(host,card,{viewOnly=false}={}){
 if(!card||!host.contains(card))return false;
 const cards=[...host.querySelectorAll('.question-window')];
 for(const c of cards){c.hidden=c!==card&&(archived(c)||!mobileHost(host)&&c!==cards.at(-1));c.open=!c.hidden&&(mobileHost(host)||c===card)}
 const nav=host.parentElement.querySelector('.question-history');if(nav)nav.value=String(cards.indexOf(card));
 if(!viewOnly)activeTurns.set(host,card);host.scrollTop=0;card.querySelector('.question-window-body').scrollTop=0;return true;
}

// History descriptors are a separate view, never the active reply or a reconstructed answer.
export function restoreHistoryQuestion(host,question,windows,onRetry){
 const card=appendQuestionMessage(host,'user',question,{newWindow:true,historical:true}).closest('.question-window');card.dataset.historyOnly='true';
 appendQuestionMessage(host,'assistant','这条历史记录只保留了问题和资料入口，没有保存完整回答。可以按当前资料重新查询。',{card,historical:true});
 const retry=document.createElement('button');retry.type='button';retry.className='question-retry';retry.textContent='按当前资料重新查询';retry.onclick=async()=>{retry.disabled=true;retry.textContent='正在重新查询…';try{await onRetry?.(question)}catch{retry.textContent='重新查询失败，请重试'}finally{retry.disabled=false;if(retry.textContent==='正在重新查询…')retry.textContent='按当前资料重新查询'}};card.querySelector('.question-window-body').append(retry);
 if(windows?.children.length)card.querySelector('.question-window-body').append(windows);return card;
}

// Move standalone citations out of the answer body after a turn is complete.
export function foldQuestionSources(node){
 if(!node?.replaceChildren)return;
 const lines=node.textContent.split('\n'),body=[],sources=[];
 for(let i=0;i<lines.length;i++){
  const match=lines[i].match(/^\s*(?:来源|出处|参考来源)\s*[:：]\s*(.*)$/u);
  if(!match){body.push(lines[i]);continue}
  let source=match[1].replace(/^(?:(?:来源|出处)\s*[:：]\s*)+/u,'');
  const legacy=source.match(/^(.+?\.(?:xlsx|xls|pdf|docx|pptx))\s*[；;]?\s*SHA256\b/iu);
  if(legacy)source=legacy[1].split(/[\\/]/u).at(-1).trim();
  if(source)sources.push(source);
  while(/^\s*https:\/\/\S+\s*$/u.test(lines[i+1]||''))sources.push(lines[++i].trim());
 }
 if(!sources.length)return;
 const details=document.createElement('details');
 details.className='grace-answer-sources';
 const summary=document.createElement('summary');
 summary.textContent='查看出处';
 const citations=document.createElement('div');
 citations.textContent=[...new Set(sources)].join('\n');
 citations.style.whiteSpace='pre-wrap';
 citations.style.overflowWrap='anywhere';
 details.append(summary,citations);
 node.replaceChildren(body.filter(line=>!/^\s*(?:资料生成日期|知识编号|知识键|版本校验)\s*[:：]/u.test(line)).join('\n').replace(/\n{3,}/gu,'\n\n').trim(),details);
}
