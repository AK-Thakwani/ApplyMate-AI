import { callBackend } from "./backend-client.mjs";
import { contactsFromSources, makeGmailRaw, publicPageUrl, validEmail } from "./application-email.mjs";
const $ = id => document.getElementById(id);
let scanContext, scannedFields = [], answers = [];
let busy = false;
const profileKeys = ["fullName", "email", "phone", "location", "linkedin", "github", "portfolio",
  "education", "skills", "projects", "experience", "achievements", "cvText"];
const draftTypes = new Set(["text", "textarea", "contenteditable", "div", "search"]);
const manualQuestion = /\b(?:authori[sz]|sponsorship|visa|citizen|nationality|eligible|eligibility|consent|certify|declaration|disabilit|veteran|gender|ethnicity|race|religion|salary|compensation|password|captcha|security|references?\b|birth|age\b|notice period|start date|social security|cnic)/i;

function showView(id) {
  document.querySelectorAll("[data-view]").forEach(button => {
    const active = button.dataset.view === id;
    button.setAttribute("aria-pressed", String(active));
    $(button.dataset.view).hidden = !active;
  });
}
async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:\/\//.test(tab.url || "")) throw Error("Open a job page and click the ApplyMate toolbar icon to grant access to that tab.");
  return tab;
}
async function pageMsg(message, tab) {
  tab ||= await activeTab();
  if (["APPLYMATE_GET_FIELDS", "APPLYMATE_GET_CONTACT_SOURCE", "APPLYMATE_GET_JOB_LISTINGS"].includes(message.type)) {
    await chrome.storage.local.setAccessLevel({accessLevel: "TRUSTED_CONTEXTS"});
    await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ["content.js"]});
  }
  return chrome.tabs.sendMessage(tab.id, message);
}
async function scannedPageMsg(type, context, items) {
  const tab = await activeTab();
  if (tab.id !== context?.tabId || tab.url !== context.url) throw Error("Return to the scanned tab or scan the current form again.");
  const result = await pageMsg({ type, scanId: context.scanId, items }, tab);
  if (!result || result.ok === false) throw Error(result?.reason || "Scan the current form again.");
  return result;
}
function status(id, message, kind = "") {
  $(id).textContent = message;
  $(id).className = "status " + kind;
}
async function profile() {
  const { profile: data = {} } = await chrome.storage.local.get("profile");
  return Object.fromEntries(profileKeys.filter(key => typeof data?.[key] === "string").map(key => [key, data[key]]));
}
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function title(field) {
  return field.label || field.name || field.id || `Field ${field.index + 1}`;
}
async function backend(path, body) {
  return (await callBackend(path, body)).json();
}
function syncControls() {
  const count = answers.filter(answer => answer.approved && answer.value.trim()).length;
  $("scanBtn").disabled = busy;
  $("suggestBtn").disabled = busy || !scanContext || !scannedFields.some(f => !f.filled && canFill(f));
  $("fillBtn").disabled = busy || !scanContext || !count;
  $("submitBtn").disabled = busy || !scanContext || !scannedFields.length;
  $("approvalCount").textContent = `${count} approved`;
  $("answersList").inert = busy;
}
async function formAction(statusId, action) {
  if (busy) return;
  busy = true;
  syncControls();
  try {
    await action();
  } catch (error) {
    status(statusId, error.message, "error");
  } finally {
    busy = false;
    syncControls();
  }
}
function canFill(field) {
  return !["checkbox", "radio", "file", "password"].includes(field.type) &&
    !manualQuestion.test([field.label, field.name, field.id].join(" ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " "));
}
async function scan() {
  await formAction("scanStatus", async () => {
    scanContext = undefined;
    scannedFields = [];
    answers = [];
    renderAnswers();
    $("fieldCount").textContent = "0 fields";
    $("fieldsList").innerHTML = "";
    $("pageInfo").textContent = "Open the application page to scan its fields.";
    status("scanStatus", "Scanning the active tab…");
    status("suggestStatus", "");
    status("fillStatus", "");
    const tab = await activeTab();
    let data;
    try {
      data = await pageMsg({type: "APPLYMATE_GET_FIELDS"}, tab);
    } catch {
      throw Error("Click the ApplyMate toolbar icon on the job page to grant access, then scan again.");
    }
    scannedFields = data.fields;
    scanContext = {tabId: tab.id, url: data.url, scanId: data.scanId};
    $("pageInfo").textContent = `${new URL(data.url).hostname} · ${data.title}`;
    $("fieldCount").textContent = `${scannedFields.length} fields`;
    $("fieldsList").innerHTML = scannedFields.map(field => {
      const state = field.filled ? "Already filled" : canFill(field) ? "Available" : "Manual";
      return `<div class="field"><strong>${esc(title(field))}</strong><small>${esc(state)}${field.required ? " · Required" : ""}</small></div>`;
    }).join("");
    status("scanStatus", scannedFields.length ? "Form ready to match." : "No supported fields found. Open the application form and scan again.");
  });
}
function localMatch(field, candidate) {
  const key = term => (term || "").toLowerCase().replace(/[^a-z]/g, "");
  const auto = field.autocomplete?.toLowerCase().split(/\s+/).at(-1);
  const label = key(field.label);
  const hint = label || key(field.name) || key(field.id);
  const names = (candidate.fullName || "").trim().split(/\s+/);
  const given = names[0];
  const family = names.length > 1 ? names.slice(1).join(" ") : "";
  if (auto === "given-name" || /^(given|first|legalfirst)name$/.test(hint)) return given;
  if (auto === "family-name" || /^(family|last|legallast|sur)name$/.test(hint)) return family;
  if (auto === "name" || /^(name|legalname|fullname|yourname|candidatename)$/.test(hint)) return candidate.fullName;
  if (auto === "email" || field.type === "email" || /^(email|emailaddress|youremail)$/.test(hint)) return candidate.email;
  if (auto === "tel" || field.type === "tel" || /^(your)?(phone|mobile|telephone)(number)?$/.test(hint)) return candidate.phone;
  if (/^(linkedin|linkedinurl|linkedinprofile|linkedinprofileurl)$/.test(hint)) return candidate.linkedin;
  if (/^(github|githuburl|githubprofile|githubprofileurl)$/.test(hint)) return candidate.github;
  if (/^(portfolio|portfoliourl|personalwebsite|website)$/.test(hint)) return candidate.portfolio;
  if (/^(currentlocation|location|citycountry)$/.test(hint)) return candidate.location;
  if (/^(city|currentcity)$/.test(hint) && candidate.location?.includes(",")) return candidate.location.split(",")[0].trim();
  if (/^(country|currentcountry|countryofresidence)$/.test(hint) && candidate.location?.includes(",")) {
    return candidate.location.split(",").at(-1).trim();
  }
  if (/^(skills|technicalskills)$/.test(hint)) return candidate.skills;
  return "";
}
function matchOption(field, value) {
  if (field.tag !== "select") return value;
  const normalized = value.toLowerCase().trim();
  const matches = field.options.filter(o => [o.value, o.text].some(v => v.toLowerCase().trim() === normalized));
  return matches.length === 1 ? matches[0].value : "";
}
async function suggest() {
  await formAction("suggestStatus", async () => {
    const candidate = await profile();
    if (!Object.values(candidate).some(value => value.trim())) throw Error("Save your profile or import a CV before matching.");
    const fields = scannedFields.filter(field => !field.filled && canFill(field));
    const drafts = [];
    const pending = [];
    answers = fields.filter(field => field.tag !== "select" || field.options.length).map(field => {
      const question = title(field);
      const matched = matchOption(field, localMatch(field, candidate) || "");
      const answer = {index: field.index, question, field, value: matched, source: matched ? "profile" : "manual", approved: false};
      if (!matched && (draftTypes.has(field.type) || field.tag === "textarea")) {
        if (pending.length < 60) pending.push({index: field.index, question: question.slice(0, 500)});
        drafts.push(answer);
      }
      return answer;
    });
    let draftError;
    if (pending.length) {
      status("suggestStatus", "Matching your profile and drafting unanswered questions…");
      try {
        const data = await backend("/api/suggest-answers", {profile: candidate, jobDescription: $("jobDescription").value, questions: pending});
        for (const answer of drafts) {
          const draft = data.answers?.find(item => item?.index === answer.index);
          if (!draft) continue;
          answer.value = typeof draft.answer === "string" ? draft.answer : "";
          answer.note = typeof draft.note === "string" ? draft.note : "";
          if (answer.value) answer.source = "ai";
        }
      } catch (error) {
        draftError = error.message;
      }
    }
    renderAnswers();
    status("suggestStatus", draftError ? `CV matches are ready. AI drafts are unavailable. ${draftError}` :
      answers.length ? "Review and approve each answer you want to fill." : "This form has no blank fields eligible for filling.",
      draftError ? "error" : "success");
  });
}
const sourceLabels = { profile: "CV / profile", ai: "AI draft", manual: "Enter answer" };
function renderAnswers() {
  $("answerCount").textContent = `${answers.length} answers`;
  $("answersList").innerHTML = answers.length ? answers.map((answer, index) => {
    const control = answer.field.tag === "select"
      ? `<select id="answer-${index}" data-answer="${index}"><option value="">Choose an option</option>${answer.field.options.map(o => `<option value="${esc(o.value)}"${o.value === answer.value ? " selected" : ""}>${esc(o.text)}</option>`).join("")}</select>`
      : `<textarea id="answer-${index}" rows="2" data-answer="${index}">${esc(answer.value)}</textarea>`;
    return `<div class="answer"><div class="answer-top"><label for="answer-${index}">${esc(answer.question)}</label><span class="tag ${answer.source}">${sourceLabels[answer.source]}</span></div>
      ${control}${answer.note ? `<small>${esc(answer.note)}</small>` : ""}
      <div class="answer-actions"><label><input type="checkbox" data-approve="${index}" ${answer.approved ? "checked" : ""} ${answer.value.trim() ? "" : "disabled"}>Approve answer</label></div></div>`;
  }).join("") : '<p class="muted small">Matched answers will appear here.</p>';
  syncControls();
}
async function fill() {
  await formAction("fillStatus", async () => {
    const approved = answers.filter(answer => answer.approved && answer.value.trim());
    if (!approved.length) return;
    const items = approved.map(({index, value}) => ({index, value: value.trim()}));
    const {results} = await scannedPageMsg("APPLYMATE_FILL_FIELDS", scanContext, items);
    const failed = results.filter(result => !result.ok);
    for (const result of results) {
      if (result.ok) answers = answers.filter(answer => answer.index !== result.index);
    }
    renderAnswers();
    const count = results.length - failed.length;
    const details = failed.map(result => `${title(scannedFields.find(field => field.index === result.index))} (${result.reason})`);
    status("fillStatus", failed.length ? `Filled ${count} of ${items.length}. ${details.join(". ")}` :
      `Filled ${count} fields. Review the application page before submitting.`, failed.length ? "error" : "success");
  });
}
async function submitApplication() {
  await formAction("fillStatus", async () => {
    if (!scanContext) return;
    const host = new URL(scanContext.url).hostname;
    if (!confirm(`Submit the application on ${host}? Confirm you reviewed the form, any declarations, and attachments.`)) return;
    const result = await scannedPageMsg("APPLYMATE_SUBMIT_APPLICATION", scanContext);
    scanContext = undefined;
    status("fillStatus", `Clicked “${result.label}”. Check the portal for confirmation.`, "success");
  });
}
async function analyze() {
  const button = $("analyzeBtn");
  button.disabled = true;
  try {
    const candidate = await profile();
    const jobDescription = $("jobDescription").value.trim();
    if (!jobDescription) throw Error("Paste a job description first.");
    if (!Object.values(candidate).some(value => value.trim())) throw Error("Save your profile or import a CV first.");
    $("analysis").textContent = "Analyzing the job description…";
    $("analysis").classList.remove("hidden");
    const data = await backend("/api/analyze", {profile: candidate, jobDescription});
    const list = (heading, items) => items?.length ? `<h3>${heading}</h3><ul>${items.map(item => `<li>${esc(item)}</li>`).join("")}</ul>` : "";
    $("analysis").innerHTML = `<strong>${esc(data.matchScore)}% estimated profile match</strong><p>${esc(data.summary)}</p>` +
      list("Strengths", data.strengths) + list("Gaps to review", data.gaps) + list("Relevant keywords", data.keywords);
  } catch (error) {
    $("analysis").textContent = error.message;
    $("analysis").classList.remove("hidden");
  } finally {
    button.disabled = false;
  }
}

function renderJobs(jobs, emptyMessage) {
  $("jobsList").innerHTML = jobs.length ? jobs.map((job, index) => {
    const description = job.description || "No description available.";
    const longDescription = description.length > 240;
    const date = Number.isFinite(Date.parse(job.date)) ? new Date(job.date).toLocaleDateString() : job.date;
    const details = [job.locationFit, job.roleFit, job.salary, date, job.source].filter(Boolean);
    const link = /^https:\/\//i.test(job.url) ? `<a href="${esc(job.url)}" target="_blank" rel="noopener">View listing</a>` : "";
    return `<article class="job-result">
      <strong>${esc(job.title)}</strong>
      <small>${esc(job.company || "Company not listed")} · ${esc(job.location)}</small>
      <div class="job-score">${esc(job.cvMatchScore ?? job.score)}% CV keyword match</div>
      <div class="job-meta">${details.map(detail => `<span>${esc(detail)}</span>`).join("")}</div>
      <p>${esc(longDescription ? description.slice(0, 240) + "…" : description)}</p>
      ${longDescription ? `<details><summary>Full description</summary><p>${esc(description)}</p></details>` : ""}
      ${job.matchedCvKeywords?.length ? `<p><small>Matches · ${esc(job.matchedCvKeywords.join(", "))}</small></p>` : ""}
      <p>${link}</p>
      <div class="button-grid">
        <button class="secondary" data-use-job="${index}" ${job.description ? "" : "disabled"}>Use description</button>
        <button class="secondary" data-email-job="${index}">Draft email</button>
        <button class="secondary" data-tailor="${index}">Tailored CV PDF</button>
      </div>
    </article>`;
  }).join("") : `<p class="muted small">${esc(emptyMessage)}</p>`;
  $("jobsList").querySelectorAll("[data-email-job]").forEach(button => {
    button.onclick = () => openEmailForJob(jobs[Number(button.dataset.emailJob)]);
  });
  $("jobsList").querySelectorAll("[data-tailor]").forEach(button => {
    button.onclick = () => downloadTailoredResume(jobs[Number(button.dataset.tailor)], button);
  });
  $("jobsList").querySelectorAll("[data-use-job]").forEach(button => {
    button.onclick = () => {
      $("jobDescription").value = jobs[Number(button.dataset.useJob)].description;
      $("analysis").classList.add("hidden");
      showView("matchView");
      $("jobDescription").focus();
    };
  });
}
async function downloadTailoredResume(job, button) {
  button.disabled = true;
  try {
    const candidate = await profile();
    if (!candidate.cvText) throw Error("Import and save your original CV from Profile first.");
    const description = job.description || $("jobDescription").value.trim();
    if (!description) throw Error("Add the listing description under Job match first.");
    status("jobsStatus", `Preparing a tailored CV for ${job.title}…`);
    const response = await callBackend("/api/tailor-cv", {profile: candidate, job: {...job, description}});
    const blob = await response.blob();
    if (blob.type !== "application/pdf") throw Error("The backend returned an unexpected file type.");
    const anchor = document.createElement("a");
    const url = URL.createObjectURL(blob);
    anchor.href = url;
    anchor.download = `${(candidate.fullName || "candidate").replace(/[^a-z0-9_-]+/gi, "-")}-tailored-resume.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    status("jobsStatus", "CV download started. Review the PDF before uploading it.", "success");
  } catch (error) {
    status("jobsStatus", error.message, "error");
  } finally {
    button.disabled = false;
  }
}
const searchButtons = ["findJobsBtn", "remoteJobsBtn", "importPortalJobsBtn"];
async function searchJobs(path, message) {
  if ($("findJobsBtn").disabled) return;
  searchButtons.forEach(id => { $(id).disabled = true; });
  $("jobsList").innerHTML = "";
  status("jobsStatus", message);
  try {
    const candidate = await profile();
    if (![candidate.cvText, candidate.skills, candidate.experience].some(value => value?.trim())) {
      throw Error("Add skills or import your CV from Profile first.");
    }
    const locationPreference = $("jobLocation").value.trim() || candidate.location || "Karachi, Pakistan";
    const body = {profile: candidate, targetRole: $("jobRole").value.trim(), locationPreference};
    if (path === "/api/jobs/match") {
      const page = await pageMsg({type: "APPLYMATE_GET_JOB_LISTINGS"});
      if (!page?.jobs?.length) throw Error("Open a portal’s job search results and import the page again.");
      body.jobs = page.jobs;
      body.sourceOrigin = new URL(page.url).origin;
    }
    const data = await backend(path, body);
    const jobs = data.jobs || [];
    const checked = Number.isInteger(data.listedCount) ? ` from ${data.listedCount} listings` : "";
    const emptyMessage = data.fallbackReason
      ? "No eligible remote listings matched. Open a local job portal and use Import current page."
      : "No listings matched your profile and location.";
    renderJobs(jobs, emptyMessage);
    const notice = data.fallbackReason ? `${data.fallbackReason} Showing remote listings. ` : "";
    status("jobsStatus", `${notice}${jobs.length} matches${checked} · ${data.source || "Job search"}`, jobs.length ? "success" : "");
  } catch (error) {
    status("jobsStatus", error.message, "error");
  } finally {
    searchButtons.forEach(id => { $(id).disabled = false; });
  }
}

document.querySelectorAll("[data-view]").forEach(button => button.onclick = () => showView(button.dataset.view));
$("answersList").addEventListener("input", event => {
  const control = event.target;
  if (control.dataset.answer == null) return;
  const answer = answers[Number(control.dataset.answer)];
  answer.value = control.value;
  answer.approved = false;
  const check = $("answersList").querySelector(`[data-approve="${control.dataset.answer}"]`);
  check.checked = false;
  check.disabled = !answer.value.trim();
  syncControls();
});
$("answersList").addEventListener("change", event => {
  const index = event.target.dataset.approve;
  if (index == null) return;
  answers[Number(index)].approved = event.target.checked;
  syncControls();
});
$("scanBtn").onclick = scan;
$("suggestBtn").onclick = suggest;
$("fillBtn").onclick = fill;
$("submitBtn").onclick = submitApplication;
$("analyzeBtn").onclick = analyze;
$("settingsBtn").onclick = () => chrome.runtime.openOptionsPage();
$("findJobsBtn").onclick = () => searchJobs("/api/jobs", "Searching Google Jobs…");
$("remoteJobsBtn").onclick = () => searchJobs("/api/jobs/remote", "Searching Remote OK…");
$("importPortalJobsBtn").onclick = () => searchJobs("/api/jobs/match", "Reading visible listings…");
let selectedEmailJob;
let emailOperation = false;
let lastSavedEmail;
const emailControls = ["draftApplicationEmail", "findEmailContacts", "scanEmailTab", "saveGmailDraft", "openGmailCompose"];

function openEmailForJob(job) {
  if (emailOperation) return;
  if (($("applicationBody").value.trim() || $("applicationTo").value.trim()) &&
      !confirm("Replace the email currently open in ApplyMate with this listing?")) return;
  selectedEmailJob = job;
  $("emailCompany").value = job.company || "";
  $("emailRole").value = job.title || "";
  $("emailJobDescription").value = (job.description || "").slice(0, 16000);
  $("emailSourceUrl").value = /^https:\/\//i.test(job.url) ? job.url : "";
  for (const id of ["applicationTo", "applicationSubject", "applicationBody", "applicationAttachment"]) $(id).value = "";
  for (const id of ["emailDraftStatus", "emailContactStatus", "gmailStatus"]) status(id, "");
  $("emailContacts").replaceChildren();
  showView("emailView");
}

async function runEmailAction(statusId, action) {
  if (emailOperation) return;
  emailOperation = true;
  emailControls.forEach(id => { $(id).disabled = true; });
  try {
    await action();
  } catch (error) {
    status(statusId, error.message, "error");
  } finally {
    emailOperation = false;
    emailControls.forEach(id => { $(id).disabled = false; });
  }
}

async function draftApplicationEmail() {
  await runEmailAction("emailDraftStatus", async () => {
    const job = {
      company: $("emailCompany").value.trim(), title: $("emailRole").value.trim(),
      description: $("emailJobDescription").value.trim()
    };
    if (!job.company || !job.title || !job.description) throw Error("Enter the company, role, and job description.");
    if ($("applicationBody").value.trim() && !confirm("Replace the current subject and message with a new AI draft?")) return;
    status("emailDraftStatus", "Writing a draft based on your CV…");
    const before = [$("applicationSubject").value, $("applicationBody").value];
    const data = await backend("/api/draft-application-email", {profile: await profile(), job});
    if (before[0] !== $("applicationSubject").value || before[1] !== $("applicationBody").value ||
        job.company !== $("emailCompany").value.trim() || job.title !== $("emailRole").value.trim() ||
        job.description !== $("emailJobDescription").value.trim()) {
      throw Error("The job or message changed while the draft was being prepared. Draft again when ready.");
    }
    $("applicationSubject").value = data.subject;
    $("applicationBody").value = data.body;
    status("emailDraftStatus", "Draft ready. Check the details and add a recipient and CV.", "success");
  });
}

async function readEmailSource(input) {
  const url = publicPageUrl(input);
  const response = await fetch(url.href, {
    credentials: "omit", redirect: "error", signal: AbortSignal.timeout(9000),
    headers: {"Accept": "text/html"}
  });
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) {
    throw Error("Open the original job or careers page and use Scan open job page.");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = "", size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1500000) break;
      html += decoder.decode(value, {stream: true});
    }
  } finally {
    await reader.cancel();
  }
  const template = document.createElement("template");
  template.innerHTML = html + decoder.decode();
  const root = template.content;
  root.querySelectorAll("script,style,template,noscript,svg").forEach(element => element.remove());
  root.querySelectorAll("br").forEach(element => element.replaceWith("\n"));
  root.querySelectorAll("p,li,div,h1,h2,h3,section,footer").forEach(element => element.append("\n"));
  const main = root.querySelector("main, [role=main], article") || root;
  const mailLinks = Array.from(root.querySelectorAll("a[href^='mailto:' i]")).slice(0, 100).map(link => ({
    href: link.getAttribute("href"), text: link.parentElement?.textContent?.trim().slice(0, 230)
  }));
  const related = new Set();
  for (const link of root.querySelectorAll("a[href]")) {
    if (!/\b(?:careers?|jobs|recruitment|contact(?: us)?)\b/i.test(link.textContent?.trim())) continue;
    try {
      const target = publicPageUrl(new URL(link.getAttribute("href"), url).href);
      if (target.origin === url.origin && target.href !== url.href) related.add(target.href);
    } catch {
      continue;
    }
    if (related.size === 2) break;
  }
  return {url: url.href, text: main.textContent.slice(0, 60000), mailLinks, related: [...related]};
}

function renderEmailContacts(contacts) {
  $("emailContacts").innerHTML = contacts.map((contact, index) => {
    const source = /^https?:\/\//i.test(contact.url || "")
      ? `<a href="${esc(contact.url)}" target="_blank" rel="noopener noreferrer">${esc(contact.label || new URL(contact.url).hostname)}</a>`
      : `<span>${esc(contact.label || "Selected job description")}</span>`;
    return `<article class="job-result"><strong>${esc(contact.email)}</strong>
      <small>${contact.hiring ? "Hiring context" : "Public contact · verify before use"} · ${source}</small>
      ${contact.context ? `<p>${esc(contact.context)}</p>` : ""}
      <button class="secondary full" data-email-contact="${index}">Use this address</button></article>`;
  }).join("");
  $("emailContacts").querySelectorAll("[data-email-contact]").forEach(button => {
    button.onclick = () => {
      $("applicationTo").value = contacts[Number(button.dataset.emailContact)].email;
      $("applicationTo").focus();
    };
  });
}

async function findEmailContacts(fromTab) {
  await runEmailAction("emailContactStatus", async () => {
    $("emailContacts").replaceChildren();
    status("emailContactStatus", "Looking for public email addresses…");
    const sourceUrl = $("emailSourceUrl").value.trim();
    if (!fromTab && sourceUrl) {
      const origin = publicPageUrl(sourceUrl).origin;
      const granted = await chrome.permissions.request({origins: [origin + "/*"]});
      if (!granted) throw Error("Allow access to the public careers site or use Scan open job page.");
    }
    const sourceText = $("emailJobDescription").value;
    const listingUrl = selectedEmailJob?.description?.slice(0, 16000) === sourceText ? selectedEmailJob.url : "";
    const sources = [{url: listingUrl, label: "Job description", text: sourceText}];
    let unavailable = false;
    if (fromTab) {
      try {
        const page = await pageMsg({type: "APPLYMATE_GET_CONTACT_SOURCE"});
        if (!page?.url) throw Error("No response from the open page.");
        sources.unshift(page);
      } catch {
        unavailable = true;
      }
    } else if (sourceUrl) {
      publicPageUrl(sourceUrl);
      try {
        const page = await readEmailSource(sourceUrl);
        sources.unshift(page);
        if (!contactsFromSources(sources).some(contact => contact.hiring)) {
          const related = await Promise.allSettled(page.related.map(readEmailSource));
          for (const result of related) if (result.status === "fulfilled") sources.push(result.value);
        }
      } catch {
        unavailable = true;
      }
    }
    const contacts = contactsFromSources(sources);
    renderEmailContacts(contacts);
    const message = contacts.length ? `Found ${contacts.length} public ${contacts.length === 1 ? "address" : "addresses"}. Check the source and select one.` :
      "No public email found. Check the official careers page or use the employer’s application link.";
    status("emailContactStatus", unavailable ? message + " The page could not be read directly. Open or refresh it and scan the tab." : message,
      contacts.length ? "success" : "");
  });
}

function reviewedEmail() {
  const draft = {
    to: $("applicationTo").value.trim(), subject: $("applicationSubject").value.trim(),
    body: $("applicationBody").value.trim(), file: $("applicationAttachment").files[0]
  };
  if (!validEmail(draft.to) || !draft.subject || !draft.body) throw Error("Enter a valid recipient, subject, and message before continuing.");
  return draft;
}

async function saveGmailDraft() {
  await runEmailAction("gmailStatus", async () => {
    const draft = reviewedEmail();
    if (!chrome.runtime.getManifest().oauth2?.client_id) {
      throw Error("Direct Gmail draft creation needs a Gmail connection. Use Open Gmail compose now, or follow the Gmail setup in the README.");
    }
    if (!await chrome.permissions.request({permissions: ["identity"], origins: ["https://gmail.googleapis.com/*"]})) throw Error("Allow the Gmail connection or use Open Gmail compose.");
    status("gmailStatus", "Connecting to Gmail…");
    const {token} = await chrome.identity.getAuthToken({interactive: true});
    if (!token) throw Error("Gmail connection was canceled.");
    const raw = await makeGmailRaw(draft);
    const signature = [draft.to, draft.subject, draft.body, draft.file?.name, draft.file?.size, draft.file?.lastModified].join("\0");
    if (signature === lastSavedEmail) throw Error("This version is already in Gmail Drafts.");
    let response;
    try {
      response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/drafts", {
        method: "POST", signal: AbortSignal.timeout(30000), redirect: "error", credentials: "omit",
        headers: {Authorization: `Bearer ${token}`, "Content-Type": "application/json"},
        body: JSON.stringify({message: {raw}})
      });
    } catch {
      throw Error("Gmail did not confirm the draft. Check Gmail Drafts before retrying.");
    }
    if (response.status === 401) {
      await chrome.identity.removeCachedAuthToken({token});
      throw Error("Gmail authorization expired. Click Save Gmail draft again to reconnect.");
    }
    if (!response.ok) {
      throw Error(`Gmail returned HTTP ${response.status}. Check Gmail setup and permissions.`);
    }
    lastSavedEmail = signature;
    status("gmailStatus", draft.file ? "Saved to Gmail Drafts with the selected CV." : "Saved to Gmail Drafts.", "success");
  });
}

async function openGmailCompose() {
  await runEmailAction("gmailStatus", async () => {
    const draft = reviewedEmail();
    const url = new URL("https://mail.google.com/mail/");
    url.search = new URLSearchParams({view: "cm", fs: "1", to: draft.to, su: draft.subject, body: draft.body});
    await chrome.tabs.create({url: url.href});
    status("gmailStatus", draft.file ? "Gmail compose opened. Add the selected CV in Gmail before sending." : "Gmail compose opened for review.", "success");
  });
}

$("draftApplicationEmail").onclick = draftApplicationEmail;
$("findEmailContacts").onclick = () => findEmailContacts(false);
$("scanEmailTab").onclick = () => findEmailContacts(true);
$("saveGmailDraft").onclick = saveGmailDraft;
$("openGmailCompose").onclick = openGmailCompose;

showView("formView");
renderAnswers();
