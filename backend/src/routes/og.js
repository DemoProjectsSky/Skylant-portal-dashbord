const express = require("express");
const { publicReadLimiter } = require("../middleware/security");
const { resolveReferral } = require("../services/referralService");
const { buildPublicContext } = require("./public");
const { portalBaseUrl, toOrigin } = require("../config/urls");
const { escapeHtml } = require("../utils/helpers");

/**
 * Server-rendered link preview for /r/:slug.
 *
 * The dashboard is a single-page app, so WhatsApp/Telegram crawlers (which do not run JavaScript) would only
 * ever see a blank index.html. This route returns the SAME index.html with Open Graph / Twitter tags injected
 * (sender name, message, image), so the preview card shows who sent the invitation.
 *
 * Deployment: the static site must forward /r/* to this API (see render.yaml). Humans then get the normal app.
 */
const router = express.Router();
const INDEX_TTL_MS = 5 * 60 * 1000;
let cachedIndex = { html: "", at: 0 };

/** Downloads (and caches for 5 min) the built index.html of the dashboard so its script tags stay correct after every deploy. */
async function loadPortalIndex() {
  if (cachedIndex.html && Date.now() - cachedIndex.at < INDEX_TTL_MS) return cachedIndex.html;
  try {
    const response = await fetch(`${portalBaseUrl}/index.html`, { signal: AbortSignal.timeout(4000), headers: { Accept: "text/html" } });
    const html = await response.text();
    if (response.ok && /<div id="root"/.test(html)) { cachedIndex = { html, at: Date.now() }; return html; }
  } catch (error) {
    console.warn("OG: could not load portal index.html:", error.message);
  }
  return cachedIndex.html || "";
}

const short = (text, max) => { const flat = String(text || "").replace(/\s+/g, " ").trim(); return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat; };

function metaTags({ title, description, image, url }) {
  const tags = [
    ["og:type", "website"], ["og:site_name", "Skylant Tech Solutions Pvt Ltd"], ["og:title", title], ["og:description", description], ["og:url", url],
    ...(image ? [["og:image", image], ["og:image:alt", title]] : []),
  ].map(([property, content]) => `<meta property="${property}" content="${escapeHtml(content)}" />`);
  const twitter = [["twitter:card", image ? "summary_large_image" : "summary"], ["twitter:title", title], ["twitter:description", description], ...(image ? [["twitter:image", image]] : [])]
    .map(([name, content]) => `<meta name="${name}" content="${escapeHtml(content)}" />`);
  return [`<meta name="description" content="${escapeHtml(description)}" />`, ...tags, ...twitter, `<link rel="canonical" href="${escapeHtml(url)}" />`].join("\n    ");
}

function inject(html, meta, title) {
  const withTitle = /<title>[\s\S]*?<\/title>/i.test(html) ? html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`) : html.replace("</head>", `<title>${escapeHtml(title)}</title></head>`);
  return withTitle.replace("</head>", `    ${meta}\n  </head>`);
}

router.get("/:slug", publicReadLimiter, async (req, res, next) => {
  try {
    const resolved = await resolveReferral(req.params.slug);
    const ok = resolved.state === "ok";
    const context = ok ? await buildPublicContext(resolved, req) : null;
    const title = context ? `${context.sender.name} invited you to join ${context.group?.groupName || "Skylant Tech Solutions Pvt Ltd"}` : "Skylant Tech Solutions Pvt Ltd — invitation";
    const description = context ? short(context.message, 200) : "Register for Skylant Tech Solutions Pvt Ltd training and internship programs.";
    const url = context ? context.referralUrl : `${portalBaseUrl}/r/${encodeURIComponent(req.params.slug)}`;
    const meta = metaTags({ title, description, image: context?.imageUrl, url });

    let html = await loadPortalIndex();
    if (!html) {
      // Portal index unreachable: still give crawlers a valid card and give people a working link.
      html = `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title></title></head><body><p><a href="${escapeHtml(url)}">Open the invitation</a></p></body></html>`;
    } else if (toOrigin(process.env.API_URL) !== portalBaseUrl) {
      // Opened directly on the API domain: send the person to the real page.
      html = html.replace("</head>", `<script>if(location.origin!==${JSON.stringify(portalBaseUrl)})location.replace(${JSON.stringify(`${portalBaseUrl}/r/${req.params.slug}`)});</script></head>`);
    }
    // This document is the dashboard SPA itself: helmet's default CSP (default-src 'self') would block its API calls and images.
    res.removeHeader("Content-Security-Policy");
    res.status(ok ? 200 : 404).set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60", "X-Robots-Tag": "noindex" }).send(inject(html, meta, title));
  } catch (error) { next(error); }
});

module.exports = router;