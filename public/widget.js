"use strict";(()=>{function ve(ee){let L=new TextDecoder("utf-8",{fatal:!1}),r="",S,O,q=[];function M(){q.length===0&&S===void 0&&O===void 0||(ee({id:S,event:O,data:q.join(`
`)}),S=void 0,O=void 0,q=[])}function w(g){let y=g.endsWith("\r")?g.slice(0,-1):g;if(y===""){M();return}if(y.startsWith(":"))return;let o=y.indexOf(":"),i=o===-1?y:y.slice(0,o),a=o===-1?"":y.slice(o+1);a.startsWith(" ")&&(a=a.slice(1)),i==="id"?a.includes("\0")||(S=a):i==="event"?O=a:i==="data"&&q.push(a)}return{push(g){r+=L.decode(g,{stream:!0});let y=r.indexOf(`
`);for(;y!==-1;){let o=r.slice(0,y);r=r.slice(y+1),w(o),y=r.indexOf(`
`)}},end(){r+=L.decode(),r.length>0&&(w(r),r=""),M()}}}function we(ee,L){return`pagebell:${ee}:${L}:${window.location.origin}`}function ge(){return typeof crypto<"u"&&typeof crypto.randomUUID=="function"?crypto.randomUUID():`act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,10)}`}(function(){let L=document.currentScript;if(!L)return;let r=L.dataset.site?.trim();if(!r)return;let S;try{S=new URL(L.src,window.location.href).origin}catch{return}let O=`${S}::${r}`;if(window.__pagebellMounted=window.__pagebellMounted||{},window.__pagebellMounted[O])return;window.__pagebellMounted[O]=!0;let q=new Map;function M(){let o=we(S,r);try{let i=window.sessionStorage.getItem(o)??q.get(o);if(!i)return null;let a=JSON.parse(i);return a.token&&a.conversationId?{token:a.token,conversationId:a.conversationId}:null}catch{let i=q.get(o);if(!i)return null;let a=JSON.parse(i);return a.token&&a.conversationId?{token:a.token,conversationId:a.conversationId}:null}}function w(o){let i=we(S,r);if(!o){q.delete(i);try{window.sessionStorage.removeItem(i)}catch{}return}let a=JSON.stringify(o);q.set(i,a);try{window.sessionStorage.setItem(i,a)}catch{}}async function g(o,i,a,te){let F={"Content-Type":"application/json",...te};a&&(F.Authorization=`Bearer ${a}`);let m=await fetch(`${S}/api/widget/${encodeURIComponent(r)}${o}`,{method:"POST",credentials:"omit",headers:F,body:JSON.stringify(i)}),P=null;try{P=await m.json()}catch{P=null}return{ok:m.ok,status:m.status,data:P,retryAfter:m.headers.get("retry-after")}}async function y(){let o=null;for(let e=0;e<2;e+=1)try{let t=await g("/bootstrap",{});if(t.ok&&t.data){o=t.data;break}if(t.status===403||t.status===404)return}catch{e===0&&await new Promise(t=>setTimeout(t,500))}if(!o)return;let i=document.createElement("div");i.setAttribute("data-pagebell-host",r);let a=i.attachShadow({mode:"open"}),te=document.createElement("style"),F=o.position==="left";te.textContent=`
      :host {
        all: initial;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        color: #0f172a;
      }
      *, *::before, *::after { box-sizing: border-box; }
      .launcher {
        position: fixed;
        bottom: max(16px, env(safe-area-inset-bottom));
        ${F?"left: 16px;":"right: 16px;"}
        z-index: 2147483000;
        min-width: 44px;
        min-height: 44px;
        padding: 0 18px;
        border-radius: 9999px;
        border: 2px solid transparent;
        background: ${o.color};
        color: #ffffff;
        font: 600 14px/1 system-ui, sans-serif;
        cursor: pointer;
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.22);
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }
      .badge {
        display: none;
        width: 8px;
        height: 8px;
        border-radius: 9999px;
        background: #fbbf24;
      }
      .badge.visible { display: inline-block; }
      button:focus-visible, textarea:focus-visible {
        outline: 2px solid #0f172a;
        outline-offset: 2px;
      }
      .panel {
        position: fixed;
        bottom: calc(70px + env(safe-area-inset-bottom));
        ${F?"left: 16px;":"right: 16px;"}
        z-index: 2147483001;
        width: min(380px, calc(100vw - 24px));
        height: min(560px, calc(100dvh - 96px));
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 14px;
        box-shadow: 0 16px 40px rgba(15, 23, 42, 0.22);
        display: none;
        flex-direction: column;
        overflow: hidden;
      }
      .panel.open { display: flex; }
      @media (max-width: 480px) {
        .panel {
          inset: 0;
          width: 100vw;
          height: 100dvh;
          border-radius: 0;
          border: none;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        * { transition: none !important; animation: none !important; }
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 12px 14px;
        background: ${o.color};
        color: #ffffff;
      }
      .title { margin: 0; font-size: 15px; font-weight: 600; flex: 1; }
      .handover-btn {
        min-height: 36px;
        padding: 0 10px;
        border: 1px solid rgba(255,255,255,0.4);
        border-radius: 8px;
        background: rgba(255,255,255,0.14);
        color: #ffffff;
        font: 500 12px/1 system-ui, sans-serif;
        cursor: pointer;
      }
      .handover-btn:disabled { opacity: 0.7; cursor: default; }
      .close-btn {
        min-width: 36px;
        min-height: 36px;
        border: none;
        border-radius: 8px;
        background: rgba(255,255,255,0.16);
        color: #ffffff;
        font-size: 18px;
        cursor: pointer;
      }
      .log {
        flex: 1;
        overflow-y: auto;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        background: #f8fafc;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
      .disclosure {
        font-size: 12px;
        line-height: 1.45;
        color: #334155;
        background: #f1f5f9;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        padding: 8px 10px;
      }
      .older-btn, .new-msg-btn, .action-btn {
        align-self: center;
        min-height: 36px;
        padding: 4px 12px;
        border-radius: 8px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #0f172a;
        font: 500 12px/1.2 system-ui, sans-serif;
        cursor: pointer;
      }
      .msg {
        max-width: 88%;
        padding: 10px 12px;
        border-radius: 12px;
        font-size: 14px;
        line-height: 1.45;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .msg.visitor {
        align-self: flex-end;
        background: ${o.color};
        color: #ffffff;
      }
      .msg.assistant {
        align-self: flex-start;
        background: #ffffff;
        color: #0f172a;
        border: 1px solid #e2e8f0;
      }
      .speaker {
        display: block;
        font-size: 11px;
        font-weight: 600;
        color: #475569;
        margin-bottom: 4px;
      }
      .sources {
        margin-top: 8px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .source-btn {
        align-self: flex-start;
        min-height: 32px;
        background: #f1f5f9;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        padding: 4px 8px;
        font-size: 12px;
        color: #0f172a;
        cursor: pointer;
      }
      .excerpt {
        font-size: 12px;
        color: #334155;
        background: #f8fafc;
        border-left: 2px solid ${o.color};
        padding: 6px 8px;
      }
      .status-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 4px 12px;
        font-size: 12px;
        color: #334155;
        background: #ffffff;
        border-top: 1px solid #f1f5f9;
        min-height: 24px;
      }
      .composer {
        display: flex;
        gap: 8px;
        padding: 10px 12px calc(10px + env(safe-area-inset-bottom));
        border-top: 1px solid #e2e8f0;
        background: #ffffff;
      }
      .input {
        flex: 1;
        min-height: 40px;
        max-height: 100px;
        resize: none;
        border: 1px solid #94a3b8;
        border-radius: 8px;
        padding: 8px 10px;
        font: 14px/1.4 system-ui, sans-serif;
        color: #0f172a;
      }
      .send-btn {
        min-height: 40px;
        padding: 0 14px;
        border: none;
        border-radius: 8px;
        background: ${o.color};
        color: #ffffff;
        font: 600 14px/1 system-ui, sans-serif;
        cursor: pointer;
      }
      .send-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    `;let m=document.createElement("button");m.type="button",m.className="launcher",m.setAttribute("aria-expanded","false"),m.setAttribute("aria-label",`Open chat with ${o.displayName}`);let P=document.createElement("span");P.textContent="Chat";let U=document.createElement("span");U.className="badge",U.setAttribute("aria-hidden","true"),m.append(P,U);let A=document.createElement("div");A.className="panel",A.setAttribute("role","dialog"),A.setAttribute("aria-modal","true"),A.setAttribute("aria-labelledby","pb-title");let de=document.createElement("div");de.className="header";let ne=document.createElement("h2");ne.id="pb-title",ne.className="title",ne.textContent=o.displayName;let f=document.createElement("button");f.type="button",f.className="handover-btn",f.textContent="Talk to a person";let D=document.createElement("button");D.type="button",D.className="close-btn",D.setAttribute("aria-label","Close chat"),D.textContent="\xD7",de.append(ne,f,D);let b=document.createElement("div");b.className="log",b.setAttribute("role","log");let se=document.createElement("div");se.className="sr-only",se.setAttribute("aria-live","polite");let le=document.createElement("div");le.className="status-bar";let v=document.createElement("span"),l=document.createElement("button");l.type="button",l.className="action-btn",l.style.display="none",le.append(v,l);let Y=document.createElement("form");Y.className="composer";let p=document.createElement("textarea");p.className="input",p.rows=1,p.placeholder="Ask a question\u2026",p.setAttribute("aria-label","Message");let T=document.createElement("button");T.type="submit",T.className="send-btn",T.textContent="Send",T.disabled=!0,Y.append(p,T),A.append(de,b,se,le,Y),a.append(te,m,A),document.body.appendChild(i);let V=!1,x="bot",z=null,$=!1,h=[],G=!1,W=null,K="0",B=null,ce=0,Q=null,ue=!1,j=null,oe=new Set;function me(e){e.status!=="complete"||oe.has(e.id)||(oe.add(e.id),e.role!=="visitor"&&(se.textContent=`${e.role==="owner"?"Shop team":"AI assistant"}: ${e.body}`))}function k(){if($){v.textContent="This session has expired. Start a new chat to continue.",l.textContent="Start new chat",l.style.display="inline-block",f.disabled=!0,p.disabled=!0,T.disabled=!0;return}p.disabled=x==="closed",x==="closed"?(v.textContent="This conversation has ended.",l.textContent="Start new chat",l.style.display="inline-block",f.disabled=!0):x==="waiting"?(v.textContent="Your request is in the team\u2019s inbox (AI paused). You can add details here.",l.style.display="none",z?(f.textContent="Request sent",f.disabled=!0):(f.textContent="Talk to a person",f.disabled=!1)):x==="human"?(v.textContent="A team member has joined.",l.style.display="none",f.textContent="Shop team active",f.disabled=!0):(j||(v.textContent="",l.style.display="none"),f.textContent="Talk to a person",f.disabled=!1)}function C(e=!1){let t=b.scrollHeight-b.scrollTop,n=t-b.clientHeight<48;b.replaceChildren();let c=document.createElement("div");if(c.className="disclosure",c.textContent=o.disclosureText,b.appendChild(c),G&&W!==null){let s=document.createElement("button");s.type="button",s.className="older-btn",s.textContent="Load earlier messages",s.addEventListener("click",()=>{ke()}),b.appendChild(s)}let E=document.createElement("div");E.className="msg assistant";let d=document.createElement("span");d.className="speaker",d.textContent="AI assistant";let u=document.createElement("span");u.textContent=o.greeting,E.append(d,u),b.appendChild(E);for(let s of h){let R=document.createElement("div");if(R.className=`msg ${s.role==="visitor"?"visitor":"assistant"}`,s.role!=="visitor"){let N=document.createElement("span");N.className="speaker",N.textContent=s.role==="owner"?"Shop team":"AI assistant",R.appendChild(N)}let H=document.createElement("span");if(H.textContent=s.body,R.appendChild(H),s.citations&&s.citations.length>0){let N=document.createElement("div");N.className="sources";let Z=new Set;for(let I of s.citations){let re=I.page?`${I.title} \xB7 Page ${I.page}`:`Source \xB7 ${I.title}`,he=`${re}::${I.excerpt}`;if(Z.has(he))continue;Z.add(he);let _=document.createElement("button");_.type="button",_.className="source-btn",_.textContent=re,_.setAttribute("aria-expanded","false");let J=document.createElement("div");J.className="excerpt",J.textContent=I.excerpt,J.style.display="none",_.addEventListener("click",()=>{let ye=J.style.display!=="none";J.style.display=ye?"none":"block",_.setAttribute("aria-expanded",ye?"false":"true")}),N.append(_,J)}R.appendChild(N)}b.appendChild(R)}e?b.scrollTop=b.scrollHeight-t:n&&(b.scrollTop=b.scrollHeight)}function X(e){let t=h.findIndex(n=>n.id===e.id||e.clientActionId&&n.clientActionId===e.clientActionId);t>=0?h[t]=e:(h.push(e),h.sort((n,c)=>n.seq-c.seq))}async function ke(){let e=M();if(!e||W===null)return;let t=await g("/history",{conversationId:e.conversationId,beforeSeq:W},e.token);if(t.ok&&t.data){for(let n of t.data.messages)X(n);G=t.data.hasOlder,W=t.data.olderBeforeSeq,C(!0)}}function ae(){if(Q||$)return;let e=[500,1e3,2e3,4e3,8e3],t=e[Math.min(ce,e.length-1)],n=Math.round(t*(.8+Math.random()*.4));ce+=1,v.textContent="Reconnecting\u2026",Q=setTimeout(()=>{Q=null,be()},n)}async function be(){let e=M();if(!e)return;let t=await g("/snapshot",{conversationId:e.conversationId},e.token);if(t.status===401||t.status===403||t.status===404){w(null),$=!0,h=[],k(),C();return}if(t.ok&&t.data){x=t.data.state,z=t.data.humanRequestedAt,G=t.data.hasOlder,W=t.data.olderBeforeSeq,K=t.data.eventCursor;for(let n of t.data.messages)X(n),oe.add(n.id);k(),C(),fe(e.token,e.conversationId)}else ae()}async function fe(e,t){B&&B.abort(),B=new AbortController;try{let n=await fetch(`${S}/api/widget/${encodeURIComponent(r)}/events`,{method:"POST",credentials:"omit",headers:{"Content-Type":"application/json",Authorization:`Bearer ${e}`},body:JSON.stringify({conversationId:t,after:K}),signal:B.signal});if(n.status===410){await be();return}if(n.status===401||n.status===403){w(null),$=!0,h=[],k(),C();return}if(!n.ok||!n.body){ae();return}ce=0,k();let c=n.body.getReader(),E=ve(d=>{if(d.id&&(K=d.id),!d.data)return;let u=JSON.parse(d.data);if(d.event==="message.saved"){let s=u.message;X(s),me(s),!V&&s.role!=="visitor"&&U.classList.add("visible"),C()}else if(d.event==="answer.unit"){v.textContent="";let s=u.messageId,R=u.seq,H=u.text,N=u.unitIndex,Z=u.source,I=h.find(re=>re.id===s);I?(I.body=I.body?`${I.body}

${H}`:H,I.citations.push({...Z,unitIndex:N})):X({id:s,seq:R,role:"assistant",kind:"answer",status:"partial",body:H,citations:[{...Z,unitIndex:N}]}),C()}else if(d.event==="answer.final"){let s=u.message;X(s),me(s),V||U.classList.add("visible"),(s.kind==="unknown"||s.kind==="notice")&&(x="waiting"),k(),C()}else if(d.event==="thread.changed"){let s=u.state;s&&(x=s),"humanRequestedAt"in u&&(z=u.humanRequestedAt??null),k()}else if(d.event==="answer.withdrawn"){let s=u.messageId;h=h.filter(R=>R.id!==s),C()}else d.event==="access.revoked"&&(w(null),$=!0,h=[],k(),C())});for(;;){let{done:d,value:u}=await c.read();if(d)break;u&&E.push(u)}E.end(),!B.signal.aborted&&!$&&ae()}catch{!B?.signal.aborted&&!$&&ae()}}async function ie(){$=!1;let e=M();if(!e){let n=await g("/sessions",{});if(!n.ok||!n.data)return v.textContent="Unable to start chat right now.",null;e={token:n.data.token,conversationId:n.data.conversationId},w(e)}let t=await g("/snapshot",{conversationId:e.conversationId},e.token);if(t.status===401||t.status===404){w(null);let n=await g("/sessions",{});if(!n.ok||!n.data)return null;e={token:n.data.token,conversationId:n.data.conversationId},w(e),x="bot",z=null,h=[],G=!1,W=null,K="0"}else if(t.ok&&t.data){x=t.data.state,z=t.data.humanRequestedAt,h=t.data.messages;for(let n of h)oe.add(n.id);G=t.data.hasOlder,W=t.data.olderBeforeSeq,K=t.data.eventCursor}return k(),C(),fe(e.token,e.conversationId),e}async function xe(e,t){let n=M()??await ie();if(n){x==="bot"&&(v.textContent="Checking the shop\u2019s information\u2026");try{let c=await g("/messages",{conversationId:n.conversationId,text:e},n.token,{"Idempotency-Key":t});if(c.ok){j=null,c.data?.state&&(x=c.data.state),k();return}if(c.status===429){let E=c.retryAfter||"a few";v.textContent=`You can send another message in ${E} seconds.`,p.value=e,T.disabled=!1;return}if(c.status===401){w(null),$=!0,k();return}j={text:e,actionId:t},v.textContent="Could not send message.",l.textContent="Try again",l.style.display="inline-block"}catch{j={text:e,actionId:t},v.textContent="Connection lost while sending.",l.textContent="Try again",l.style.display="inline-block"}}}l.addEventListener("click",async()=>{if($||x==="closed"){let e=M();if(x==="closed"&&e){let t=await g("/restart",{conversationId:e.conversationId},e.token,{"Idempotency-Key":ge()});if(t.ok&&t.data){w({token:e.token,conversationId:t.data.conversationId}),x="bot",z=null,h=[],K="0",k(),C(),fe(e.token,t.data.conversationId);return}}w(null),await ie();return}if(j){let e=j;l.style.display="none",await xe(e.text,e.actionId)}}),f.addEventListener("click",async()=>{let e=M()??await ie();if(!e)return;f.disabled=!0;let t=await g("/handover",{conversationId:e.conversationId},e.token,{"Idempotency-Key":ge()});t.ok&&t.data&&(x=t.data.state,z=t.data.humanRequestedAt),k()});function Ce(){V=!0,U.classList.remove("visible"),A.classList.add("open"),m.setAttribute("aria-expanded","true"),C(),p.focus(),ie()}function pe(){V=!1,A.classList.remove("open"),m.setAttribute("aria-expanded","false"),m.focus()}m.addEventListener("click",()=>{V?pe():Ce()}),D.addEventListener("click",pe),A.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault(),pe();return}if(e.key==="Tab"){let t=Array.from(A.querySelectorAll('button:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(d=>d.offsetParent!==null);if(t.length===0)return;let n=t[0],c=t[t.length-1],E=a.activeElement;e.shiftKey&&E===n?(e.preventDefault(),c.focus()):!e.shiftKey&&E===c&&(e.preventDefault(),n.focus())}}),p.addEventListener("compositionstart",()=>{ue=!0}),p.addEventListener("compositionend",()=>{ue=!1}),p.addEventListener("input",()=>{let e=p.value.trim();T.disabled=e.length===0||[...e].length>2e3}),p.addEventListener("keydown",e=>{e.key==="Enter"&&!e.shiftKey&&!ue&&(e.preventDefault(),T.disabled||Y.requestSubmit())}),Y.addEventListener("submit",async e=>{e.preventDefault();let t=p.value.trim();t&&(p.value="",T.disabled=!0,await xe(t,ge()))}),window.addEventListener("pagehide",()=>{B&&B.abort(),Q&&clearTimeout(Q)})}y()})();})();
