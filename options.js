import { callBackend, parseBackendUrl } from "./backend-client.mjs";
const ids=["fullName","email","phone","location","linkedin","github","portfolio","education","skills","projects","experience","achievements"];
let extracted={};
const $=id=>document.getElementById(id);
async function load(){const d=await chrome.storage.local.get(["profile","settings"]);const p=d.profile||{};ids.forEach(id=>$(id).value=p[id]||"");$("backendUrl").value=d.settings?.backendUrl||"http://localhost:8787";$("backendToken").value=d.settings?.backendToken||"";}
async function currentProfile(){const p={};ids.forEach(id=>p[id]=$(id).value.trim());return p;}
async function save(){const {profile:storedProfile={}}=await chrome.storage.local.get("profile");await chrome.storage.local.set({profile:{...storedProfile,...(await currentProfile())}});$("saveStatus").textContent="Profile saved locally in Chrome.";}
$("saveBtn").addEventListener("click",save);
$("parseCvBtn").addEventListener("click",async()=>{
 const file=$("cvFile").files[0];if(!file){$("cvStatus").textContent="Choose a PDF or DOCX file first.";return;}
 $("parseCvBtn").disabled=true; $("cvPreview").classList.add("hidden"); extracted={};
 $("cvStatus").textContent="Sending CV to your configured backend and AI provider for text extraction...";
 try{
  const form=new FormData();form.append("cv",file);
  const data=await (await callBackend("/api/parse-cv", form, 50000)).json();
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
    const url = parseBackendUrl($("backendUrl").value.trim());
    const backendToken = $("backendToken").value.trim();
    if (backendToken && (!/^[\x21-\x7e]+$/.test(backendToken) || backendToken.length > 512)) {
      throw Error("Use an access token of up to 512 printable characters with no spaces.");
    }
    if (url.protocol === "https:" && !await chrome.permissions.request({origins: [`${url.protocol}//${url.hostname}/*`]})) {
      throw Error("Allow access to this backend to save its address.");
    }
    await chrome.storage.local.set({settings:{backendUrl:url.href.replace(/\/$/, ""), backendToken}});
    $("backendStatus").textContent = "Backend address saved.";
  } catch (error) {
    $("backendStatus").textContent = error.message;
  }
});
$("exportBtn").addEventListener("click", async () => {
  const {profile = {}} = await chrome.storage.local.get("profile");
  const url = URL.createObjectURL(new Blob([JSON.stringify({profile}, null, 2)], {type:"application/json"}));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "applymate-profile-backup.json";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$("importFile").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 1024 * 1024) throw Error("Backup is too large.");
    const { profile } = JSON.parse(await file.text());
    if (!profile || typeof profile !== "object" || Array.isArray(profile)) throw Error("Invalid backup.");
    const reviewed = Object.fromEntries([...ids, "cvText"].filter(key => typeof profile[key] === "string")
      .map(key => [key, profile[key].slice(0, key === "cvText" ? 30000 : 8000)]));
    await chrome.storage.local.set({profile: reviewed});
    await load();
    $("saveStatus").textContent = "Profile imported.";
  } catch {
    $("saveStatus").textContent = "Choose a valid ApplyMate profile backup up to 1 MB.";
  }
});
load();
