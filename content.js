(() => {
  if (window.__applyMateInstalled) return;
  window.__applyMateInstalled = true;
  const visible = el => {
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    return s.display !== "none" && s.visibility !== "hidden" && r.width > 0 && r.height > 0 && !el.disabled;
  };
  const excludedTypes = new Set(["hidden","submit","button","image","reset","file","password"]);
  const clean = s => (s || "").replace(/\s+/g, " ").trim();
  const sensitiveAutocomplete = /(?:^|\s)(?:username|current-password|new-password|one-time-code|cc-[a-z-]+|transaction-[a-z-]+)(?:\s|$)/i;
  const sensitiveFields = /\b(?:password|passcode|secret|otp|verification code|credit card|debit card|card number|cvv|cvc|bank account|routing number|iban|ssn|social security|cnic)\b/i;
  let scannedElements = [], snapshot = [], scanId, scannedUrl, submitted = false;
  let scannedForms = new Map();
  function isScannable(el) {
    const hint = [labelFor(el), el.name, el.id].join(" ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ");
    return visible(el) && !el.readOnly && !el.matches?.(":disabled") &&
      !el.closest("[inert], [aria-hidden=true]") && !excludedTypes.has((el.type || "").toLowerCase()) &&
      !sensitiveAutocomplete.test(el.getAttribute("autocomplete") || "") && !sensitiveFields.test(hint);
  }
  function formTarget(form, submitter) {
    const action = submitter?.getAttribute("formaction") ?? form.getAttribute("action") ?? location.href;
    const method = submitter?.getAttribute("formmethod") ?? form.getAttribute("method") ?? "get";
    const target = new URL(action || location.href, document.baseURI);
    return { url: target, method: method.toLowerCase() };
  }
  function labelFor(el) {
    const referenced = (el.getAttribute("aria-labelledby") || "").split(/\s+/)
      .map(id => document.getElementById?.(id)?.textContent).filter(Boolean).join(" ");
    const labels = Array.from(el.labels || [], label => label.innerText || label.textContent).join(" ");
    return clean(referenced || el.getAttribute("aria-label") || labels ||
      el.closest("label")?.innerText || el.getAttribute("placeholder") || el.name || el.id);
  }
  const fieldValue = el => el.isContentEditable ? el.textContent || "" : el.value || "";
  const fieldIdentity = el => JSON.stringify([labelFor(el), el.name, el.id, el.type, el.tagName]);
  const available = (el, index) => el?.isConnected && isScannable(el) &&
    fieldIdentity(el) === snapshot[index]?.identity && el.form === snapshot[index]?.form;

  function fields() {
    scanId = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
    scannedUrl = location.href;
    submitted = false;
    scannedElements = Array.from(document.querySelectorAll("input,textarea,select,[contenteditable='true']")).filter(isScannable).slice(0, 150);
    scannedForms = new Map();
    for (const {form} of scannedElements) {
      if (!form || scannedForms.has(form)) continue;
      const submitters = Array.from(form.querySelectorAll("button:not([type]),button[type='submit'],input[type='submit']"));
      const destinations = new Map();
      for (const button of submitters) {
        try {
          const target = formTarget(form, button);
          destinations.set(button, target.method + " " + target.url.href);
        } catch {
          continue;
        }
      }
      scannedForms.set(form, destinations);
    }
    snapshot = scannedElements.map(el => ({ identity: fieldIdentity(el), form: el.form }));
    return scannedElements.map((el, index) => ({
      index, tag: el.tagName.toLowerCase(), type: (el.type || el.tagName).toLowerCase(),
      label: labelFor(el), name: el.name || "", id: el.id || "",
      autocomplete: el.getAttribute("autocomplete") || "",
      placeholder: el.placeholder || "", required: !!el.required || el.getAttribute("aria-required") === "true",
      filled: el.type === "checkbox" || el.type === "radio" ? el.checked : Boolean(fieldValue(el).trim()),
      options: el.tagName === "SELECT" ? Array.from(el.options)
        .filter(option => !option.disabled && !option.closest?.("optgroup:disabled") && option.value)
        .map(option => ({ value: option.value, text: clean(option.textContent) })) : []
    }));
  }
  function firstMatch(root, selectors) {
    for (const selector of selectors) {
      const el = root.querySelector(selector);
      if (el) return el;
    }
    return null;
  }
  function textOf(el) {
    return clean(el?.innerText || el?.textContent || "");
  }
  function portalJobs() {
    const cardSelectors = [
      ".job_seen_beacon",
      ".jobs-search-results__list-item",
      ".job-card-container",
      ".jobsearch-ResultsList li",
      "[data-testid='slider_item']",
      "[data-job-id]",
      "[data-jk]",
      "[data-js-job-id]",
      "[class*='job-card']",
      "[class*='jobCard']",
      "[class*='job-listing']",
      "[class*='jobListing']",
      "[class*='job-item']",
      "[class*='jobItem']",
      ".job",
      "article"
    ];
    const cards = new Set();
    for (const selector of cardSelectors) {
      for (const card of document.querySelectorAll(selector)) {
        if (visible(card)) cards.add(card);
      }
    }
    for (const anchor of document.querySelectorAll("a[href*='/job'],a[href*='/jobs'],a[data-jk]")) {
      if (!visible(anchor)) continue;
      const card = anchor.closest("article,li,[class*='job'],[data-job-id]") || anchor.parentElement;
      if (card && visible(card)) cards.add(card);
    }

    const jobs = [];
    const seen = new Set();
    for (const card of cards) {
      const titleEl = firstMatch(card, [
        "h1 a","h2 a","h3 a","[data-testid*='job-title'] a","[class*='jobTitle'] a",
        "[class*='job-title'] a","h1","h2","h3","[data-testid*='job-title']",
        "[class*='jobTitle']","[class*='job-title']"
      ]);
      const anchors = Array.from(card.querySelectorAll("a[href]"));
      const link = titleEl?.closest("a")
        || (card.matches("a[href]") ? card : null)
        || anchors.find(anchor => textOf(anchor));
      const title = textOf(titleEl) || (card.matches("a[href]") ? textOf(card) : "");
      if (!title || !link) continue;

      let url;
      try {
        url = new URL(link.getAttribute("href"), location.href);
      } catch {
        continue;
      }
      if (url.protocol !== "https:" || seen.has(url.href)) continue;

      const company = textOf(firstMatch(card, [
        "[data-testid*='company']","[class*='companyName']","[class*='company-name']",
        "[class*='company_location']","[class*='employer']"
      ]));
      const jobLocation = textOf(firstMatch(card, [
        "[data-testid*='location']","[class*='companyLocation']","[class*='job-location']",
        "[class*='location']"
      ]));
      const description = textOf(firstMatch(card, [
        "[data-testid*='snippet']","[class*='job-snippet']","[class*='description']",
        "[class*='summary']"
      ]));
      const salary = textOf(firstMatch(card, ["[data-testid*='salary']","[class*='salary']"]));
      const date = textOf(firstMatch(card, ["time","[class*='date']"]));
      seen.add(url.href);
      jobs.push({
        id: card.getAttribute("data-jk") || card.getAttribute("data-job-id") || url.href,
        position: title.slice(0, 200),
        company: company.slice(0, 200),
        location: jobLocation.slice(0, 200),
        description: description.slice(0, 3000),
        salary: salary.slice(0, 200),
        date: date.slice(0, 100),
        url: url.href
      });
      if (jobs.length >= 100) break;
    }
    return { url: location.href, title: document.title, jobs };
  }
  function setValue(el,value) {
    const proto = el.tagName==="TEXTAREA" ? HTMLTextAreaElement.prototype :
      el.tagName==="SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto,"value")?.set;
    if (setter) setter.call(el,value); else el.value=value;
    el.dispatchEvent(new Event("input",{bubbles:true}));
    el.dispatchEvent(new Event("change",{bubbles:true}));
    el.dispatchEvent(new Event("blur",{bubbles:true}));
  }
  function fill(items) {
    const results=[];
    for (const item of items || []) {
      const el=Number.isInteger(item.index) ? scannedElements[item.index] : null;
      if (location.href !== scannedUrl || !available(el, item.index)) {
        results.push({index:item.index,ok:false,reason:"Field changed or is no longer available; scan again"});
        continue;
      }
      if (!item.value) { results.push({index:item.index,ok:false,reason:"Answer is empty"}); continue; }
      if (["checkbox","radio","file","submit","button"].includes((el.type||"").toLowerCase())) {
        results.push({index:item.index,ok:false,reason:"Manual review required"}); continue;
      }
      if (fieldValue(el).trim() && el.value !== item.value) {
        results.push({index:item.index,ok:false,reason:"Field already has a value"}); continue;
      }
      let expected = item.value;
      if (el.tagName==="SELECT") {
        const v=String(item.value).toLowerCase();
        const selectable = Array.from(el.options).filter(o => o.value && !o.disabled && !o.closest?.("optgroup:disabled"));
        const opt = selectable.find(o => o.value === item.value) ||
          selectable.find(o => clean(o.textContent).toLowerCase() === v);
        if (!opt) { results.push({index:item.index,ok:false,reason:"No matching option"}); continue; }
        expected = opt.value; setValue(el, expected);
      } else if (el.isContentEditable) {
        el.textContent=String(item.value); el.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertText",data:String(item.value)}));
      } else setValue(el,String(item.value));
      const ok = available(el, item.index) && fieldValue(el) === expected && el.validity?.valid !== false;
      results.push({index:item.index,ok,reason:ok ? undefined : "The portal rejected or changed the value"});
    }
    return results;
  }
  function submitApplication() {
    const forms = [...new Set(scannedElements.map((el, index) => available(el, index) ? el.form : null).filter(Boolean))];
    if (forms.length > 1) return { ok: false, reason: "Multiple forms found. Submit the application directly on the page." };
    const candidates = [...new Set(forms.flatMap(form =>
      Array.from(form.querySelectorAll("button:not([type]),button[type='submit'],input[type='submit']"))
    ).filter(visible))];
    if (candidates.length !== 1) {
      return {
        ok: false,
        reason: candidates.length
          ? "Multiple submit buttons found; submit manually after review"
          : "No clear submit button found in the scanned application form"
      };
    }
    const button = candidates[0];
    try {
      const {url, method} = formTarget(button.form, button);
      const scannedDestination = scannedForms.get(button.form)?.get(button);
      if (url.protocol !== "https:" || url.origin !== location.origin || url.username || url.password ||
          method !== "post" || scannedDestination !== method + " " + url.href) {
        return {ok: false, reason: "Review and submit directly on the page. ApplyMate requires an unchanged same-site HTTPS POST form."};
      }
    } catch {
      return {ok: false, reason: "The submission destination could not be verified. Submit directly on the page."};
    }
    const label = clean(button.innerText || button.value || button.getAttribute("aria-label") || "").slice(0, 100);
    if (!/^(?:submit(?: (?:my |your )?application)?|apply(?: now)?|send application)$/i.test(label)) {
      return { ok: false, reason: "The form button does not clearly indicate final submission; submit manually" };
    }
    if (submitted) return { ok: false, reason: "A submission click was already sent for this scan" };
    if (button.form?.checkValidity?.() === false) {
      button.form.reportValidity?.();
      return { ok: false, reason: "Complete the required fields and check invalid entries on the page" };
    }
    submitted = true;
    button.click();
    return { ok: true, label };
  }
  function applicationContactSource() {
    const main = document.querySelector("main, [role=main], article") || document.body;
    return {
      url: location.href,
      text: (main?.innerText || "").slice(0, 60000),
      mailLinks: Array.from(document.querySelectorAll("a[href^='mailto:' i]")).filter(visible).slice(0, 100)
        .map(link => ({href: link.getAttribute("href"), text: clean(link.parentElement?.innerText).slice(0, 230)}))
    };
  }
  chrome.runtime.onMessage.addListener((message, _sender, send) => {
    if (_sender.id !== chrome.runtime.id) return;
    if (message?.type === "APPLYMATE_GET_FIELDS") {
      const detected = fields();
      send({ url: location.href, title: document.title, scanId, fields: detected });
    } else if (message?.type === "APPLYMATE_GET_CONTACT_SOURCE") {
      send(applicationContactSource());
    } else if (message?.type === "APPLYMATE_GET_JOB_LISTINGS") {
      send(portalJobs());
    } else if (["APPLYMATE_FILL_FIELDS", "APPLYMATE_SUBMIT_APPLICATION"].includes(message?.type)) {
      if (!scanId || message.scanId !== scanId || location.href !== scannedUrl) {
        send({ ok: false, reason: "The application page changed. Scan the form again." });
      } else if (message.type === "APPLYMATE_FILL_FIELDS") {
        send({ results: fill(message.items) });
      } else {
        send(submitApplication());
      }
    }
  });
})();
