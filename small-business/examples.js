/* Small business page: open each service example in a dialog. Moved out of the page so the site CSP needs no inline script for it. */
{const dlg=document.getElementById('exdlg');
const open=c=>{document.getElementById('exttl').textContent=c.querySelector('h3').textContent;document.getElementById('exbody').innerHTML=c.querySelector('.ex').innerHTML;dlg.showModal();dlg.scrollTop=0};
for(const c of document.querySelectorAll('.svc')){c.tabIndex=0;c.setAttribute('role','button');c.setAttribute('aria-haspopup','dialog');
 c.addEventListener('click',()=>open(c));
 c.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(c)}})}
dlg.querySelector('.x').addEventListener('click',()=>dlg.close());
dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});
const h=decodeURIComponent(location.hash.slice(1));const hc=h&&document.getElementById(h);if(hc&&hc.classList.contains('svc')){hc.scrollIntoView({block:'center'});open(hc)}}
