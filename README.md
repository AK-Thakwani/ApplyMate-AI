# ApplyMate AI

This MVP lets a user upload a text-based PDF or DOCX CV, extract structured profile details with an AI model, review those details, and use the CV/profile to match and draft job-application form answers.

## What is included
- Chrome Manifest V3 extension with a side panel.
- Visible HTML form field detection and basic filling.
- CV upload endpoint supporting PDF and DOCX.
- Text extraction with `pdf-parse` and `mammoth`.
- AI-based CV information extraction into structured fields.
- User review/edit before extracted information is saved to Chrome local storage.
- AI-generated answers for unknown text questions, with approval required before filling.
- Job description/profile comparison.
- Automated Google Jobs discovery via SerpApi, Remote OK search, and click-to-import matching for visible listings on the active portal tab.
- Tailored, ATS-friendly PDF generation for a selected job, grounded in the saved CV/profile and the listing description.
- Optional final submission after a separate confirmation for an unchanged same-site HTTPS form using POST.
- No automatic portal login, resume upload, CAPTCHA handling, legal declarations, or email notifications.

## Install extension
1. Clone or download this repository.
2. Open `chrome://extensions`.
3. Enable Developer mode and click Load unpacked. If ApplyMate is already loaded from this folder, click Reload and refresh any open application pages.
4. Select this project folder (the one containing `manifest.json`).
5. Open the side panel from the ApplyMate toolbar icon. Click the icon again when switching to a different job site to give ApplyMate access to the current tab.

## Start backend (Node.js 22.3+)
```bash
cd server
npm ci
```
Create `server/.env` locally. Set `AI_API_KEY` for AI features and `SERPAPI_API_KEY` for Google Jobs. Keep both API keys on the backend. Git ignores `.env` and its variants. Get a SerpApi key and see its current account limits in the [Google Jobs API docs](https://serpapi.com/google-jobs-api).
```bash
npm start
```
Check `http://localhost:8787/health`.

Keep the backend on localhost for personal use. To bind to a network interface, set `APPLYMATE_EXTENSION_ID` and a private `APPLYMATE_API_TOKEN` of at least 32 bytes. Serve it through HTTPS and enter the token in the extension’s backend settings. If a reverse proxy forwards to a loopback backend, set the token and extension ID there as well. Profile exports contain the profile and CV text. Treat backup files as personal documents.

## Job search fallback

If SerpApi reaches its search limit or its API key is missing, **Search Google Jobs** switches to Remote OK. The results panel shows which source was used. Remote OK provides remote roles. For local listings, open a job portal and select **Import current page**.

## Run backend tests

```bash
node --test server/tests/*.test.mjs
```

## Parse your CV
1. Open Profile from the side panel.
2. Upload a PDF or DOCX CV.
3. Click Parse CV.
4. Review and correct every extracted field.
5. Click Save approved CV details.
6. Use Search jobs automatically to query Google Jobs through SerpApi for your target role and Karachi, Pakistan by default (or another entered city/country). Google Jobs may aggregate listings from Indeed and other sources, but does not guarantee coverage of every portal. You can also search the Remote OK feed or open a portal's job-search results page and import its visible listings. The extension attempts common layouts for Indeed, LinkedIn, Rozee.pk, Mustakbil, Bayt, and Glassdoor, with a generic fallback. Results show a heuristic CV match score.
7. Select Download tailored ATS CV PDF on a matched listing. ApplyMate uses the original saved CV and job description to create a PDF; review its accuracy before uploading it yourself.
8. Open the job application page, scan its form, then choose Match profile & draft answers. Review and approve each answer you want filled. ApplyMate keeps existing form values and asks for a fresh scan after the page changes. Review the resulting form and attachments before confirming Review & submit.

## Draft an application email

1. Choose **Draft email** on a listing in **Find jobs**, or open **Email** and add the company, role, and description.
2. Choose **Draft from my CV** to write a subject and message. Review them for accuracy and check the employer's application instructions.
3. Choose **Find public emails** to look through the job description and supplied public page. When those contain no hiring contact, ApplyMate can also read up to two same-site careers or contact links. Use **Scan open job page** when the listing is already loaded or the site requires JavaScript. Review the source beside an address before selecting it.
4. Add your CV and use **Save Gmail draft** if Gmail API access is connected. **Open Gmail compose** works with an existing Gmail login and fills the recipient, subject, and message. Add the CV in Gmail before sending when using compose.

### Connect Gmail for direct draft creation

The unpacked copy needs an OAuth client for its own extension ID. Read the ID from `chrome://extensions` after loading ApplyMate. Enable the Gmail API in a Google Cloud project, configure the OAuth consent screen, and create an OAuth client of type **Chrome Extension** using that extension ID. If the OAuth app is in testing, add the Gmail account as a test user. Add the following top-level object to `manifest.json`, using your actual OAuth client ID, then reload the extension.

```json
"oauth2": {
  "client_id": "YOUR_CLIENT_ID.apps.googleusercontent.com",
  "scopes": ["https://www.googleapis.com/auth/gmail.compose"]
}
```

When you choose **Save Gmail draft**, Chrome requests permission and asks you to authorize the Gmail connection. ApplyMate calls Gmail's draft endpoint using the Chrome-managed OAuth token. The CV attachment goes directly to Gmail. The CV and job description used to write the email go to the configured AI backend in the same way as other AI features. Open the resulting message in Gmail Drafts to review and send it yourself.

- [Chrome Extension OAuth setup](https://developer.chrome.com/docs/extensions/how-to/integrate/oauth)
- [Gmail draft method](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/create)


## Important limitations
- Scanned/image-only PDFs need OCR; this MVP reports when it cannot extract enough text.
- The AI extraction is a draft. Always verify names, dates, skills, education and experience.
- CV contents are sent to the configured backend and AI provider for extraction, answer generation, and resume tailoring. Only upload a CV if you are comfortable with that processing.
- Automated job search sends only your role query and location to SerpApi; CV matching happens on your backend. SerpApi/Google Jobs is an aggregator, not a guarantee of results from every job portal.
- Form detection supports currently visible native inputs, textareas, select elements and contenteditable elements. Scan again after moving to another step; only the controls from the most recent scan can be filled. Shadow DOM, iframes and complex custom controls are not supported.
- Remote OK search still uses its public remote-only feed, which can be delayed by 24 hours. Portal import reads only visible job cards already loaded on the active page; it does not crawl sites, access portal accounts, or bypass site protections. Card extraction uses common portal layouts and generic selectors, so some sites or redesigns may require adapter updates. Imported jobs are limited to internship/trainee titles and listings matching the selected city or country. Results require at least one matched saved skill or three matched CV keywords. CV match scores are heuristic, not hiring predictions.
- Final submission works only when exactly one visible submit button is found in the scanned form. Portals with multi-step forms, custom controls, or multiple submit controls require manual submission. ApplyMate does not decide legal/work-authorization answers.
- The tailored summary is AI-generated and may need correction; the source CV's structured sections are retained, and the original CV text is included if those sections are unavailable. The PDF is downloaded to the user's device; ApplyMate does not automatically upload it to portals. Email notifications are not configured.
- Job-listing scores measure CV keyword overlap. Job match provides a model-generated estimate and highlights strengths and gaps.
