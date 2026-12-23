import PDFDocument from "pdfkit";

function printable(value, maxLength = 5000) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[^\x20-\x7e\n]/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function createResumePdf(resume, job) {
  const document = new PDFDocument({
    size: "LETTER",
    margins: { top: 48, bottom: 48, left: 54, right: 54 },
    info: { Title: `${printable(resume.fullName, 100) || "Candidate"} - Resume` }
  });
  const chunks = [];
  const result = new Promise((resolve, reject) => {
    document.on("data", chunk => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
  });
  const width = document.page.width - document.page.margins.left - document.page.margins.right;
  const section = (heading, value, maxLength = 5000) => {
    const body = printable(value, maxLength);
    if (!body) return;
    document.moveDown(0.7).font("Helvetica-Bold").fontSize(11).text(heading.toUpperCase(), { width });
    document.moveDown(0.25).font("Helvetica").fontSize(9.5).text(body, { width, lineGap: 2 });
  };
  const contact = [resume.email, resume.phone, resume.location, resume.linkedin, resume.github, resume.portfolio]
    .map(value => printable(value, 300))
    .filter(Boolean)
    .join(" | ");

  document.font("Helvetica-Bold").fontSize(20).text(printable(resume.fullName, 100) || "Candidate", { width });
  if (contact) document.moveDown(0.3).font("Helvetica").fontSize(9).text(contact, { width });
  const target = [printable(job.position, 200), printable(job.company, 200)].filter(Boolean).join(" - ");
  if (target) document.moveDown(0.5).font("Helvetica-Bold").fontSize(10).text(`Target role: ${target}`, { width });

  section("Professional Summary", resume.summary);
  const sections = [
    ["Skills", resume.skills],
    ["Experience", resume.experience],
    ["Projects", resume.projects],
    ["Education", resume.education],
    ["Achievements", resume.achievements]
  ];
  if (sections.some(([, value]) => printable(value))) {
    for (const [heading, value] of sections) section(heading, value);
  } else {
    section("Original CV", resume.originalCv, 30000);
  }
  document.end();
  return result;
}
