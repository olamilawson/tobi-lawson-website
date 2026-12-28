/**
 * Tobi Lawson — Content store.
 *
 * Shared by the public site (app.js) and the admin console (admin.js).
 * Owns: local cache, cloud merge, defaults, and escaping.
 */

import { GROUPS, COLLECTIONS, SEED_COLLECTIONS, SCHEMA_VERSION, defaultSettings } from "/content-schema.js?v=3.28.0";
import { fetchCloudDoc, saveCloudDoc, fetchLegacyDoc, isSupabaseConfigured } from "/supabase.js?v=3.28.0";

const STORAGE_KEY = "tobi_site_content_v3";
const LEGACY_KEYS = ["tobi_site_data_v2", "tobi_site_data_v1", "tobi_site_data"];
const UPDATE_EVENT = "tobi_content_updated";

// ---------------------------------------------------------------------------
// Escaping and text rendering
// ---------------------------------------------------------------------------

/** Escape text for interpolation into HTML. Everything author-supplied goes through this. */
export function esc(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Escape a URL, and refuse anything that isn't a safe scheme. */
export function escUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  // A scheme with nothing after it is an unfilled placeholder from the editor
  // toolbar. Refusing it here means the raw text shows on the page, so a
  // forgotten URL is visible rather than a link that quietly goes nowhere.
  if (/^(https?:\/\/|mailto:)$/i.test(raw)) return "";
  if (/^(https?:|mailto:|\/|#|\.\/|\.\.\/)/i.test(raw)) return esc(raw);
  return ""; // blocks javascript: and data: in href position
}

/**
 * Media hosts we are willing to frame. The embed URL is rebuilt from an id we
 * extract ourselves, so nothing out of the document reaches the iframe src
 * verbatim. A host we do not recognise is rendered as a plain link instead.
 */
export function embedFor(rawUrl) {
  const url = String(rawUrl || "").trim();
  let m;

  m = url.match(/^https?:\/\/(?:(?:www|m)\.)?youtube\.com\/watch\?(?:.*&)?v=([A-Za-z0-9_-]{6,20})/i)
   || url.match(/^https?:\/\/youtu\.be\/([A-Za-z0-9_-]{6,20})/i)
   || url.match(/^https?:\/\/(?:(?:www|m)\.)?youtube\.com\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{6,20})/i);
  if (m) return { src: "https://www.youtube-nocookie.com/embed/" + m[1], title: "YouTube video" };

  m = url.match(/^https?:\/\/(?:www\.)?vimeo\.com\/(?:video\/)?(\d{6,12})/i)
   || url.match(/^https?:\/\/player\.vimeo\.com\/video\/(\d{6,12})/i);
  if (m) return { src: "https://player.vimeo.com/video/" + m[1], title: "Vimeo video" };

  return null;
}

const TICK = String.fromCharCode(96);
const FENCE_RE = new RegExp(TICK + TICK + TICK + "([\\s\\S]*?)" + TICK + TICK + TICK, "g");
const CODE_SPAN_RE = new RegExp("(" + TICK + "[^" + TICK + "\\n]+" + TICK + ")");

/** Code spans, then bold and italic outside them. Input is already escaped. */
function applyMarks(escaped) {
  return String(escaped).split(CODE_SPAN_RE).map((part) => {
    if (part.length > 2 && part.startsWith(TICK) && part.endsWith(TICK)) {
      return "<code>" + part.slice(1, -1) + "</code>";
    }
    let formatted=part;
    for(let depth=0;depth<5;depth++){
      const next=formatted.replace(/\{(sup|sub|u|s|mark):([^{}\n]+)\}/g, "<$1>$2</$1>");
      if(next===formatted)break;
      formatted=next;
    }
    return formatted
      .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  }).join("");
}

/**
 * Escape a run of prose text, turning [label](url) into a link on the way,
 * then applying inline marks to everything that is not a URL.
 *
 * The URL goes through escUrl, so javascript: and data: are refused; an unsafe
 * URL leaves the source visible rather than producing a dead or hostile link.
 * External links get target/rel; internal ones (/, #, ./) stay in the tab.
 */
export function renderInline(value, notes = newNotes(value)) {
  // Margin notes, written ^[like this] after a word, are lifted out first so
  // links and marks inside them render normally and nothing nests.
  return splitNotes(String(value ?? "")).map((part) =>
    part.note === undefined ? renderRun(part.text) : renderNote(part.note, notes)
  ).join("");
}

/** A short, stable fingerprint of a piece of text. */
function textHash(text) {
  let h = 5381;
  for (const ch of String(text)) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
}

/** Numbering for the margin notes in one block of prose. */
function newNotes(seed) {
  let h = 5381;
  for (const ch of String(seed ?? "")) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return { n: 0, prefix: "sn-" + h.toString(36) };
}

/** Split text into plain runs and ^[note] runs, matching brackets so a link inside a note survives. */
function splitNotes(text) {
  const parts = [];
  let i = 0;
  let start = 0;
  while ((i = text.indexOf("^[", i)) !== -1) {
    let depth = 0;
    let j = i + 1;
    for (; j < text.length; j++) {
      if (text[j] === "[") depth++;
      else if (text[j] === "]" && --depth === 0) break;
    }
    if (j >= text.length) break; // unclosed: leave it as text
    parts.push({ text: text.slice(start, i) });
    parts.push({ note: text.slice(i + 2, j) });
    start = i = j + 1;
  }
  parts.push({ text: text.slice(start) });
  return parts;
}

/**
 * A margin note: a numbered button in the text and the note beside it. Wide
 * screens set the note in the margin; narrow ones open it under the line
 * when the number is pressed (app.js).
 */
function renderNote(body, notes) {
  notes.n += 1;
  const id = `${notes.prefix}-${notes.n}`;
  return `<button type="button" class="sidenote-mark" aria-expanded="false" aria-controls="${id}" aria-label="Note ${notes.n}">${notes.n}</button>` +
         `<span class="sidenote" id="${id}" role="note"><span class="sidenote-num" aria-hidden="true">${notes.n}</span> ${renderRun(body)}</span>`;
}

/** Links and inline marks in a run of plain text. */
function renderRun(value) {
  const text = String(value ?? "");
  let out = "";
  let last = 0;
  const pattern = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;
  let m;
  while ((m = pattern.exec(text)) !== null) {
    out += applyMarks(esc(text.slice(last, m.index)));
    const href = escUrl(m[2]);
    const label = applyMarks(esc(m[1]));
    if (!href) {
      out += esc(m[0]); // unsafe scheme: show the source, do not link it
    } else if (/^https?:/i.test(m[2])) {
      out += '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + label + "</a>";
    } else {
      out += '<a href="' + href + '">' + label + "</a>";
    }
    last = m.index + m[0].length;
  }
  out += applyMarks(esc(text.slice(last)));
  return out;
}

/** An image block, with an optional quoted caption, becomes a figure. */
function renderFigure(block) {
  const m = block.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/);
  if (!m) return null;
  const raw = m[2].trim();
  const src = escUrl(raw) || (/^data:image\//i.test(raw) ? esc(raw) : "");
  if (!src) return "<p>" + esc(block) + "</p>";
  const caption = m[3] ? "<figcaption>" + renderInline(m[3]) + "</figcaption>" : "";
  return '<figure class="prose-figure"><img src="' + src + '" alt="' + esc(m[1]) +
         '" loading="lazy" />' + caption + "</figure>";
}

/** A video block becomes a framed player, or a link when the host is not allowed. */
function renderEmbed(block) {
  const m = block.match(/^@video\(([^)\s]+)\)$/);
  if (!m) return null;
  const embed = embedFor(m[1]);
  if (!embed) {
    const href = escUrl(m[1]);
    return href
      ? '<p><a href="' + href + '" target="_blank" rel="noopener noreferrer">' + esc(m[1]) + "</a></p>"
      : "<p>" + esc(block) + "</p>";
  }
  return '<div class="prose-embed" data-video="' + esc(m[1]) + '"><iframe src="' + embed.src + '" title="' + esc(embed.title) +
         '" loading="lazy" frameborder="0" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>';
}

