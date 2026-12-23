const ids=["fullName","email","phone","location","linkedin","github","portfolio","education","skills","projects","experience","achievements"];
let extracted={};
const $=id=>document.getElementById(id);
async function load(){const d=await chrome.storage.local.get(["profile","settings"]);const p=d.profile||{};ids.forEach(id=>$(id).value=p[id]||"");$("backendUrl").value=d.settings?.backendUrl||"http://localhost:8787";}
async function currentProfile(){const p={};ids.forEach(id=>p[id]=$(id).value.trim());return p;}
async function save(){const {profile:storedProfile={}}=await chrome.storage.local.get("profile");await chrome.storage.local.set({profile:{...storedProfile,...(await currentProfile())}});$("saveStatus").textContent="Profile saved locally in Chrome.";}
$("saveBtn").addEventListener("click",save);
$("parseCvBtn").addEventListener("click",async()=>{
 const file=$("cvFile").files[0];if(!file){$("cvStatus").textContent="Choose a PDF or DOCX file first.";return;}
 $("parseCvBtn").disabled=true; $("cvPreview").classList.add("hidden"); extracted={};
 const {settings={}}=await chrome.storage.local.get("settings");const base=(settings.backendUrl||"http://localhost:8787").replace(/\/$/,"");
 $("cvStatus").textContent="Sending CV to your configured backend and AI provider for text extraction...";
 try{
  const form=new FormData();form.append("cv",file);
  const r=await fetch(`${base}/api/parse-cv`,{method:"POST",body:form,signal:AbortSignal.timeout(50000)});
  const data=await r.json();if(!r.ok)throw new Error(data.error||`Server error ${r.status}`);
  extracted=data.profile||{};$("cvPreview").classList.remove("hidden");
  $("extractedFields").innerHTML=ids.map(id=>`<label>${id.replace(/[A-Z]/g,m=>" "+m).replace(/^./,m=>m.toUpperCase())}<textarea data-extracted="${id}" rows="${["projects","experience","education","skills","achievements"].includes(id)?3:1}">${escapeHtml(extracted[id]||"")}</textarea></label>`).join("");
  $("cvStatus").textContent="CV parsed. Check the extracted details and correct any mistakes before saving.";
 }catch(e){$("cvStatus").textContent="Could not parse CV: "+e.message;}finally{$("parseCvBtn").disabled=false;}
});
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
$("saveExtractedBtn").addEventListener("click",async()=>{
 document.querySelectorAll("[data-extracted]").forEach(el=>{const id=el.dataset.extracted;if(el.value.trim() || extracted[id]) $(id).value=el.value.trim();});
 const p=await currentProfile();p.cvText=extracted.cvText||"";
 await chrome.storage.local.set({profile:p});
 $("cvStatus").textContent="Reviewed CV details saved."; $("cvPreview").classList.add("hidden");
});
$("saveBackendBtn").addEventListener("click", async () => {
  try {
    const url = new URL($("backendUrl").value.trim());
    const local = ["localhost", "127.0.0.1"].includes(url.hostname);
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && local)) || url.username || url.password || url.search || url.hash) {
      throw Error("Use HTTPS or a local HTTP backend address.");
    }
    const backendUrl = url.href.replace(/\/$/, "");
    await chrome.storage.local.set({settings:{backendUrl}});
    $("backendStatus").textContent = "Backend address saved.";
  } catch (error) {
    $("backendStatus").textContent = error.message;
  }
});
$("exportBtn").addEventListener("click",async()=>{const d=await chrome.storage.local.get(["profile","settings"]);const blob=new Blob([JSON.stringify(d,null,2)],{type:"application/json"});const u=URL.createObjectURL(blob);const a=document.createElement("a");a.href=u;a.download="applymate-profile-backup.json";a.click();URL.revokeObjectURL(u);});
$("importFile").addEventListener("change",async e=>{const f=e.target.files[0];if(!f)return;try{const d=JSON.parse(await f.text());if(d.profile)await chrome.storage.local.set({profile:d.profile});if(d.settings)await chrome.storage.local.set({settings:d.settings});await load();$("saveStatus").textContent="Profile imported.";}catch{$("saveStatus").textContent="Invalid JSON file.";}});load();
