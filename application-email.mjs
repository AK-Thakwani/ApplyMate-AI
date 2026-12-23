const recruiterWords = /\b(?:careers?|recruit(?:ing|er|ment)?|hiring|talent|human resources|apply|applications?|resume|cv|jobs|hr)\b/i;
const emailPattern = /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
const addressPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const avoid = /^(?:no-?reply|do-?not-?reply|unsubscribe|abuse|privacy|security|postmaster|webmaster)(?:[+._-]|$)/i;

export function validEmail(value) {
  return typeof value === "string" && value.length <= 254 && addressPattern.test(value);
}

export function contactsFromSources(sources) {
  const byAddress = new Map();
  for (const {url, text = "", mailLinks = [], label} of sources) {
    const sections = text.split(/\r?\n/);
    const entries = sections.flatMap((line, index) => Array.from(line.matchAll(emailPattern), match => ({
      email: match[0],
      context: [
        sections[index - 1]?.slice(-120),
        line.slice(Math.max(0, match.index - 110), match.index + match[0].length + 100),
        sections[index + 1]?.slice(0, 80)
      ].filter(Boolean).join(" ")
    })));
    for (const link of mailLinks) {
      const href = link.href.split("?")[0].slice(7);
      try {
        entries.push(...decodeURIComponent(href).split(",").map(email => ({email: email.trim(), context: link.text || ""})));
      } catch {
        // Malformed escapes are common in copied links.
      }
    }
    for (const {email, context} of entries) {
      const [local, domain] = email.toLowerCase().split("@");
      if (!validEmail(email) || avoid.test(local) || /^(?:example\.(?:com|org|net)|test\.com)$/.test(domain)) continue;
      const hiring = recruiterWords.test(local.replace(/[._+-]/g, " ")) || recruiterWords.test(context);
      const contact = {email, url, label, hiring, context: context.trim().replace(/\s+/g, " ").slice(0, 190)};
      const prior = byAddress.get(email.toLowerCase());
      if (!prior || (hiring && !prior.hiring)) byAddress.set(email.toLowerCase(), contact);
    }
  }
  return Array.from(byAddress.values()).sort((a, b) => Number(b.hiring) - Number(a.hiring)).slice(0, 12);
}

export function publicPageUrl(value) {
  const url = new URL(value);
  const host = url.hostname;
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !host.includes(".") || /^[\d.]+$/.test(host) || /\.(?:localhost|local|internal|test)\.?$/i.test(host)) {
    throw Error("Enter a public HTTPS job or careers page.");
  }
  url.hash = "";
  return url;
}

function base64(bytes) {
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
  }
  return btoa(chunks.join(""));
}
const utf8Base64 = value => base64(new TextEncoder().encode(value));
const wrap = value => value.match(/.{1,76}/g)?.join("\r\n") || "";

export async function makeGmailRaw({to, subject, body, file}) {
  if (!validEmail(to) || !subject.trim() || !body.trim() || /[\r\n]/.test(subject)) {
    throw Error("Review the recipient, subject, and message first.");
  }
  // Fold encoded words so Unicode and long subjects stay MIME-compliant.
  const encodedSubject = [];
  let part = "";
  const encoder = new TextEncoder();
  for (const char of subject) {
    if (encoder.encode(part + char).length > 42) {
      encodedSubject.push(`=?UTF-8?B?${utf8Base64(part)}?=`);
      part = "";
    }
    part += char;
  }
  if (part) encodedSubject.push(`=?UTF-8?B?${utf8Base64(part)}?=`);
  const headers = [`To: ${to}`, `Subject: ${encodedSubject.join("\r\n ")}`, "MIME-Version: 1.0"];
  const textPart = [
    'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "",
    wrap(utf8Base64(body.replace(/\r?\n/g, "\r\n")))
  ];
  let lines = [...headers, ...textPart];
  if (file) {
    const type = /\.pdf$/i.test(file.name) ? "application/pdf" :
      /\.docx$/i.test(file.name) ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "";
    if (!type || !file.size || file.size > 5 * 1024 * 1024) throw Error("Choose a PDF or DOCX CV up to 5 MB.");
    const name = file.name.replace(/[^a-z0-9_.-]/gi, "_").slice(-100);
    const boundary = `applymate_${crypto.randomUUID()}`;
    lines = [...headers, `Content-Type: multipart/mixed; boundary="${boundary}"`, "",
      `--${boundary}`, ...textPart, `--${boundary}`,
      `Content-Type: ${type}`, `Content-Disposition: attachment; filename="${name}"`,
      "Content-Transfer-Encoding: base64", "", wrap(base64(new Uint8Array(await file.arrayBuffer()))),
      `--${boundary}--`];
  }
  return utf8Base64(lines.join("\r\n") + "\r\n").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
