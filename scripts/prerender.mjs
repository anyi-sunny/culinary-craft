/**
 * Post-build prerender for the public static routes.
 *
 * Writes dist/<route>/index.html with that page's real <head> tags (title,
 * description, canonical, OG), so crawlers and link scrapers that never run
 * JS see correct metadata on the very first fetch. Amplify serves these via
 * explicit 200 rewrites (e.g. /about -> /about/index.html) placed above the
 * SPA catch-all. Dynamic pages (/recipe/:id, /chef/:username) are handled
 * server-side by the backend's /page/... Lambda routes instead.
 *
 * /blog, /explore and /explore/all additionally get real content injected
 * into #root — published post/recipe titles as plain <a> links, fetched from
 * the live API at build time. Crawlers that never run JS (and ad-network
 * content reviewers) see actual publisher content instead of an empty shell;
 * React replaces it the moment the bundle mounts, so users never interact
 * with it. Fetch failures skip the injection with a warning rather than
 * failing the build, and the lists go stale between deploys by design — the
 * Lambda-generated sitemap stays the live source of truth for discovery.
 *
 * Route copy mirrors the usePageMeta() calls in the page components — keep
 * them in sync when editing either.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_URL = 'https://culinarycraft.sp-devs.com';
const SITE = 'Culinary Craft';

const ROUTES = [
  {
    path: '/about',
    title: 'About',
    description:
      'The story behind Culinary Craft — why a home cook built an AI recipe app, and the engineering underneath it.',
  },
  {
    // The Blog tab of the About page. Individual posts (/blog/:slug) are
    // handled server-side by the backend's /page/blog/... Lambda route.
    path: '/blog',
    title: 'Blog',
    description:
      "Notes from the kitchen — what I'm cooking, what I'm learning, and how Culinary Craft is coming along.",
  },
  {
    path: '/chat',
    title: 'Create a Recipe',
    description:
      'Describe a craving or the ingredients you have on hand, and refine a recipe step by step with an AI chef.',
  },
  {
    path: '/explore',
    title: 'Explore Recipes',
    description:
      'Browse featured and most-saved recipes created by the Culinary Craft community.',
  },
  {
    path: '/explore/all',
    title: 'All Recipes',
    description:
      'Search and filter every published Culinary Craft recipe by name, category, or ingredient.',
  },
];

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const shell = readFileSync(join(dist, 'index.html'), 'utf8');

const setMeta = (html, attr, key, value) =>
  html.replace(
    new RegExp(`(<meta ${attr}="${key}" content=")[^"]*(")`),
    (_, open, close) => open + value + close
  );

// Build-time API access for the static content injection below. Amplify
// builds get VITE_API_ENDPOINT from the console's environment variables;
// local builds read the same key from .env.local (gitignored).
const readApiEndpoint = () => {
  if (process.env.VITE_API_ENDPOINT) return process.env.VITE_API_ENDPOINT;
  const envFile = join(dist, '..', '.env.local');
  if (!existsSync(envFile)) return null;
  const match = readFileSync(envFile, 'utf8').match(/^VITE_API_ENDPOINT=(.+)$/m);
  return match ? match[1].trim() : null;
};

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// Static #root content per route, as { '/blog': '<h1>...</h1>...', ... }.
// Markup stays plain and semantic — it exists for crawlers; React replaces
// it on mount.
const buildStaticContent = async () => {
  const api = readApiEndpoint();
  if (!api) {
    console.warn('prerender: VITE_API_ENDPOINT not set — skipping static content injection');
    return {};
  }

  const content = {};

  try {
    const res = await fetch(`${api}/blog`);
    if (!res.ok) throw new Error(`GET /blog ${res.status}`);
    const { posts = [] } = await res.json();
    const cards = posts
      .map(
        (p) => `<article>
        <h2><a href="/blog/${esc(p.slug)}">${esc(p.title)}</a></h2>
        ${p.publishedAt ? `<p>${esc(p.publishedAt.slice(0, 10))}</p>` : ''}
        ${p.excerpt ? `<p>${esc(p.excerpt)}</p>` : ''}
      </article>`
      )
      .join('\n');
    content['/blog'] = `<main><h1>Blog — notes from the Culinary Craft kitchen</h1>\n${cards}\n<p><a href="/about">About the developer</a> · <a href="/explore">Explore recipes</a></p></main>`;
  } catch (err) {
    console.warn(`prerender: blog content injection skipped (${err.message})`);
  }

  try {
    // Any bearer value works for the public recipe list; an unknown ID just
    // means the response contains only published recipes.
    const res = await fetch(`${api}/recipes`, {
      headers: { Authorization: 'Bearer prerender-build' },
    });
    if (!res.ok) throw new Error(`GET /recipes ${res.status}`);
    const { recipes = [] } = await res.json();
    const published = recipes.filter((r) => r.published !== false);
    const items = published
      .map((r) => {
        const meta = [
          ...(Array.isArray(r.tags) ? r.tags : []),
          r.servings ? `Serves ${r.servings}` : null,
        ]
          .filter(Boolean)
          .join(' · ');
        return `<li><a href="/recipe/${esc(r.slug || r.recipeId)}">${esc(r.title)}</a>${
          meta ? ` — ${esc(meta)}` : ''
        }${r.creatorUsername ? ` by <a href="/chef/${esc(r.creatorUsername)}">${esc(r.creatorUsername)}</a>` : ''}</li>`;
      })
      .join('\n');
    const list = `<ul>\n${items}\n</ul>\n<p><a href="/blog">Blog</a> · <a href="/about">About the developer</a></p>`;
    content['/explore'] = `<main><h1>Explore community recipes</h1>\n${list}</main>`;
    content['/explore/all'] = `<main><h1>All published recipes</h1>\n${list}</main>`;
    console.log(`prerender: injecting ${published.length} recipes, static explore content`);
  } catch (err) {
    console.warn(`prerender: explore content injection skipped (${err.message})`);
  }

  return content;
};

const staticContent = await buildStaticContent();

for (const { path, title, description } of ROUTES) {
  const fullTitle = `${title} | ${SITE}`;
  const url = `${SITE_URL}${path}`;
  let html = shell.replace(/<title>[^<]*<\/title>/, `<title>${fullTitle}</title>`);
  html = setMeta(html, 'name', 'description', description);
  html = setMeta(html, 'property', 'og:title', fullTitle);
  html = setMeta(html, 'property', 'og:description', description);
  html = setMeta(html, 'property', 'og:url', url);
  html = html.replace('</head>', `  <link rel="canonical" href="${url}" />\n  </head>`);
  if (staticContent[path]) {
    html = html.replace('<div id="root"></div>', `<div id="root">${staticContent[path]}</div>`);
  }

  const out = join(dist, ...path.slice(1).split('/'), 'index.html');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log(`prerendered ${path}${staticContent[path] ? ' (with static content)' : ''}`);
}
