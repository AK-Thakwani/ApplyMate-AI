const FEED_URL = "https://remoteok.com/api";
const CACHE_MS = 6 * 60 * 60 * 1000;
const DEFAULT_LOCATION = "Karachi, Pakistan";
const STOP_WORDS = new Set([
  "about","above","after","again","against","all","also","and","any","are","because","been","before",
  "being","below","between","both","but","can","could","did","does","doing","during","each","few",
  "for","from","further","had","has","have","having","here","how","into","its","more","most","not",
  "now","off","once","only","other","our","out","over","own","same","should","some","such","than",
  "that","the","their","them","then","there","these","they","this","those","through","too","under",
  "until","very","was","were","what","when","where","which","while","who","why","with","would",
  "you","your","role","work","working","team","teams","using","including","across","within","software",
  "developer","developers","engineer","engineers","development","application","applications","experience",
  "years","responsibilities","company","companies","product","products","job","opportunity","candidate",
  "required","requirements","ability","strong","excellent","professional"
]);
class GoogleJobsUnavailable extends Error {}

let cachedJobs = null;
let cacheExpiresAt = 0;

function asText(value) {
  if (Array.isArray(value)) return value.map(asText).join(" ");
  return typeof value === "string" ? value : "";
}

function tokens(value) {
  return new Set((asText(value).toLowerCase().match(/[a-z][a-z0-9+#.-]{1,}/g) || [])
    .filter(token => !STOP_WORDS.has(token)));
}

function coverage(needles, haystack) {
  if (!needles.size) return null;
  let matches = 0;
  for (const token of needles) if (haystack.has(token)) matches++;
  return matches / needles.size;
}

function cleanDescription(value) {
  return asText(value)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 12000);
}

function safeSourceUrl(value, sourceOrigin = "", allowExternalHttps = false) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return "";
    if (!sourceOrigin) {
      if (allowExternalHttps) return url.href;
      return url.hostname === "remoteok.com" || url.hostname === "www.remoteok.com" ? url.href : "";
    }
    const source = new URL(sourceOrigin);
    if (source.protocol !== "https:") return "";
    const sameSite = (host, base) => host === base || host.endsWith(`.${base}`);
    return sameSite(url.hostname, source.hostname) || sameSite(source.hostname, url.hostname) ? url.href : "";
  } catch {
    return "";
  }
}

function normalizeLocation(value) {
  return asText(value).toLowerCase().replace(/[^a-z0-9,;]+/g, " ").trim().replace(/\s+/g, " ");
}