/** A block whose every line is a bullet or a number becomes a list. */
function renderList(block, notes) {
  const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  if (lines.every((l) => /^[-*]\s+/.test(l))) {
    return "<ul>" + lines.map((l) => "<li>" + renderInline(l.replace(/^[-*]\s+/, ""), notes) + "</li>").join("") + "</ul>";
  }
  if (lines.every((l) => /^\d+[.)]\s+/.test(l))) {
    return "<ol>" + lines.map((l) => "<li>" + renderInline(l.replace(/^\d+[.)]\s+/, ""), notes) + "</li>").join("") + "</ol>";
  }
  return null;
}

const FENCE_TOKEN = /^\[\[CODE(\d+)\]\]$/;

/**
 * Render a prose field to HTML. The stored document only ever holds plain
 * text, so there is no author HTML to sanitise on the way out. Blocks:
 *
 *   blank line            new block
 *   ## text               subheading
 *   ### text              minor subheading
 *   > text                pull quote
 *   - item / 1. item      list
 *   image block           picture, with an optional quoted caption
 *   video block           YouTube or Vimeo player
 *   fenced block          code, left uninterpreted
 *   ---                   divider
 *   [label](url)          link
 *   word^[note]           margin note
 *   bold, italic, code    inline marks
 */
export function renderProse(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";

  // One counter for the whole field, so margin notes number 1, 2, 3 down the page.
  const notes = newNotes(text);

  // Fenced code is lifted out first so nothing inside it is interpreted.
  const fenced = [];
  const guarded = text.replace(FENCE_RE, (_, body) => {
    fenced.push(body.replace(/^\n/, "").replace(/\n$/, ""));
    return "\n\n[[CODE" + (fenced.length - 1) + "]]\n\n";
  });

  return guarded
    .split(/\n\s*\n/)
    .map((block) => {
      const b = block.trim();
      if (!b) return "";

      const token = b.match(FENCE_TOKEN);
      if (token) return '<pre class="prose-code"><code>' + esc(fenced[Number(token[1])]) + "</code></pre>";

      if (/^-{3,}$/.test(b)) return '<hr class="prose-rule" />';
      if (b.startsWith("###")) return "<h3>" + renderInline(b.replace(/^###\s*/, ""), notes) + "</h3>";
      if (b.startsWith("##")) return "<h2>" + renderInline(b.replace(/^##\s*/, ""), notes) + "</h2>";

      const audio=b.match(/^@audio\((https:\/\/[^\s)]+)\)$/);
      if(audio)return '<audio controls preload="none" src="'+esc(audio[1])+'" style="width:100%"></audio>';
      if(b.startsWith("|")&&b.endsWith("|")){
        const rows=b.split("\n").map(l=>l.trim().slice(1,-1).split("|").map(c=>c.trim()));
        if(rows.length>1&&rows.every(r=>r.length===rows[0].length)&&rows[1].every(c=>/^---+$/.test(c))){
          const cells=(r,tag)=>"<tr>"+r.map(c=>"<"+tag+">"+renderInline(c,notes)+"</"+tag+">").join("")+"</tr>";
          return '<div class="prose-table" style="overflow:auto"><table><thead>'+cells(rows[0],"th")+"</thead><tbody>"+
            rows.slice(2).map(r=>cells(r,"td")).join("")+"</tbody></table></div>";
        }
      }
      const embed = renderEmbed(b);
      if (embed) return embed;

      const figure = renderFigure(b);
      if (figure) return figure;

      const list = renderList(b, notes);
      if (list) return list;

      if (b.startsWith(">")) {
        const quote = b.split("\n").map((l) => l.replace(/^>\s?/, "")).join(" ");
        return "<blockquote>" + renderInline(quote, notes) + "</blockquote>";
      }

      return "<p>" + renderInline(b, notes).replace(/\n/g, "<br>") + "</p>";
    })
    .filter(Boolean)
    .join("\n");
}

/** Render a `textarea` field as inline text with line breaks preserved. */
export function renderLines(value) {
  return esc(value).replace(/\n/g, "<br>");
}

/** Turn a title into a URL-safe id. */
export function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || `item-${Date.now()}`;
}

// ---------------------------------------------------------------------------
// Document shape
// ---------------------------------------------------------------------------

export function emptyDoc() {
  return {
    version: SCHEMA_VERSION,
    settings: defaultSettings(),
    collections: { projects: [], posts: [], books: [], lessons: [] },
    updatedAt: new Date(0).toISOString()
  };
}

export function seedDoc() {
  const doc = emptyDoc();
  doc.collections = JSON.parse(JSON.stringify(SEED_COLLECTIONS));
  return doc;
}

/**
 * Fill in anything the document is missing, without overwriting values the
 * author has deliberately set — including deliberately empty strings.
 */
export function normalize(doc) {
  const base = emptyDoc();
  const out = {
    version: SCHEMA_VERSION,
    settings: { ...base.settings },
    collections: { ...base.collections },
    updatedAt: doc?.updatedAt || base.updatedAt
  };

  if (doc?.settings) {
    for (const [key, val] of Object.entries(doc.settings)) {
      // An empty string is a real, savable value. Only undefined/null defer to the default.
      if (val !== null && val !== undefined) out.settings[key] = val;
    }
  }

  // The cutout portrait was retired for the framed library photo. Documents
  // saved while it was the default store its path explicitly, so swap that one
  // value; any other picture chosen in the console is left alone.
  if (out.settings.homeHeroImage === "/assets/tobi-cutout.webp") {
    out.settings.homeHeroImage = "/assets/tobi-portrait.jpg";
  }

  // Older documents carried a console passcode hash under `security`. The
  // document is publicly readable and sign-in is Supabase Auth now, so the hash
  // is deliberately dropped here; the next save removes it from the cloud.

  for (const col of COLLECTIONS) {
    const items = doc?.collections?.[col.id];
    // An empty array is a real state ("I deleted them all") and is preserved.
    out.collections[col.id] = Array.isArray(items) ? items.map((item) => normalizeItem(col, item)) : [];
  }

  // Content migrations run once per document. Until the next save they rerun on
  // every load, so each must give the same result when applied again.
  out.migrations = Array.isArray(doc?.migrations) ? [...doc.migrations] : [];
  for (const m of MIGRATIONS) {
    if (out.migrations.includes(m.id)) continue;
    m.run(out);
    out.migrations.push(m.id);
  }

  return out;
}

/**
 * One-time edits to content that lives in the cloud document, for changes
 * the code ships with but the author would otherwise have to retype.
 */
const MIGRATIONS = [
  {
    // The Now page became the Projects page, the homepage shows only chosen
    // projects below the writing, and the hero took the "foundations" positioning.
    id: "2026-10-projects-page",
    run(doc) {
      const defaults = defaultSettings();
      for (const key of ["homeHeroTitle", "homeHeroScribbleWord", "homeHeroSubtitle", "seoHomeDescription"]) {
        doc.settings[key] = defaults[key];
      }

      // Writing moved above projects, so the section numbers swap. A label the
      // author has rewritten is left alone.
      if (doc.settings.homeWritingEyebrow === "02 / WRITING") doc.settings.homeWritingEyebrow = defaults.homeWritingEyebrow;
      if (doc.settings.homeProjectsEyebrow === "01 / CORE INITIATIVES") doc.settings.homeProjectsEyebrow = defaults.homeProjectsEyebrow;

      const projects = doc.collections.projects;
      const key = (p) => String(p.title || "").trim().toLowerCase();
      for (const seed of SEED_COLLECTIONS.projects) {
        const existing = projects.find((p) => p.id === seed.id || key(p) === key(seed));
        if (!existing) {
          projects.push({ ...seed });
          continue;
        }
        existing.group = seed.group;
        existing.featured = seed.featured;
        // Crapht's old copy said it hadn't launched; it has.
        if (seed.id === "crapht") {
          Object.assign(existing, {
            roleTag: seed.roleTag, status: seed.status, description: seed.description, link: seed.link
          });
        }
      }

      // Put the known projects in the planned order. Anything else the author
      // added keeps its place relative to the others, after them.
      const rank = (p) => {
        const i = SEED_COLLECTIONS.projects.findIndex((s) => s.id === p.id || key(s) === key(p));
        return i < 0 ? Infinity : i;
      };
      const ordered = projects.map((p, i) => [p, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]);
      projects.splice(0, projects.length, ...ordered.map(([p]) => p));
    }
  },
  {
    // Plainer copy: one line per project, two groups, Miomir Labs off the
    // Projects page (it lives on About), and no Currently note until the
    // author writes one.
    id: "2026-10-plain-copy",
    run(doc) {
      const defaults = defaultSettings();
      for (const key of ["homeHeroSubtitle", "seoHomeDescription", "projectsHeroSubtitle", "seoProjectsDescription", "currentlyNote"]) {
        doc.settings[key] = defaults[key];
      }

      const key = (p) => String(p.title || "").trim().toLowerCase();
      const projects = doc.collections.projects.filter((p) => p.id !== "miomir-labs" && key(p) !== "miomir labs");
      for (const p of projects) {
        const seed = SEED_COLLECTIONS.projects.find((s) => s.id === p.id || key(s) === key(p));
        p.group = seed ? seed.group : "software";
        if (seed && ["briclair", "prai", "crapht", "fine-friction"].includes(seed.id)) {
          p.roleTag = seed.roleTag;
          p.description = seed.description;
        }
      }
      doc.collections.projects = projects;
    }
  },
  {
    // The three launch essays were placeholders. Product Rules is the first
    // real post, and every essay gets its own page instead of a #id address.
    id: "2026-10-first-essay",
    run(doc) {
      const placeholders = ["shape-lagos-takes", "patient-capital", "how-asia-works-review"];
      const placeholderUrls = /the-shape-lagos-takes|patient-capital-impatient-markets|review-how-asia-works/;
      let posts = doc.collections.posts.filter((p) => !placeholders.includes(p.id) && !placeholderUrls.test(String(p.url || "")));

      for (const p of posts) {
        const m = String(p.url || "").match(/^\/writing\/post#id=(.+)$/);
        if (m) p.url = `/writing/${decodeURIComponent(m[1])}.html`;
      }

      if (!posts.some((p) => p.id === "product-rules")) {
        const seed = SEED_COLLECTIONS.posts.find((p) => p.id === "product-rules");
        if (seed) posts = [{ ...seed }, ...posts];
      }
      doc.collections.posts = posts;
    }
  },
  {
    // The course has not started. The launch content marked Module 01 as
    // published with a sample lecture; it goes back to coming soon.
    id: "2026-10-course-not-yet",
    run(doc) {
      for (const l of doc.collections.lessons) {
        if (l.id !== "module-01-compute-constraints") continue;
        if (l.status === "Published") l.status = "Coming soon";
        if (/^In this lecture, we examine compute constraints/.test(String(l.textContent || ""))) l.textContent = "";
      }
    }
  },
  {
    // The book and course pages still carried launch placeholders: a moka-pot
    // chapter list and a "frontier markets" course. They take the real table
    // of contents and the real course outline. Anything the author has
    // already changed is left alone.
    id: "2026-10-book-and-course",
    run(doc) {
      const defaults = defaultSettings();
      const placeholder = {
        "courseStatusTag": "FREE COURSE • COMING SOON",
        "courseSubtitle": "A free masterclass series exploring how compute, data pipelines, and foundation models are reshaped by the physical realities of emerging economies.",
        "courseOverviewProse": "Artificial Intelligence is often analyzed through the lens of Silicon Valley capital and hyperscaler data centers. But the real friction—and the highest-leverage opportunities—happen at the edges of global networks: in Lagos, Nairobi, Jakarta, and São Paulo.\n\nThis free course examines compute constraints, local dataset curation, offline-first inference architectures, and real-world deployment across fintech, SME logistics, and public institutions in frontier markets.",
        "courseWaitlistHeading": "Join the Priority Waitlist",
        "courseCtaText": "Enrollment is completely free. Leave your email to receive early lesson drops, video modules, and lecture notes as modules go live.",
        "courseCtaButton": "Get Early Access →",
        "seoCourseDescription": "A free masterclass on how compute, data, and foundation models behave in emerging economies."
      };
      for (const [key, value] of Object.entries(placeholder)) {
        if (doc.settings[key] === value) doc.settings[key] = defaults[key];
      }

      const seedBook = SEED_COLLECTIONS.books[0];
      const book = doc.collections.books[0];
      if (book && book.chapters?.[0]?.title === "The Eight Sides of Aluminum") {
        doc.collections.books[0] = { ...JSON.parse(JSON.stringify(seedBook)), id: book.id };
      }

      const placeholderLessons = ["module-01-compute-constraints"];
      const lessons = doc.collections.lessons;
      if (lessons.every((l) => placeholderLessons.includes(l.id))) {
        doc.collections.lessons = JSON.parse(JSON.stringify(SEED_COLLECTIONS.lessons));
      }
    }
  },
  {
    // Switch on the essay signup and the course waitlist with the author's
    // Buttondown account, unless a username has already been set.
    id: "2026-10-buttondown",
    run(doc) {
      if (!String(doc.settings.newsletterUsername || "").trim()) doc.settings.newsletterUsername = "tobilaw";
    }
  },
  {
    // Chapter One of Who Made This? (The Okada, draft v1), free to read. Only
    // fills the chapter if it has no text yet; the button points at it.
    id: "2026-10-chapter-one",
    run(doc) {
      const seedBook = SEED_COLLECTIONS.books[0];
      const seedChapter = seedBook.chapters[0];
      const book = doc.collections.books.find((b) => b.id === seedBook.id);
      const chapter = book?.chapters?.find((c) => c.id === seedChapter.id);
      if (!book || !chapter) return;
      if (!String(chapter.bodyProse || "").trim()) chapter.bodyProse = seedChapter.bodyProse;
      if (!String(book.previewUrl || "").trim()) book.previewUrl = seedBook.previewUrl;
      if (doc.settings.booksPreviewCta === "Read Chapter 01 Preview →") {
        doc.settings.booksPreviewCta = defaultSettings().booksPreviewCta;
      }
    }
  },
  {
    // The About page drops its photo (the homepage portrait does that job)
    // and the lead line gets its missing "is". Only exact matches change.
    id: "2026-10-about",
    run(doc) {
      if (doc.settings.aboutProfileImage === "/assets/tobi-lawson.jpg") doc.settings.aboutProfileImage = "";
      if (doc.settings.aboutHeroSubtitle === "Technology does not only create economic value and prosperity, it also a positive force for public good.") {
        doc.settings.aboutHeroSubtitle = "Technology does not only create economic value and prosperity, it is also a positive force for public good.";
      }
    }
  },
  {
    // Second essay, newest first so it leads the homepage. Added once; if the
    // author deletes it later, it stays deleted.
    id: "2026-10-second-essay",
    run(doc) {
      const seed = SEED_COLLECTIONS.posts.find((p) => p.id === "why-some-things-are-harder-than-others");
      if (seed && !doc.collections.posts.some((p) => p.id === seed.id)) doc.collections.posts.unshift({ ...seed });
    }
  },
  {
    // The Colophon edit of the second essay, with Warren's two studies as
    // margin notes. Replaces the text only if it is still the original, word
    // for word (checked by hash), so a later edit in the console survives.
    id: "2026-10-second-essay-edit",
    run(doc) {
      const seed = SEED_COLLECTIONS.posts.find((p) => p.id === "why-some-things-are-harder-than-others");
      const post = doc.collections.posts.find((p) => p.id === seed?.id);
      if (post && textHash(String(post.bodyProse || "").trim()) === "vv0yl1") post.bodyProse = seed.bodyProse;
    }
  },
  {
    // Every page's tab and search title was "Tobi Lawson". Give each page its
    // own, but only where the title is still that default: one set in the
    // console stays as it is.
    id: "2026-11-page-titles",
    run(doc) {
      const defaults = defaultSettings();
      for (const key of ["seoAboutTitle", "seoWritingTitle", "seoBooksTitle", "seoCourseTitle"]) {
        if (String(doc.settings[key] || "").trim() === "Tobi Lawson") doc.settings[key] = defaults[key];
      }
    }
  },
  {
    // Ola, the personal agent, gets a public page (/ola/) and a line on the
    // Projects page, after the software projects. Added once; deleting it in
    // the console keeps it deleted.
    id: "2026-11-ola-page",
    run(doc) {
      if (doc.collections.projects.some((p) => p.id === "ola")) return;
      const seed = SEED_COLLECTIONS.projects.find((p) => p.id === "ola");
      const after = doc.collections.projects.map((p) => p.group).lastIndexOf("software");
      doc.collections.projects.splice(after + 1, 0, { ...seed });
    }
  },
  {
    // Third essay, from the swarm-intelligence research note. Newest first, so
    // it leads the homepage. Added once; if the author deletes it, it stays deleted.
    id: "2026-11-third-essay",
    run(doc) {
      const seed = SEED_COLLECTIONS.posts.find((p) => p.id === "ants-pigeons-and-the-org-chart");
      if (seed && !doc.collections.posts.some((p) => p.id === seed.id)) doc.collections.posts.unshift({ ...seed });
    }
  },
  {
    // The third essay rewritten as connected prose (the first version read
    // choppy). Replaces the text only if it is still the first published
    // version, word for word (checked by hash), so a console edit survives.
    id: "2026-11-third-essay-rewrite",
    run(doc) {
      const seed = SEED_COLLECTIONS.posts.find((p) => p.id === "ants-pigeons-and-the-org-chart");
      const post = doc.collections.posts.find((p) => p.id === seed?.id);
      if (post && textHash(String(post.bodyProse || "").trim()) === "1hyzetj") post.bodyProse = seed.bodyProse;
    }
  }
];

function normalizeItem(col, item) {
  const out = { ...item };
  if (!out.id) out.id = slugify(out[col.titleField] || col.singular);
  for (const f of col.fields) {
    if (out[f.key] === null || out[f.key] === undefined) out[f.key] = f.default ?? "";
  }

  // Fields marked `path: true` are site paths. Legacy values were stored
  // relative ("writing/foo.html"), which resolves to /writing/writing/foo.html
  // when linked from the archive page, and is rejected outright by escUrl.
  for (const f of col.fields) {
    if (!f.path) continue;
    const value = String(out[f.key] || "").trim();
    if (value && !/^(https?:|\/|#)/i.test(value)) {
      out[f.key] = `/${value.replace(/^\.?\//, "")}`;
    }
  }
  if (col.subCollection) {
    const sub = col.subCollection;
    const items = Array.isArray(out[sub.id]) ? out[sub.id] : [];
    out[sub.id] = items.map((item, i) => {
      const child = { ...item };
      // Sub-items need stable ids too, so chapters can have their own URLs.
      if (!child.id) child.id = slugify(child[sub.titleField] || `${sub.singular}-${i + 1}`);
      for (const f of sub.fields) {
        if (child[f.key] === null || child[f.key] === undefined) child[f.key] = f.default ?? "";
      }
      return child;
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Local cache
// ---------------------------------------------------------------------------

export function loadLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalize(JSON.parse(raw));
    const migrated = migrateLocalLegacy();
    if (migrated) return migrated;
    return null;
  } catch (err) {
    console.warn("Local content unreadable:", err);
    return null;
  }
}

export function saveLocal(doc) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(doc));
    window.dispatchEvent(new Event(UPDATE_EVENT));
  } catch (err) {
    console.error("Could not write local content:", err);
  }
}

/** Pull anything saved under the old v0/v1/v2 localStorage keys into v3 shape. */
function migrateLocalLegacy() {
  for (const key of LEGACY_KEYS) {
    let parsed;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!parsed || !parsed.settings) continue;

    const s = parsed.settings;
    const n = parsed.nowPage || {};
    const c = parsed.courseSettings || {};

    const mapped = {
      siteTitle: s.siteTitle,
      contactEmail: s.contactEmail,
      homeHeroTitle: s.heroTitle === "Building and investing with purpose."
        ? "Building\nand investing\nwith purpose."
        : s.heroTitle,
      homeHeroScribbleWord: s.heroScribbleWord,
      homeHeroSubtitle: s.heroSubtitle,
      aboutHeroTitle: s.aboutHeroTitle,
      aboutHeroSubtitle: s.aboutHeroSubtitle,
      aboutBodyProse: s.aboutBodyProse,
      aboutProfileImage: s.aboutProfileImage,
      footerTagline: s.footerTagline,
      footerCopyright: s.footerCopyright,
      footerLink1Name: s.footerLink1Name,
      footerLink1Url: s.footerLink1Url,
      footerLink2Name: s.footerLink2Name,
      footerLink2Url: s.footerLink2Url,
      nowHeroTitle: n.heroTitle,
      nowHeroSubtitle: n.introSubtitle,
      nowOngoingProse: n.ongoingProse,
      courseStatusTag: c.statusTag,
      courseTitle: c.title,
      courseSubtitle: c.subtitle,
      courseOverviewProse: c.overviewProse,
      courseCtaText: c.ctaText
    };

    const settings = {};
    for (const [k, v] of Object.entries(mapped)) {
      if (v !== null && v !== undefined) settings[k] = v;
    }

    const doc = normalize({
      settings,
      collections: {
        projects: parsed.projects || [],
        posts: (parsed.posts || []).map((p) => ({ ...p, bodyProse: p.bodyProse || p.contentHtml || "" })),
        books: parsed.books || [],
        lessons: parsed.courseLessons || []
      },
      updatedAt: s.updatedAt || new Date(0).toISOString()
    });
    doc.migratedFrom = key;
    return doc;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Load & publish
// ---------------------------------------------------------------------------

const ts = (doc) => {
  const t = Date.parse(doc?.updatedAt || "");
  return Number.isNaN(t) ? 0 : t;
};

/**
 * Resolve the content to render.
 *
 * Whole-document last-write-wins on `updatedAt`. The old code applied the local
 * copy on top of the cloud copy unconditionally, which meant a device that had
 * ever saved could never again see an edit made anywhere else.
 */
export async function loadContent() {
  const local = loadLocal();

  if (!isSupabaseConfigured) return local || seedDoc();

  let cloud = await fetchCloudDoc();

  // Nothing in the cloud yet — try the old seven-table layout before giving up.
  if (!cloud) {
    const legacy = await fetchLegacyDoc();
    if (legacy) cloud = normalize(legacy);
  }

  if (!cloud) return local || seedDoc();
  if (!local) return normalize(cloud);

  return ts(local) > ts(cloud) ? local : normalize(cloud);
}

/** Save edits locally and push them to the cloud. */
export async function publish(doc) {
  doc.version = SCHEMA_VERSION;
  doc.updatedAt = new Date().toISOString();
  saveLocal(doc);

  if (!isSupabaseConfigured) {
    return { success: false, offline: true, error: "Cloud sync is not configured — saved on this device only." };
  }
  return saveCloudDoc(doc);
}

export function onContentUpdated(handler) {
  window.addEventListener(UPDATE_EVENT, handler);
}

export { GROUPS, COLLECTIONS, isSupabaseConfigured };