function locationFit(jobLocation, preferredLocation) {
  const job = normalizeLocation(jobLocation);
  const preference = normalizeLocation(preferredLocation);
  if (!job || !preference) return "";

  const parts = preference.split(/[;,]+/).map(part => part.trim()).filter(Boolean);
  const city = parts[0];
  if (city && new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(job)) {
    return "In your city";
  }

  const country = parts.length > 1 ? parts[parts.length - 1] : "";
  if (country && new RegExp(`\\b${country.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(job)) {
    const listingParts = job.split(/[;,]+/).map(part => part.trim()).filter(Boolean);
    const specifiedPlaces = listingParts.filter(part => !/\b(?:remote|hybrid|onsite|worldwide|anywhere|global)\b/.test(part));
    if (specifiedPlaces.every(part => part === country)) return "In your country; city not specified";
  }

  if (parts.length === 1 && job === preference) return "Matches your location";
  return "";
}

function isInternshipOrTrainee(title) {
  const value = asText(title).toLowerCase();
  return /\b(?:intern(?:ship)?|trainee)\b/.test(value)
    && !/\b(?:junior|jr\.?|senior|sr\.?|mid[- ]level)\b/.test(value);
}

export function inferSeniority(profile) {
  const source = [
    profile.experience,
    profile.cvText,
    profile.skills
  ].map(asText).join(" ").toLowerCase();
  if (/\b(intern(ship)?|trainee|junior|entry[- ]level|new grad|graduate role)\b/.test(source)) return "Entry";
  if (/\b(principal|staff engineer|lead engineer|engineering lead|director|head of|senior|sr\.?)\b/.test(source)) return "Senior";
  const years = [...source.matchAll(/\b(\d+(?:\.\d+)?)\+?\s*(?:years?|yrs?)\b/g)].map(match => Number(match[1]));
  if (years.length) {
    const maxYears = Math.max(...years);
    if (maxYears < 2) return "Entry";
    if (maxYears < 5) return "Mid";
    return "Senior";
  }
  return "Unknown";
}

export function rankRemoteJobs(profile = {}, rawJobs = [], targetRole = "", options = {}) {
  const currentLevel = inferSeniority(profile);
  const preferredLocation = asText(profile.location).trim() || DEFAULT_LOCATION;
  const profileText = [
    profile.skills,
    profile.experience,
    profile.education,
    profile.projects,
    profile.achievements,
    profile.cvText
  ].map(asText).join(" ");
  const profileTerms = tokens(profileText);
  const skillTerms = tokens(profile.skills);
  const roleTerms = tokens(targetRole);

  const jobs = rawJobs
    .filter(job => job && job.id && isInternshipOrTrainee(job.position || job.title))
    .map(job => {
      const title = asText(job.position || job.title).trim();
      const location = asText(job.location).trim();
      const matchedLocation = options.allowWorldwide && /^(worldwide|anywhere|global)$/i.test(location) ? "Worldwide remote" : locationFit(location, preferredLocation);
      if (!matchedLocation) return null;
      const description = cleanDescription(job.description);
      const tags = Array.isArray(job.tags) ? job.tags.map(asText).filter(Boolean) : [];
      const searchable = tokens([title, tags.join(" "), description].join(" "));
      const titleSearchable = tokens([title, tags.join(" ")].join(" "));
      const matchedSkills = [...skillTerms].filter(token => searchable.has(token)).sort();
      const matchedCvKeywords = [...profileTerms].filter(token => searchable.has(token)).sort().slice(0, 8);
      if (!matchedSkills.length && matchedCvKeywords.length < 3) return null;
      const components = [];
      const skillCoverage = coverage(skillTerms, searchable);
      const profileCoverage = coverage(profileTerms, searchable);
      const roleCoverage = coverage(roleTerms, titleSearchable);
      if (skillCoverage !== null) components.push([skillCoverage, 0.65]);
      if (profileCoverage !== null) components.push([profileCoverage, 0.35]);
      const totalWeight = components.reduce((sum, component) => sum + component[1], 0);
      const cvMatchScore = totalWeight
        ? Math.round(100 * components.reduce((sum, component) => sum + component[0] * component[1], 0) / totalWeight)
        : 0;

      return {
        id: String(job.id),
        title,
        company: asText(job.company).trim(),
        location: location || "Location not specified",
        locationFit: matchedLocation,
        tags,
        description,
        matchedSkills,
        matchedCvKeywords,
        salary: asText(job.salary).trim(),
        date: asText(job.date).trim(),
        url: safeSourceUrl(job.url || job.apply_url, options.sourceOrigin, options.allowExternalHttps),
        score: cvMatchScore,
        cvMatchScore,
        levelFit: "Internship / trainee",
        roleFit: roleCoverage === null ? "" : `${Math.round(roleCoverage * 100)}% target-role keyword match`,
        source: asText(job.source) || options.sourceName || "Remote OK"
      };
    })
    .filter(job => job && job.title && job.url)
    .sort((a, b) => b.cvMatchScore - a.cvMatchScore || b.date.localeCompare(a.date))
    .slice(0, 30);

  return { currentLevel, jobs };
}

export async function findRemoteJobs(profile, targetRole = "", locationPreference = "") {
  if (!cachedJobs || Date.now() >= cacheExpiresAt) {
    const response = await fetch(FEED_URL, {
      headers: { "Accept": "application/json", "User-Agent": "ApplyMateAI/0.3" },
      redirect: "error", signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error(`Remote OK returned HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error("Remote OK returned an invalid jobs feed");
    cachedJobs = data.filter(job => job && job.id);
    cacheExpiresAt = Date.now() + CACHE_MS;
  }
  const preferredLocation = asText(locationPreference).trim() || asText(profile.location).trim() || DEFAULT_LOCATION;
  return {
    ...rankRemoteJobs({ ...profile, location: preferredLocation }, cachedJobs, targetRole, {allowWorldwide: true}),
    source: "Remote OK",
    locationPreference: preferredLocation,
    cachedUntil: new Date(cacheExpiresAt).toISOString()
  };
}

export async function findGoogleJobs(profile = {}, targetRole = "", locationPreference = "") {
  const apiKey = process.env.SERPAPI_API_KEY;
  if (!apiKey) throw new GoogleJobsUnavailable("Google Jobs API key is not configured.");

  const preferredLocation = asText(locationPreference).trim() || asText(profile.location).trim() || DEFAULT_LOCATION;
  const role = asText(targetRole).trim();
  const query = role
    ? (/\b(?:intern(?:ship)?|trainee)\b/i.test(role) ? role : `${role} (intern OR trainee)`)
    : "intern OR trainee";
  const url = new URL("https://serpapi.com/search.json");
  url.searchParams.set("engine", "google_jobs");
  url.searchParams.set("q", query.slice(0, 160));
  url.searchParams.set("location", preferredLocation.slice(0, 120));
  url.searchParams.set("hl", "en");
  url.searchParams.set("api_key", apiKey);

  const response = await fetch(url, { headers: { "Accept": "application/json" }, redirect: "error", signal: AbortSignal.timeout(20000) });
  if (response.status === 429) throw new GoogleJobsUnavailable("Google Jobs reached its search limit.");
  if (!response.ok) throw new Error(`SerpApi returned HTTP ${response.status}`);
  const data = await response.json();
  if (data.error) throw new Error("SerpApi could not return jobs. Check the API key and account status.");
  if (!Array.isArray(data.jobs_results)) throw new Error("SerpApi returned an invalid Google Jobs response");

  const jobs = data.jobs_results.map((job, index) => {
    const applyOptions = Array.isArray(job.apply_options) ? job.apply_options : [];
    const link = applyOptions.find(option => typeof option?.link === "string" && option.link.startsWith("https://"))?.link
      || asText(job.share_link);
    const highlights = Array.isArray(job.job_highlights)
      ? job.job_highlights.flatMap(highlight => Array.isArray(highlight.items) ? highlight.items : [])
      : [];
    return {
      id: asText(job.job_id) || `google-job-${index}`,
      position: asText(job.title),
      company: asText(job.company_name),
      location: asText(job.location),
      description: asText(job.description),
      tags: [...(Array.isArray(job.extensions) ? job.extensions : []), ...highlights].filter(value => typeof value === "string"),
      salary: asText(job.detected_extensions?.salary),
      date: asText(job.detected_extensions?.posted_at),
      url: link,
      source: asText(job.via) || "Google Jobs"
    };
  });
  const result = rankRemoteJobs(
    { ...profile, location: preferredLocation },
    jobs,
    query,
    { allowExternalHttps: true }
  );
  return {
    ...result,
    source: "Google Jobs via SerpApi",
    locationPreference: preferredLocation,
    listedCount: jobs.length
  };
}

export async function findJobs(profile, targetRole, locationPreference) {
  try {
    return await findGoogleJobs(profile, targetRole, locationPreference);
  } catch (error) {
    if (!(error instanceof GoogleJobsUnavailable)) throw error;
    try {
      const remote = await findRemoteJobs(profile, targetRole, locationPreference);
      return { ...remote, fallbackReason: error.message };
    } catch {
      throw new Error(`${error.message} Remote OK is also unavailable. Try importing jobs from an open listing page.`);
    }
  }
}
